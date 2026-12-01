// The shapes the importer's writes hold, stated once for its two callers: the importer's gates
// (apps/worker/src/importer) and `check_outputs`, so the agent's own build refuses what the
// import would. Each function judges the files' content only: nothing here reads a database, and
// a returned sentence names the field and the rule, never a value. Decision record 0019 item 6.
import { SCALE, parseDec, toCents } from './money';

type Json = Record<string, unknown>;

/** Whether the write path's `toCents(parseDec(String(value)))` would accept the value. */
export function isDecimalString(value: unknown): boolean {
  try {
    toCents(parseDec(String(value)));
    return true;
  } catch {
    return false;
  }
}

/** Whether the value parses as a decimal and is not negative — the carried balances' rule. */
function isNonNegativeDecimalString(value: unknown): boolean {
  return isDecimalString(value) && parseDec(String(value)).v >= 0n;
}

/** An integer a number or decimal string carries, or null — a fractional mile cannot be stored. */
export function integerOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value !== 'string') return null;
  let parsed: bigint;
  try {
    parsed = parseDec(value).v;
  } catch {
    return null;
  }
  return parsed % SCALE === 0n ? Number(parsed / SCALE) : null;
}

// A real calendar day, not a shape: Date.parse would roll 2026-02-30 into March, while the column
// is a Postgres date. The UTC round-trip pins the parts.
export function isIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDayCount(value: unknown): boolean {
  if (value === null) return true;
  const days = integerOf(value);
  return days !== null && days >= 0;
}

/**
 * The rule a profile entity entry's day counts, services note and parcels break, as the clause
 * after "profile.resolved.json entity entry N", or null. A field the entry omits leaves the stored
 * column, so only a present field is judged.
 */
export function entityFieldProblem(entry: Json): string | null {
  for (const field of ['fair_rental_days', 'personal_use_days', 'stay_count'] as const) {
    const value = entry[field];
    if (value !== undefined && !isDayCount(value)) {
      return `field ${field} must be a non-negative integer or null`;
    }
  }
  const note = entry['services_note'];
  if (note !== undefined && note !== null && typeof note !== 'string') {
    return 'field services_note must be a string or null';
  }
  const parcels = entry['parcels'];
  if (parcels !== undefined && parcels !== null) {
    if (!Array.isArray(parcels) || parcels.some((parcel) => typeof parcel !== 'string')) {
      return 'field parcels must be a list of strings';
    }
  }
  return null;
}

/** The rule the profile's `vehicles_used_together` count breaks, or null. */
export function vehiclesUsedTogetherProblem(profile: unknown): string | null {
  const value = isRecord(profile) ? profile['vehicles_used_together'] : undefined;
  if (value === undefined || value === null) return null;
  const count = integerOf(value);
  return count === null || count < 0
    ? 'field vehicles_used_together must be a non-negative integer or null'
    : null;
}

/**
 * The rule a profile vehicle entry's description breaks, as the clause after "profile.resolved.json
 * vehicle entry N", or null: the report joins a vehicle by its description, so it is non-empty and
 * no two entries share one. `seen` collects the descriptions of the entries judged so far.
 */
export function vehicleDescriptionProblem(entry: Json, seen: Set<string>): string | null {
  const description = entry['description'];
  if (typeof description !== 'string' || description === '') {
    return 'field description must be a non-empty string';
  }
  if (seen.has(description)) return 'repeats a vehicle description';
  seen.add(description);
  return null;
}

/**
 * The rule a profile vehicle entry's first business use date and carried depreciation break, as
 * the clause after "profile.resolved.json vehicle entry N", or null. `inserts` is whether the entry
 * names no stored vehicle: the date column is NOT NULL, so an inserting entry must carry one.
 */
export function vehicleFieldProblem(entry: Json, inserts: boolean): string | null {
  const firstUse = entry['first_business_use_date'];
  if (firstUse === undefined && inserts) {
    return 'field first_business_use_date is required on an entry that inserts';
  }
  if (firstUse !== undefined && !isIsoCalendarDate(firstUse)) {
    return 'field first_business_use_date is not an ISO calendar date';
  }
  const taken = entry['depreciation_taken'];
  if (taken !== undefined && taken !== null && !isNonNegativeDecimalString(taken)) {
    return 'field depreciation_taken must be a non-negative decimal string';
  }
  return null;
}

/**
 * The rule a ledger item breaks in the three fields the write keys and prices its row by, as the
 * clause after "ledger.json item N", or null: a string id, an amount the write's cents parse
 * accepts, a string date.
 */
export function ledgerItemShapeProblem(item: Json): string | null {
  if (typeof item['id'] !== 'string') return 'field id must be a string';
  if (!isDecimalString(item['amount'])) return 'field amount is not a decimal';
  if (typeof item['date'] !== 'string') return 'field date must be a string';
  return null;
}

/**
 * The rule a ledger change's new value breaks, as the clause after "ledger_changes.json entry N",
 * or null. The settled marker is only ever set: no answer unsettles a line (issue #1153).
 */
export function ledgerChangeValueProblem(change: Json): string | null {
  if (change['field'] === 'amount' && !isDecimalString(change['to'])) {
    return 'field amount is not a decimal';
  }
  if (change['field'] === 'date' && !isIsoCalendarDate(change['to'])) {
    return 'field date must be an ISO calendar date';
  }
  if (change['field'] === 'meal' && typeof change['to'] !== 'boolean') {
    return 'field meal must be true or false';
  }
  if (change['field'] === 'settled' && change['to'] !== true) {
    return 'field settled must be true';
  }
  return null;
}

function isWholeMiles(value: unknown): boolean {
  const miles = integerOf(value);
  return miles !== null && miles >= 0;
}

/**
 * The rule one use of a profile vehicle entry breaks in its miles, as the clause after
 * "profile.resolved.json vehicle entry N use M", or null. Both land in NOT NULL integer columns
 * that a fractional or negative value would throw on after the claim.
 */
export function vehicleUseMilesProblem(use: Json): string | null {
  const businessMiles = use['business_miles'];
  if (businessMiles !== undefined && !isWholeMiles(businessMiles)) {
    return 'field business_miles must be a non-negative integer';
  }
  const miles = use['miles'];
  if (miles === undefined || miles === null) return null;
  if (!Array.isArray(miles)) return 'field miles must be an array';
  for (const [bandIndex, rawBand] of miles.entries()) {
    const bandName = `miles band ${String(bandIndex)}`;
    if (!isRecord(rawBand)) return `${bandName} must be an object`;
    if (!isIsoCalendarDate(rawBand['from']) || !isIsoCalendarDate(rawBand['to'])) {
      return `${bandName} must carry ISO from and to dates`;
    }
    if (!isWholeMiles(rawBand['miles'])) {
      return `${bandName} must carry a non-negative integer miles value`;
    }
  }
  return null;
}

/** The rule a finding's text breaks, or null: the write stores `message` as the finding's text. */
export function findingMessageProblem(finding: Json): string | null {
  return typeof finding['message'] === 'string' ? null : 'field message must be a string';
}

/** Whether a `cites` entry names a ledger item (L0001) rather than a file. */
export function isLedgerCite(cite: string): boolean {
  return /^L\d+$/.test(cite);
}

/** Whether a `cites` list names a ledger id the union of confirmed and added ids does not carry. */
export function citesUnknownLedgerId(cites: unknown, known: ReadonlySet<string>): boolean {
  if (!Array.isArray(cites)) return false;
  return cites.some((cite) => typeof cite === 'string' && isLedgerCite(cite) && !known.has(cite));
}
