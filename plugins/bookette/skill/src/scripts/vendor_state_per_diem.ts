/**
 * Vendors the State Department's all-locations foreign per-diem table into the rules tree (the
 * design note docs/design-notes/per-diem-foreign-coverage-bulk-vendor.md). Pure at the core: the
 * saved page's HTML in, the oconus records out. The CLI is the refresh path a person runs after
 * saving the page; nothing fetches it at build or test time, and the CLI makes no network call.
 *
 * Usage: node dist/scripts/vendor_state_per_diem.js <rules_dir> <saved_html> <retrieval_date>
 * The saved page is the one-request all-locations table: a POST to
 * https://allowances.state.gov/web920/per_diem_action.asp with body `MenuHide=1&CountryCode=0000`
 * (the rates are POST-only; the site's GET routes return the homepage template). The retrieval
 * date lands in `manifest.json`'s entry for `per_diem.json`.
 *
 * The page is "Foreign Per Diem Rates In U.S. Dollars, DSSR 925, All Locations". Each rate row
 * is one `<tr>` of nine `<td>`s titled Country Name, Post Name, Season Begin, Season End,
 * Maximum Lodging Rate, M & IE Rate, Maximum Per Diem Rate, then a footnote cell and the row's
 * effective date. A row whose seasons are the whole year (01/01-12/31) becomes an open-ended
 * record effective the row's own date; any other season expands into concrete dated windows for
 * the rules year. The post's name is kept as the table prints it; a post named Other becomes the
 * country's `Other, <Country>` record; the table's own catch-all row (Other Foreign Localities)
 * becomes the world record under its printed name. Unknown page structure throws.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { isValidDay } from '../dates';
import {
  centsOf,
  insertOconusRecords,
  rateOf,
  upsertManifestEntry,
  type OconusRecord,
} from './per_diem_vendor';

export const STATE_SOURCE_URL = 'https://allowances.state.gov/web920/per_diem_action.asp';

const PAGE_TITLES = ['Foreign Per Diem Rates In U.S. Dollars', 'DSSR 925'] as const;

const COLUMN_TITLES = [
  'Country Name',
  'Post Name',
  'Season Begin',
  'Season End',
  'Maximum Lodging Rate',
  'M & IE Rate',
  'Maximum Per Diem Rate',
] as const;

interface RawRow {
  country: string;
  post: string;
  seasonBegin: string;
  seasonEnd: string;
  mie: string;
  effective: string;
}

/** The page's rate rows, each cell's text, thrown on any row whose columns are not the table's. */
function rawRows(html: string): RawRow[] {
  for (const title of PAGE_TITLES) {
    if (!html.includes(title)) {
      throw new Error(
        `the saved page does not name "${title}": not the DSSR 925 all-locations table`,
      );
    }
  }
  const rows: RawRow[] = [];
  for (const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
    const body = tr[1] ?? '';
    const cells = [...body.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/g)].map(
      (td) => [td[1] ?? '', stripTags(td[2] ?? '')] as const,
    );
    const first = cells[0];
    if (first === undefined || !/title=['"]Country Name['"]/.test(first[0])) continue;
    if (cells.length !== 9) {
      throw new Error('unknown page structure: a rate row does not carry nine cells');
    }
    const named = cells.slice(0, 7).map(([attrs]) => {
      const title = /title=['"]([^'"]*)['"]/.exec(attrs)?.[1];
      return title === undefined ? null : title;
    });
    const expected: readonly (string | null | undefined)[] = [...COLUMN_TITLES, null];
    if (named.some((title, index) => title !== expected[index])) {
      throw new Error("unknown page structure: a rate row's columns are not the table's");
    }
    const cell = (index: number): string => {
      const value = cells[index]?.[1];
      if (value === undefined || value.trim() === '') {
        throw new Error('unknown page structure: a rate row carries an empty required cell');
      }
      return value.trim();
    };
    rows.push({
      country: cell(0),
      post: cell(1),
      seasonBegin: cell(2),
      seasonEnd: cell(3),
      mie: cell(5),
      effective: cell(8),
    });
  }
  if (rows.length === 0) {
    throw new Error('unknown page structure: the saved page carries no rate rows');
  }
  return rows;
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ');
}

/** `MM/DD` as that year's ISO day, refusing a month-day no month has. */
function monthDay(monthDayText: string, year: number, where: string): string {
  const match = /^(\d\d)\/(\d\d)$/.exec(monthDayText);
  if (match === null) throw new Error(`${where} is not a MM/DD season date: ${monthDayText}`);
  const iso = `${String(year)}-${match[1] ?? ''}-${match[2] ?? ''}`;
  if (!isValidDay(iso)) throw new Error(`${where} is not a real season date: ${monthDayText}`);
  return iso;
}

/**
 * The windows a season covers in the rules year: a whole-year season is open-ended (null), any
 * other season its concrete span, a season wrapping the year's end both spans.
 */
export function seasonWindows(
  seasonBegin: string,
  seasonEnd: string,
  year: number,
  where: string,
): { from: string; to: string | null }[] {
  const begin = monthDay(seasonBegin, year, where);
  const end = monthDay(seasonEnd, year, where);
  if (begin <= end) return [{ from: begin, to: end }];
  const yearText = String(year);
  return [
    { from: begin, to: `${yearText}-12-31` },
    { from: `${yearText}-01-01`, to: end },
  ];
}

/** The oconus records the saved page's rows describe for the rules year. */
export function statePerDiemRecords(html: string, year: number): OconusRecord[] {
  const records: OconusRecord[] = [];
  for (const row of rawRows(html)) {
    const where = `${row.country} / ${row.post}`;
    const { mie, first_last_day } = rateOf(centsOf(row.mie, `${where}'s M&IE`), where);
    const effective = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(row.effective);
    if (effective === null) {
      throw new Error(`${where} carries no MM/DD/YYYY effective date: ${row.effective}`);
    }
    const effectiveFrom = `${effective[3] ?? ''}-${effective[1] ?? ''}-${effective[2] ?? ''}`;
    if (!isValidDay(effectiveFrom)) {
      throw new Error(`${where} carries no real effective date: ${row.effective}`);
    }
    if (row.post === 'Other Foreign Localities') {
      if (row.seasonBegin !== '01/01' || row.seasonEnd !== '12/31') {
        throw new Error(`the world catch-all row carries a season: ${where}`);
      }
      records.push({
        key: row.post,
        from: effectiveFrom,
        to: null,
        mie,
        first_last_day,
        country: row.country,
      });
      continue;
    }
    const key = row.post === 'Other' ? `Other, ${row.country}` : `${row.post}, ${row.country}`;
    if (row.seasonBegin === '01/01' && row.seasonEnd === '12/31') {
      records.push({
        key,
        from: effectiveFrom,
        to: null,
        mie,
        first_last_day,
        country: row.country,
      });
      continue;
    }
    for (const window of seasonWindows(row.seasonBegin, row.seasonEnd, year, where)) {
      records.push({
        key,
        from: window.from,
        to: window.to,
        mie,
        first_last_day,
        country: row.country,
      });
    }
  }
  return records;
}

function main(argv: string[]): void {
  const [rulesDir, htmlPath, retrieved] = argv;
  if (rulesDir === undefined || htmlPath === undefined || retrieved === undefined) {
    throw new Error('usage: vendor_state_per_diem.js <rules_dir> <saved_html> <retrieval_date>');
  }
  const year = /^ty(\d{4})$/.exec(basename(rulesDir))?.[1];
  if (year === undefined) {
    throw new Error(`rules_dir is not a rules year directory: ${basename(rulesDir)}`);
  }
  const perDiem = JSON.parse(readFileSync(join(rulesDir, 'per_diem.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  const records = statePerDiemRecords(readFileSync(htmlPath, 'utf8'), Number(year));
  const { perDiem: updated, inserted, superseded } = insertOconusRecords(perDiem, records);
  const manifest = JSON.parse(readFileSync(join(rulesDir, 'manifest.json'), 'utf8')) as {
    files: Record<string, { source_url: string; fetched: string }[]>;
  };
  upsertManifestEntry(manifest, 'per_diem.json', STATE_SOURCE_URL, retrieved);

  writeFileSync(join(rulesDir, 'per_diem.json'), `${JSON.stringify(updated, null, 2)}\n`);
  writeFileSync(join(rulesDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `inserted ${String(inserted.length)} records, superseded ${String(superseded.length)}: ${superseded.join(', ')}`,
  );
}

if (require.main === module) {
  main(process.argv.slice(2));
}
