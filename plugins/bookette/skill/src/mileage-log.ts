// A mileage log's drive rows, read by code as a bank export's are (issue #1944, decision records
// 0177 and 0189): the model that reads the log names its columns (the date, the miles and the
// purpose), and code reads every row, then sums the miles by the rules file's rate periods and by
// the purpose label as printed. Every figure it returns is computed from the cells. Pure: the
// caller hands in the sheet's records and the tax year's bands (`mileageBandsOf`), so a new year's
// rates are data, not code.

import { DATE_ORDERS, GROUPED, anotherOrderSorts, tableDate } from './export-table';
import type { DateOrder } from './export-table';

/** The roles a mileage log's table names, each a 0-based field position or null. */
export const MILEAGE_ROLES = ['date', 'miles', 'purpose'] as const;
export type MileageRole = (typeof MILEAGE_ROLES)[number];

/** The table the reading model declares for a log: its header as printed (null for none), each
 *  role's column, the date order and the decimal mark. */
export interface MileageTable {
  readonly header: readonly string[] | null;
  readonly columns: Readonly<Record<MileageRole, number | null>>;
  readonly date_order: DateOrder;
  readonly decimal_mark: '.' | ',';
}

/** Why code refuses a declared table: typed, never carrying a cell's value. */
export const MILEAGE_TABLE_PROBLEMS = [
  'mileage_table_roles',
  'mileage_no_miles_column',
  'mileage_table_header_absent',
  'mileage_table_column_out_of_range',
  'mileage_table_no_drive',
  'mileage_date_unreadable',
  'mileage_dates_unsorted',
  'mileage_miles_unreadable',
] as const;
export type MileageTableProblem = (typeof MILEAGE_TABLE_PROBLEMS)[number];

/** One drive row: its record index in the sheet, its day, its miles in hundredths and its purpose
 *  label as printed (trimmed; empty when the row prints none). */
