// The shapes the importer's writes hold, stated once for its two callers: the importer's gates
// (apps/worker/src/importer) and `check_outputs`, so the agent's own build refuses what the
// import would. Each function judges the files' content only: nothing here reads a database, and
// a returned sentence names the field and the rule, never a value. Decision record 0019 item 6.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { scanForIdentifiers } from '@bookette/identifier-scan';

import { SCALE, parseDec, toCents } from './money';
import { foldValueKey, parseValueKey } from './web_values';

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

const collapseWhitespace = (text: string): string => text.replace(/\s+/g, ' ');

/** The path a web value's saved page lives at, named by the url's hash (SKILL.md rule 8). */
export function webPagePath(out: string, url: string): string {
  return join(out, 'web_pages', `${createHash('sha256').update(url, 'utf8').digest('hex')}.txt`);
}

/**
 * The rule a web value's quote breaks, as the clause after "web_values.json entry N", or null: no
 * saved page for its url, or a quoted text the page does not carry (whitespace collapsed). An
 * entry with no url is the schema gate's. Nothing in a run writes a saved page, and the agent's
 * Write and Edit are refused there (the runner's `write_web_pages`), so a new web value is refused
 * unless its page is already there, which only a leg resumed with its `out/` carried forward
 * (decision record 0163) can hold. UNVERIFIED: no spec drives a carried `out/web_pages/` page
 * through this check.
 */
export function webValueAnchorProblem(out: string, entry: Json): string | null {
  const url = entry['url'];
  if (typeof url !== 'string') return null;
  const pagePath = webPagePath(out, url);
  if (!existsSync(pagePath)) return 'has no saved page under web_pages/ for its url';
  const page = collapseWhitespace(readFileSync(pagePath, 'utf8'));
  const quoted = entry['quoted_text'];
  return typeof quoted === 'string' && page.includes(collapseWhitespace(quoted))
    ? null
    : 'quoted_text is not anchored on its saved page';
}

/**
 * What the rules data carries where a key's path points: the value at the path, or, where a name
 * before the last is one the data does not carry (the location a web value was looked up for), the
 * values the same path reaches through every name beside it. A last name the data does not carry
 * there reaches nothing. A list is transparent, as it is to Abacus (a group that is a list of
 * effective windows).
 */
function rulesValuesAt(current: unknown, segments: readonly string[]): unknown[] {
  if (Array.isArray(current)) return current.flatMap((element) => rulesValuesAt(element, segments));
  const [head, ...rest] = segments;
  if (head === undefined) return [current];
  if (typeof current !== 'object' || current === null) return [];
  const own = Object.keys(current).find((name) => foldValueKey(name) === foldValueKey(head));
  if (own !== undefined) return rulesValuesAt((current as Json)[own], rest);
  if (rest.length === 0) return [];
  return Object.values(current).flatMap((value) => rulesValuesAt(value, rest));
}

/** Every value a rules file carries under one name, at any depth; a list is transparent. */
function rulesValuesNamed(current: unknown, name: string): unknown[] {
  if (Array.isArray(current)) {
    return (current as unknown[]).flatMap((element) => rulesValuesNamed(element, name));
  }
  if (typeof current !== 'object' || current === null) return [];
  const found: unknown[] = [];
  for (const [own, value] of Object.entries(current as Json)) {
    if (foldValueKey(own) !== foldValueKey(name)) found.push(...rulesValuesNamed(value, name));
    else if (Array.isArray(value)) found.push(...(value as unknown[]));
    else found.push(value);
  }
  return found;
}

/** A dollar amount as the rules data writes one: whole dollars and two decimals. */
const MONEY_STRING = /^\d+\.\d{2}$/;

/**
 * Whether a web value's key holds a dollar amount, decided by the rules data and by no list of key
 * names: every value the staged year's rules file carries where the key points is a money string.
 * A lookup is made for what that path lacks — the rules data may carry no location at all beside
 * the one looked up, as it does for nearly every foreign city — so a path that reaches no value
 * is typed by its last name instead: every value the same file carries under that name, at any
 * depth. A key the data does not settle (no such value, or values of any other kind among them)
 * is not one.
 */
export function isMoneyKey(rulesDir: string, key: string): boolean {
  const parsed = parseValueKey(key);
  if (parsed === null) return false;
  let rules: unknown;
  try {
    rules = JSON.parse(readFileSync(join(rulesDir, parsed.file), 'utf8'));
  } catch {
    return false;
  }
  const atPath = rulesValuesAt(rules, parsed.segments);
  const values = atPath.length > 0 ? atPath : rulesValuesNamed(rules, parsed.segments.at(-1) ?? '');
  return (
    values.length > 0 &&
    values.every((value) => typeof value === 'string' && MONEY_STRING.test(value))
  );
}

/**
 * Whether the text states the amount as a figure that is not a percentage: its digits (thousands
 * separators allowed, the cents optional when they are `.00`) as a number of their own, not part
 * of a longer one, at least once with no `%` or "percent" after them. No currency sign is asked
 * for: a table prints a rate as a bare number.
 */
function statesAmount(text: string, amount: string): boolean {
  const [dollars = '', cents = ''] = amount.split('.');
  const whole = String(BigInt(dollars));
  const fraction = cents === '00' ? '(?:\\.00)?' : `\\.${cents}`;
  const plain = text.replace(/(?<=\d),(?=\d{3}(?!\d))/g, '');
  return new RegExp(
    `(?<!\\d)(?<!\\d\\.)0*${whole}${fraction}(?!\\d|\\.\\d)(?!\\s*(?:[%％]|percent))`,
    'i',
  ).test(plain);
}

/**
 * The rule a web value breaks by being recorded in another unit than its key holds, as the clause
 * after "web_values.json item N", or null. For a key that holds a dollar amount (`isMoneyKey`),
 * the value is a money string and the quoted text states that amount as a figure that is not a
 * percentage, so a percentage the page prints beside the amount is not taken for it. Other keys
 * are left alone.
 */
export function webValueUnitProblem(rulesDir: string, entry: Json): string | null {
  const key = entry['key'];
  if (typeof key !== 'string' || !isMoneyKey(rulesDir, key)) return null;
  const value = entry['value'];
  const quoted = entry['quoted_text'];
  if (typeof value !== 'string' || typeof quoted !== 'string') return null;
  if (!MONEY_STRING.test(value)) {
    return 'value must be a dollar amount with two decimals: the key holds a dollar amount; quote the part of the page that states the amount';
  }
  return statesAmount(quoted, value)
    ? null
    : 'quoted_text states this figure only as a percentage, or does not state it: the key holds a dollar amount; quote the part of the page that states the amount';
}

const IDENTIFIER_PARAM = /^(?:ssn|itin|tin)$/i;

/**
 * The reason a url carries an identifier, or null — the kind, never the value. The shapes come
 * from the one shared scanner; a query parameter NAMED ssn, itin or tin is an announcement whatever
 * its value, which is URL semantics, not a shape.
 */
export function urlIdentifierReason(url: string): string | null {
  const match = scanForIdentifiers(url);
  if (match !== null) return `carries an identifier shape (${match.kind})`;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  for (const name of parsed.searchParams.keys()) {
    if (IDENTIFIER_PARAM.test(name)) return 'carries a tax-identifier query parameter';
  }
  return null;
}
