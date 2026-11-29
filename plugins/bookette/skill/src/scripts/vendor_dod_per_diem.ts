/**
 * Vendors the DoD non-foreign OCONUS per-diem table into the rules tree (the design note
 * docs/design-notes/per-diem-foreign-coverage-bulk-vendor.md): Alaska, Hawaii, Puerto Rico,
 * Guam and the territories, whose rates the State table does not carry and the runtime can
 * never fetch (a `.mil` host). Pure at the core: the saved table's text in, the oconus records
 * out. The CLI is the refresh path a person runs after downloading the file; nothing fetches it
 * at build or test time, and the CLI makes no network call.
 *
 * Usage: node dist/scripts/vendor_dod_per_diem.js <rules_dir> <oconus_txt> <retrieval_date>
 * The saved text is the current "Maximum Per Diem Rates Outside the Continental United States"
 * PDF (https://www.travel.dod.mil/Portals/119/Documents/Allowances/Per_Diem/OCONUS/Current_OCONUS_Rates.pdf)
 * run through `pdftotext -layout`. The retrieval date lands in `manifest.json`'s entry for
 * `per_diem.json`.
 *
 * Each table row reads State/Country, Location, Season Begin, Season End, lodging, local meal,
 * proportional meal, local incidental, an optional footnote, the maximum rate and the effective
 * date, columns separated by runs of spaces; the row's M&IE is its local meal plus its local
 * incidental. Only the non-foreign states are vendored: the PDF repeats the foreign countries
 * the State table owns, its ALL PLACES NOT LISTED row is the catch-all the State table's own
 * Other Foreign Localities record already carries, and its RESERVE COMPONENT row names no
 * location. A `[OTHER]` location becomes the state's `Other, <Postal code>` record; a whole-year
 * season (01/01-12/31) becomes an open-ended record effective the row's own date; any other
 * season expands into concrete dated windows for the rules year. Records key with the state's
 * USPS code — profile.md's "City, ST" location contract — so a ticket spelled `Honolulu, HI`
 * prices at its own post, never the world catch-all. Unknown structure throws.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import {
  centsOf,
  insertOconusRecords,
  rateOf,
  upsertManifestEntry,
  type OconusRecord,
} from './per_diem_vendor';
import { seasonWindows } from './vendor_state_per_diem';

export const DOD_SOURCE_URL =
  'https://www.travel.dod.mil/Portals/119/Documents/Allowances/Per_Diem/OCONUS/Current_OCONUS_Rates.pdf';

const PAGE_TITLES = [
  'MAXIMUM PER DIEM RATES OUTSIDE THE CONTINENTAL UNITED STATES',
  'TRAVEL PER DIEM ALLOWANCES',
] as const;

/** The states whose rows are this file's to vendor; the PDF's other rows are foreign countries
 *  the State table owns. */
const NON_FOREIGN_STATES = [
  'ALASKA',
  'HAWAII',
  'PUERTO RICO',
  'GUAM',
  'AMERICAN SAMOA',
  'NORTHERN MARIANA ISLANDS',
  'VIRGIN ISLANDS (U.S.)',
  'MIDWAY ISLANDS',
  'WAKE ISLAND',
] as const;

/** The states a vendored table must carry at least one row of, so a reshaped page stops here. */
const ANCHOR_STATES = ['ALASKA', 'HAWAII', 'PUERTO RICO', 'GUAM'] as const;

/**
 * Each non-foreign state's USPS code, explicit like the H.10 series map: the record keys are
 * `<Location>, <Postal code>` and `Other, <Postal code>`, so a ticket carrying the state's code
 * — what profile.md's "City, ST" location contract puts on a US trip — prices at its own post
 * or its state's Other row. Midway and Wake are the Minor Outlying Islands' UM.
 */
const POSTAL_CODES: Record<(typeof NON_FOREIGN_STATES)[number], string> = {
  ALASKA: 'AK',
  HAWAII: 'HI',
  'PUERTO RICO': 'PR',
  GUAM: 'GU',
  'AMERICAN SAMOA': 'AS',
  'NORTHERN MARIANA ISLANDS': 'MP',
  'VIRGIN ISLANDS (U.S.)': 'VI',
  'MIDWAY ISLANDS': 'UM',
  'WAKE ISLAND': 'UM',
};

interface RawRow {
  state: string;
  location: string;
  seasonBegin: string;
  seasonEnd: string;
  meal: string;
  incidental: string;
  effective: string;
}