export interface Drive {
  readonly record: number;
  readonly iso: string;
  readonly hundredths: bigint;
  readonly purpose: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const position = (value: unknown): number | null | undefined =>
  value === null
    ? null
    : Number.isSafeInteger(value) && Number(value) >= 0
      ? Number(value)
      : undefined;

/** A declared table read strictly, or null when its shape is not one. */
export function mileageTableOf(value: unknown): MileageTable | null {
  if (!isRecord(value) || !isRecord(value['columns'])) return null;
  const header = value['header'];
  if (
    header !== null &&
    !(Array.isArray(header) && header.every((cell) => typeof cell === 'string'))
  ) {
    return null;
  }
  const raw = value['columns'];
  const columns: Partial<Record<MileageRole, number | null>> = {};
  for (const role of MILEAGE_ROLES) {
    const at = position(raw[role] ?? null);
    if (at === undefined) return null;
    columns[role] = at;
  }
  const order = value['date_order'];
  const mark = value['decimal_mark'];
  if (!(DATE_ORDERS as readonly unknown[]).includes(order)) return null;
  if (mark !== '.' && mark !== ',') return null;
  return {
    header,
    columns: columns as Record<MileageRole, number | null>,
    date_order: order as DateOrder,
    decimal_mark: mark,
  };
}

const trimmed = (cells: readonly string[]): string[] => {
  const out = cells.map((cell) => cell.trim());
  while (out.length > 0 && out.at(-1) === '') out.pop();
  return out;
};

/** A cell's miles as non-negative hundredths (thousands separators and a trailing unit set aside),
 *  or null. */
export function milesHundredths(cell: string, mark: '.' | ','): bigint | null {
  const text = cell.trim().replace(/\s*(?:mi|miles?)\.?$/i, '');
  if (!GROUPED[mark].test(text)) return null;
  const plain = mark === '.' ? text.replace(/,/g, '') : text.replace(/\./g, '').replace(',', '.');
  const [whole = '', fraction = ''] = plain.split('.');
  return BigInt(whole) * 100n + BigInt(`${fraction}00`.slice(0, 2));
}

/**
 * The drive rows a declared table reads from a log's records, the dated rows whose miles cell is
 * blank (`blank`, by record index), and every problem with the table. A drive is a record below
 * the header whose date cell is a date in some order; each must read under the table, so a footer
 * or a repeated header is passed over and a wrong date order or a miles cell that prints
 * something other than miles is refused rather than read short.
 */
export function readMileageTable(
  records: readonly (readonly string[])[],
  table: MileageTable,
): { drives: Drive[]; blank: number[]; problems: MileageTableProblem[] } {
  const { columns } = table;
  if (columns.date === null) return { drives: [], blank: [], problems: ['mileage_table_roles'] };
  // A log that prints odometer readings and no miles column is not read: no role takes the
  // readings, and no figure is derived from them (founder, 2026-11-18).
  if (columns.miles === null) {
    return { drives: [], blank: [], problems: ['mileage_no_miles_column'] };
  }
  let from = 0;
  if (table.header !== null) {
    const wanted = trimmed(table.header);
    const at = records.findIndex((record) => {
      const cells = trimmed(record);
      return cells.length === wanted.length && cells.every((cell, i) => cell === wanted[i]);
    });
    if (at < 0) return { drives: [], blank: [], problems: ['mileage_table_header_absent'] };
    from = at + 1;
  }
  const width = records.slice(Math.max(0, from - 1)).reduce((w, r) => Math.max(w, r.length), 0);
  if (MILEAGE_ROLES.some((role) => (columns[role] ?? -1) >= width)) {
    return { drives: [], blank: [], problems: ['mileage_table_column_out_of_range'] };
  }
  const problems = new Set<MileageTableProblem>();
  const drives: Drive[] = [];
  const blank: number[] = [];
  const dateCells: string[] = [];
  for (let index = from; index < records.length; index++) {
    const record = records[index] ?? [];
    const cell = record[columns.date] ?? '';
    if (!DATE_ORDERS.some((order) => tableDate(cell, order) !== null)) continue;
    const iso = tableDate(cell, table.date_order);
    if (iso === null) {
      problems.add('mileage_date_unreadable');
      continue;
    }
    const milesCell = record[columns.miles] ?? '';
    // A dated row with nothing in its miles cell, as a log printed ahead of the year leaves, is
    // no drive: it is counted apart and summed nowhere.
    if (milesCell.trim() === '') {
      blank.push(index);
      continue;
    }
    const hundredths = milesHundredths(milesCell, table.decimal_mark);
    if (hundredths === null) {
      problems.add('mileage_miles_unreadable');
      continue;
    }
    const purpose = columns.purpose === null ? '' : (record[columns.purpose] ?? '').trim();
    drives.push({ record: index, iso, hundredths, purpose });
    dateCells.push(cell);
  }
  // A day-first log read month-first parses every day up to the 12th; the order is wrong when
  // another one reads every drive's date and sorts them where the declared one does not.
  if (
    anotherOrderSorts(
      drives.map((drive) => drive.iso),
      dateCells,
      table.date_order,
    )
  ) {
    problems.add('mileage_dates_unsorted');
  }
  if (drives.length === 0 && problems.size === 0) problems.add('mileage_table_no_drive');
  return { drives, blank, problems: [...problems] };
}

/** One rate period of the rules file, as `mileageBandsOf` returns it. */
export interface RateBand {
  readonly from: string;
  readonly to: string;
}

/** One purpose label's miles: per rate period in the bands' order, and the rows they sum. */
export interface PurposeMiles {
  readonly purpose: string;
  readonly bands: readonly {
    readonly from: string;
    readonly to: string;
    readonly hundredths: bigint;
  }[];
  readonly hundredths: bigint;
  readonly records: readonly number[];
}

/**
 * The drives' miles summed by purpose label (in the order each label first appears) and by rate
 * period, with the rows each sum reads. A drive no band covers is counted apart (`outside`), in no
 * label's sum, so another year's drive never prices under this year's rates.
 */
export function sumDrives(
  drives: readonly Drive[],
  bands: readonly RateBand[],
): { readonly purposes: readonly PurposeMiles[]; readonly outside: readonly number[] } {
  const purposes = new Map<string, { bands: bigint[]; records: number[] }>();
  const outside: number[] = [];
  for (const drive of drives) {
    const band = bands.findIndex((each) => drive.iso >= each.from && drive.iso <= each.to);
    if (band < 0) {
      outside.push(drive.record);
      continue;
    }
    const entry = purposes.get(drive.purpose) ?? { bands: bands.map(() => 0n), records: [] };
    entry.bands[band] = (entry.bands[band] ?? 0n) + drive.hundredths;
    entry.records.push(drive.record);
    purposes.set(drive.purpose, entry);
  }
  return {
    purposes: [...purposes].map(([purpose, entry]) => ({
      purpose,
      bands: bands.map((band, at) => ({
        from: band.from,
        to: band.to,
        hundredths: entry.bands[at] ?? 0n,
      })),
      hundredths: entry.bands.reduce((sum, value) => sum + value, 0n),
      records: entry.records,
    })),
    outside,
  };
}

/** Every drive's miles summed by purpose label, whatever its day: what a total the log prints
 *  covers, so no rate period splits it. */
export function milesByLabel(drives: readonly Drive[]): PurposeMiles[] {
  const sums = new Map<string, { hundredths: bigint; records: number[] }>();
  for (const drive of drives) {
    const entry = sums.get(drive.purpose) ?? { hundredths: 0n, records: [] };
    entry.hundredths += drive.hundredths;
    entry.records.push(drive.record);
    sums.set(drive.purpose, entry);
  }
  return [...sums].map(([purpose, entry]) => ({ purpose, bands: [], ...entry }));
}

/** A total a log prints: a purpose label's miles, or the whole log's (`purpose` null). */
export interface PrintedTotal {
  readonly purpose: string | null;
  readonly hundredths: bigint;
}

/** The printed totals the rows do not add up to, by label (null for the whole log). */
export function disagreeingTotals(
  purposes: readonly PurposeMiles[],
  printed: readonly PrintedTotal[],
): (string | null)[] {
  const all = purposes.reduce((sum, each) => sum + each.hundredths, 0n);
  return printed
    .filter((total) => {
      const rows =
        total.purpose === null
          ? all
          : (purposes.find((each) => each.purpose === total.purpose)?.hundredths ?? 0n);
      return rows !== total.hundredths;
    })
    .map((total) => total.purpose);
}

/** A purpose's sums lack a rate period the caller priced: the sums came from other bands. */
export class LogBandsError extends Error {
  readonly code = 'log_band_missing';
  constructor() {
    super('a log purpose carries no sum for a rate period being priced');
  }
}

/**
 * A use's miles from the log rows its place's labels map to: each rate period's sum rounded to a
 * whole mile half-up, once per period and never per drive, so the stored band is the column's
 * whole miles and the total is the bands' sum.
 */
export function logUseMiles(
  purposes: readonly PurposeMiles[],
  labels: readonly string[],
  bands: readonly RateBand[],
): {
  readonly bands: readonly { readonly from: string; readonly to: string; readonly miles: number }[];
  readonly miles: number;
  readonly records: readonly number[];
} {
  const mapped = purposes.filter((each) => labels.includes(each.purpose));
  const whole = bands.map((band) => {
    const hundredths = mapped.reduce((sum, each) => {
      const own = each.bands.find((one) => one.from === band.from && one.to === band.to);
      if (own === undefined) throw new LogBandsError();
      return sum + own.hundredths;
    }, 0n);
    return { from: band.from, to: band.to, miles: Number((hundredths + 50n) / 100n) };
  });
  return {
    bands: whole,
    miles: whole.reduce((sum, band) => sum + band.miles, 0),
    records: mapped.flatMap((each) => each.records).sort((a, b) => a - b),
  };
}

/** Why a label mapping is not taken, typed and never carrying the label. */
export type LabelMappingProblem = 'label_not_printed' | 'place_not_staged' | 'label_repeated';

/**
 * The anchors any label mapping is held to, whoever wrote it (the model or code): every mapped
 * label is a purpose the log prints, verbatim; every place is a staged one, or `personal` or
 * `commuting`; no label is mapped twice. The labels the log prints that the mapping leaves out are
 * returned as `unmapped`, each a question for the person.
 */
export function labelMappingProblems(
  printed: readonly string[],
  mapping: readonly { readonly label: string; readonly place: string }[],
  stagedPlaces: readonly string[],
): { readonly problems: readonly LabelMappingProblem[]; readonly unmapped: readonly string[] } {
  const problems = new Set<LabelMappingProblem>();
  const seen = new Set<string>();
  for (const { label, place } of mapping) {
    if (!printed.includes(label)) problems.add('label_not_printed');
    if (place !== 'personal' && place !== 'commuting' && !stagedPlaces.includes(place)) {
      problems.add('place_not_staged');
    }
    if (seen.has(label)) problems.add('label_repeated');
    seen.add(label);
  }
  return { problems: [...problems], unmapped: printed.filter((label) => !seen.has(label)) };
}

/** One drive as a staged reading stores it: the sheet row it was read from, its day, its miles
 *  as a decimal string of at most two places and its purpose label as printed. Code writes it
 *  from the declared table (`readMileageTable`); the model never does. */
export interface StagedDrive {
  readonly row: number;
  readonly date: string;
  readonly miles: string;
  readonly purpose: string;
}

/** A drive as a reading stores it, from one `readMileageTable` drive. */
export function stagedDriveOf(drive: Drive): StagedDrive {
  return {
    row: drive.record,
    date: drive.iso,
    miles: decimalMiles(drive.hundredths),
    purpose: drive.purpose,
  };
}

/** Hundredths of a mile as the decimal string a reading stores: `"12.50"`. */
export function decimalMiles(hundredths: bigint): string {
  return `${String(hundredths / 100n)}.${String(hundredths % 100n).padStart(2, '0')}`;
}

/** One staged log: its drives across its pages, each `record` the drive's place in the document
 *  (page order, then row order) and `rows` its page and its place among that page's drives (the
 *  first drive is 1: the reading keeps no blank row, so a sheet row number would not be the one
 *  the person sees), the problems its pages were read with, whether a total it prints could not
 *  be read, and the totals it does print. */
export interface StagedLog {
  readonly drives: readonly Drive[];
  readonly rows: readonly { readonly page: number; readonly row: number }[];
  readonly problems: readonly string[];
  readonly printedUnreadable: boolean;
  /** Each printed total with the page it is printed on, since a sheet's totals add up its own
   *  drives. */
  readonly printed: readonly (PrintedTotal & { readonly page: number })[];
}

/** A total the log prints whose miles code could not read: noted, never a reason to refuse the
 *  rows (`mileage_printed_problems`). */
export const MILEAGE_PRINTED_TOTAL_UNREADABLE = 'mileage_printed_total_unreadable';

const STAGED_MILES = /^\d+(?:\.\d{1,2})?$/;

const stagedHundredths = (value: unknown): bigint | null => {
  if (typeof value !== 'string' || !STAGED_MILES.test(value)) return null;
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(`${fraction}00`.slice(0, 2));
};

/**
 * The log a staged reading file carries, or null when no page of it carries a declared mileage
 * table. A page's drives, problems and printed totals are code's (`drives`, `mileage_problems`,
 * `printed_totals`); a drive or total not in the stored shape is a `mileage_staged_shape`
 * problem, so a hand-edited reading prices nothing.
 */
export function stagedLogOf(reading: unknown): StagedLog | null {
  if (!isRecord(reading) || !Array.isArray(reading['pages'])) return null;
  const drives: Drive[] = [];
  const rows: { page: number; row: number }[] = [];
  const problems = new Set<string>();
  const printed: (PrintedTotal & { page: number })[] = [];
  let printedUnreadable = false;
  let logged = false;
  for (const page of reading['pages'] as unknown[]) {
    // A page whose declared table code refused stores no table and its problems, which make the
    // document a log code cannot price (noted, never consumed unread).
    const refused =
      isRecord(page) &&
      Array.isArray(page['mileage_problems']) &&
      page['mileage_problems'].length > 0;
    if (
      !isRecord(page) ||
      ((page['mileage_table'] === undefined || page['mileage_table'] === null) && !refused)
    ) {
      continue;
    }
    logged = true;
    const pageNumber = Number(page['page']);
    let onPage = 0;
    if (
      Array.isArray(page['mileage_printed_problems']) &&
      page['mileage_printed_problems'].includes(MILEAGE_PRINTED_TOTAL_UNREADABLE)
    ) {
      printedUnreadable = true;
    }
    for (const problem of Array.isArray(page['mileage_problems']) ? page['mileage_problems'] : []) {
      problems.add(String(problem));
    }
    for (const raw of Array.isArray(page['drives']) ? (page['drives'] as unknown[]) : []) {
      const hundredths = isRecord(raw) ? stagedHundredths(raw['miles']) : null;
      if (
        !isRecord(raw) ||
        hundredths === null ||
        !Number.isSafeInteger(raw['row']) ||
        typeof raw['date'] !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(raw['date']) ||
        typeof raw['purpose'] !== 'string'
      ) {
        problems.add('mileage_staged_shape');
        continue;
      }
      drives.push({ record: drives.length, iso: raw['date'], hundredths, purpose: raw['purpose'] });
      onPage += 1;
      rows.push({ page: pageNumber, row: onPage });
    }
    for (const raw of Array.isArray(page['printed_totals'])
      ? (page['printed_totals'] as unknown[])
      : []) {
      const hundredths = isRecord(raw) ? stagedHundredths(raw['miles']) : null;
      const purpose = isRecord(raw) ? raw['purpose'] : undefined;
      if (hundredths === null || (purpose !== null && typeof purpose !== 'string')) {
        problems.add('mileage_staged_shape');
        continue;
      }
      printed.push({ purpose, hundredths, page: pageNumber });
    }
  }
  return logged ? { drives, rows, problems: [...problems], printedUnreadable, printed } : null;
}