/** The table's data rows: every line ending in an effective date must carry the row's columns. */
function rawRows(text: string): RawRow[] {
  for (const title of PAGE_TITLES) {
    if (!text.includes(title)) {
      throw new Error(`the saved text does not name "${title}": not the DoD OCONUS table`);
    }
  }
  const rows: RawRow[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || !/\d\d\/\d\d\/\d{4}$/.test(trimmed)) continue;
    const tokens = trimmed.split(/ {2,}/).filter((token) => token !== '');
    const last = tokens.length - 1;
    if (
      (tokens.length !== 10 && tokens.length !== 11) ||
      !/^\d\d\/\d\d$/.test(tokens[2] ?? '') ||
      !/^\d\d\/\d\d$/.test(tokens[3] ?? '') ||
      tokens.slice(4, last).some((token) => !/^\d+$/.test(token)) ||
      !/^\d\d\/\d\d\/\d{4}$/.test(tokens[last] ?? '')
    ) {
      throw new Error(`unknown table structure at line: ${trimmed.slice(0, 80)}`);
    }
    rows.push({
      state: tokens[0] ?? '',
      location: tokens[1] ?? '',
      seasonBegin: tokens[2] ?? '',
      seasonEnd: tokens[3] ?? '',
      meal: tokens[5] ?? '',
      incidental: tokens[7] ?? '',
      effective: tokens[last] ?? '',
    });
  }
  if (rows.length === 0) {
    throw new Error('unknown table structure: the saved text carries no rate rows');
  }
  return rows;
}

/** The oconus records the saved table's non-foreign rows describe for the rules year. */
export function dodPerDiemRecords(text: string, year: number): OconusRecord[] {
  const records: OconusRecord[] = [];
  const seenStates = new Set<string>();
  for (const row of rawRows(text)) {
    if (!(NON_FOREIGN_STATES as readonly string[]).includes(row.state)) continue;
    seenStates.add(row.state);
    const where = `${row.state} / ${row.location}`;
    const { mie, first_last_day } = rateOf(
      centsOf(row.meal, `${where}'s local meal`) + centsOf(row.incidental, `${where}'s incidental`),
      where,
    );
    const effective = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(row.effective);
    if (effective === null) {
      throw new Error(`${where} carries no MM/DD/YYYY effective date: ${row.effective}`);
    }
    const effectiveFrom = `${effective[3] ?? ''}-${effective[1] ?? ''}-${effective[2] ?? ''}`;
    const postalCodes: Record<string, string> = POSTAL_CODES;
    const postal = postalCodes[row.state];
    if (postal === undefined) {
      throw new Error(`the table carries a non-foreign state with no postal code: ${row.state}`);
    }
    const key = row.location === '[OTHER]' ? `Other, ${postal}` : `${row.location}, ${postal}`;
    if (row.seasonBegin === '01/01' && row.seasonEnd === '12/31') {
      records.push({ key, from: effectiveFrom, to: null, mie, first_last_day, country: row.state });
      continue;
    }
    for (const window of seasonWindows(row.seasonBegin, row.seasonEnd, year, where)) {
      records.push({
        key,
        from: window.from,
        to: window.to,
        mie,
        first_last_day,
        country: row.state,
      });
    }
  }
  for (const state of ANCHOR_STATES) {
    if (!seenStates.has(state)) {
      throw new Error(`the saved table carries no ${state} rows: not the DoD OCONUS table`);
    }
  }
  return records;
}

function main(argv: string[]): void {
  const [rulesDir, textPath, retrieved] = argv;
  if (rulesDir === undefined || textPath === undefined || retrieved === undefined) {
    throw new Error('usage: vendor_dod_per_diem.js <rules_dir> <oconus_txt> <retrieval_date>');
  }
  const year = /^ty(\d{4})$/.exec(basename(rulesDir))?.[1];
  if (year === undefined) {
    throw new Error(`rules_dir is not a rules year directory: ${basename(rulesDir)}`);
  }
  const perDiem = JSON.parse(readFileSync(join(rulesDir, 'per_diem.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  const records = dodPerDiemRecords(readFileSync(textPath, 'utf8'), Number(year));
  const { perDiem: updated, inserted, superseded } = insertOconusRecords(perDiem, records);
  const manifest = JSON.parse(readFileSync(join(rulesDir, 'manifest.json'), 'utf8')) as {
    files: Record<string, { source_url: string; fetched: string }[]>;
  };
  upsertManifestEntry(manifest, 'per_diem.json', DOD_SOURCE_URL, retrieved);

  writeFileSync(join(rulesDir, 'per_diem.json'), `${JSON.stringify(updated, null, 2)}\n`);
  writeFileSync(join(rulesDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `inserted ${String(inserted.length)} records, superseded ${String(superseded.length)}: ${superseded.join(', ')}`,
  );
}

if (require.main === module) {
  main(process.argv.slice(2));
}
