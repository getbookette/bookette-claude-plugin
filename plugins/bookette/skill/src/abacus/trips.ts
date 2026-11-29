/**
 * Trips: each trip's meals both ways, the actual meal lines and the M&IE per diem, each at the
 * rules file's limit, with no winner chosen and no difference computed. The per-diem rate comes
 * from the rules file's windows - the location's own, else the country's Other row, else the
 * world catch-all, each day's step naming a fallback tier - or from a recorded web value the
 * rules file does not carry. A trip whose segments cover one calendar day has no M&IE side (the
 * rules file's `same_day_note`): its row carries `per_diem_applies: false` and null per-diem
 * figures, and its actual meals are shown as for any trip.
 */
import { dayOrdinal, ordinalToDay } from '../dates';
import { addCents, fmtCents, parseDec, percentOfCents, toCents } from '../money';
import { foldValueKey, parsePeriod, periodCovers } from '../web_values';
import { asArray, asObject, idList, strOrNull, text, type Json } from './values';

type Rate = { mie: string; first_last_day: string };
type Cited = { key: string; value: string; url: string };
type WebRate =
  { kind: 'rate'; rate: Rate; source: { key: string; url: string } } | { kind: 'partial' } | null;

/**
 * The state suffixes the GSA standard CONUS rate serves: the 48 states plus
 * DC. AK, HI, PR and the territories sit outside it - their rates are the
 * DoD records of the oconus group - and a location whose suffix is one of
 * these jurisdictions never falls to the oconus Other or catch-all tiers
 * either: a CONUS city the CONUS windows cannot rate (a day past them) is
 * the missing rate it already was, never the foreign floor.
 */
const CONUS_SUFFIXES = new Set([
  'AL',
  'AR',
  'AZ',
  'CA',
  'CO',
  'CT',
  'DC',
  'DE',
  'FL',
  'GA',
  'IA',
  'ID',
  'IL',
  'IN',
  'KS',
  'KY',
  'LA',
  'MA',
  'MD',
  'ME',
  'MI',
  'MN',
  'MO',
  'MS',
  'MT',
  'NC',
  'ND',
  'NE',
  'NH',
  'NJ',
  'NM',
  'NV',
  'NY',
  'OH',
  'OK',
  'OR',
  'PA',
  'RI',
  'SC',
  'SD',
  'TN',
  'TX',
  'UT',
  'VA',
  'VT',
  'WA',
  'WI',
  'WV',
  'WY',
]);

/** A "City, ST" or "City, Country" location as its locality and suffix, each trimmed and lower
 *  cased, so spacing and case around the comma do not matter; null when either is missing. */
function placeKey(location: string): string | null {
  const [city = '', suffix = ''] = location.split(',').map((part) => part.trim().toLowerCase());
  return city === '' || suffix === '' ? null : `${city}, ${suffix}`;
}

/** A window whose dates are absent stays unbounded, as today. */
function windowCovers(window: Json, day: string): boolean {
  const from = window.effective_from;
  const to = window.effective_to;
  if (from !== undefined && from !== null && day < text(from)) return false;
  if (to !== undefined && to !== null && day > text(to)) return false;
  return true;
}

/** A window's effective_from as a comparable string; absent sorts earliest. */
function windowFrom(window: Json): string {
  const from = window.effective_from;
  return from === undefined || from === null ? '' : text(from);
}

/** Which record priced a day: the location's own, the CONUS standard, the country's Other row,
 *  or the world catch-all. */
type RateTier = 'locality' | 'standard' | 'country_other' | 'world';

/**
 * The window choice is per-location: the latest covering window that contains the key, so a
 * table of one window per post (the vendored State and DoD tables) prices every post at its own
 * window, and a newer edition (the State Department's are open-ended and overlap from the new
 * effective date on) still supersedes the older for the keys it carries. Within a group the
 * order is: the location's own entry (`placeKey`, folded), never a same-named city of another
 * state or country - the CONUS table carries Portland, ME and Portland, OR, and Springfield, MA
 * but not Springfield, IL, which GSA's standard rate serves; then, in `conus_mie` only, that
 * standard rate for a location whose suffix is one of the CONUS jurisdictions; then, in
 * `oconus_mie` only, the country's `Other` row (matched on the location's country suffix, the
 * rate DSSR 925 publishes for any location not listed under a country) and the world catch-all
 * (Other Foreign Localities, the State table's own row for a location under no listed country).
 * Unresolved otherwise, so the recorded-web-value arm stays reachable. A location with no
 * suffix names no state or country, so it resolves nothing and its trip reports the missing
 * rate. A day no window covers resolves nothing.
 */
function findRate(
  perDiem: Json,
  location: string,
  day: string,
): { rate: Rate; tier: RateTier } | null {
  const key = placeKey(location);
  const suffix = (location.split(',')[1] ?? '').trim().toUpperCase();
  const countryKey = key === null ? null : `other, ${(key.split(', ')[1] ?? '').trim()}`;
  for (const groupName of ['conus_mie', 'oconus_mie']) {
    const raw = perDiem[groupName];
    const windows = (Array.isArray(raw) ? raw : [raw]).map(asObject);
    let locality: Rate | null = null;
    let localityFrom = '';
    let covering: Json | null = null;
    let coveringFrom = '';
    let countryOther: Rate | null = null;
    let countryOtherFrom = '';
    let world: Rate | null = null;
    let worldFrom = '';
    for (const window of windows) {
      if (!windowCovers(window, day)) continue;
      const from = windowFrom(window);
      if (covering === null || from > coveringFrom) {
        covering = window;
        coveringFrom = from;
      }
      if (key === null) continue;
      const entries = Object.entries(asObject(window.locations));
      const own = entries.find(([name]) => placeKey(name) === key);
      if (own !== undefined && from > localityFrom) {
        locality = asObject(own[1]) as Rate;
        localityFrom = from;
      }
      const other = entries.find(([name]) => placeKey(name) === countryKey);
      if (other !== undefined && from > countryOtherFrom) {
        countryOther = asObject(other[1]) as Rate;
        countryOtherFrom = from;
      }
      const catchAll = entries.find(
        ([name]) => name.trim().toLowerCase() === 'other foreign localities',
      );
      if (catchAll !== undefined && from > worldFrom) {
        world = asObject(catchAll[1]) as Rate;
        worldFrom = from;
      }
    }
    if (locality !== null) return { rate: locality, tier: 'locality' };
    if (groupName === 'conus_mie' && covering !== null && CONUS_SUFFIXES.has(suffix)) {
      const standard = asObject(covering.standard);
      if (standard.mie !== undefined && standard.first_last_day !== undefined) {
        return { rate: standard as Rate, tier: 'standard' };
      }
    }
    if (groupName === 'oconus_mie' && countryOther !== null && !CONUS_SUFFIXES.has(suffix)) {
      return { rate: countryOther, tier: 'country_other' };
    }
    // The catch-all serves a country the table lists no Other row for - a location under no
    // listed country. A listed country whose Other row does not cover the day (an edition
    // not yet effective, or past its last window) resolves nothing: that day stays the
    // missing rate it was before these tables, or a recorded web value's to rate, and is
    // never floored under a country that carries its own rate.
    const countryOfOther = (location.split(',')[1] ?? '').trim().toLowerCase();
    const allLocations = (Array.isArray(perDiem.oconus_mie) ? perDiem.oconus_mie : []).flatMap(
      (window) => Object.keys(asObject(asObject(window).locations)),
    );
    const countryHasOtherRow = allLocations.some(
      (name) =>
        name.toLowerCase().startsWith('other, ') &&
        (name.split(',')[1] ?? '').trim().toLowerCase() === countryOfOther,
    );
    if (
      groupName === 'oconus_mie' &&
      countryOther === null &&
      world !== null &&
      !countryHasOtherRow &&
      !CONUS_SUFFIXES.has(suffix)
    ) {
      return { rate: world, tier: 'world' };
    }
  }
  return null;
}

/**
 * The web-value arm of per-diem resolution, one resolver per build. The run's own records come
 * first in the search order, so an out entry armed by an answer takes effect, silence (no out
 * entry) reuses the confirmed citation, and an identical re-emission is a no-op. A key the rules
 * file already carries is ignored here - rules data wins, and check_outputs rejects such an entry
 * instead.
 *
 * One location's rate object is assembled from its two recorded entries; a partial pair is never
 * completed by guessing the first/last-day fraction. A key addresses the rules data's own
 * address, with the location named by its full string or by its first comma part ("Taipei" for
 * "Taipei, Taiwan", the key SKILL.md rule 8 shows), matched case-insensitively. Unlike the rules
 * arm, the short key carries no suffix; it is the skill's documented key and stays until that
 * contract changes.
 */
function webRateResolver(
  outValues: readonly Json[],
  confirmedValues: readonly Json[],
  rulesCovered: (key: string) => boolean,
  warnings: string[],
): (location: string, tripStart: string, tripEnd: string) => WebRate {
  const webRates = new Map<string, WebRate>();
  return (location, tripStart, tripEnd) => {
    const cacheKey = `${location}\u0000${tripStart}\u0000${tripEnd}`;
    const cached = webRates.get(cacheKey);
    if (cached !== undefined) return cached;
    const base = foldValueKey(location.trim());
    const short = foldValueKey((location.split(',')[0] ?? '').trim());
    const candidates = short === '' || short === base ? [base] : [base, short];
    let resolved: WebRate = null;
    for (const groupName of ['conus_mie', 'oconus_mie']) {
      for (const city of candidates) {
        // One field's usable entries from one source file, in search order.
        // A value that is not a decimal parseDec accepts is never computed
        // from; check_outputs reports the entry as schema and the rate stays
        // unresolved.
        const matchIn = (list: readonly Json[], field: string): Cited | null => {
          const address = `per_diem.${groupName}.locations.${city}.${field}`;
          for (const raw of list) {
            const key = strOrNull(raw.key);
            if (key === null || foldValueKey(key) !== address) continue;
            if (rulesCovered(key)) continue;
            const period = parsePeriod(raw.effective_period);
            // The recorded period must cover the trip's whole span; a rate
            // that lets any day of the trip expire is unresolved for it,
            // never partially applied.
            if (
              period === null ||
              !periodCovers(period, tripStart) ||
              !periodCovers(period, tripEnd)
            )
              continue;
            const value = strOrNull(raw.value);
            const url = strOrNull(raw.url);
            if (value === null || url === null || !/^[+-]?\d+(\.\d+)?$/.test(value)) continue;
            try {
              parseDec(value);
            } catch {
              continue;
            }
            return { key, value, url };
          }
          return null;
        };
        const outMie = matchIn(outValues, 'mie');
        const confirmedMie = outMie === null ? matchIn(confirmedValues, 'mie') : null;
        const mie = outMie ?? confirmedMie;
        if (mie === null) continue;
        const outFirstLast = matchIn(outValues, 'first_last_day');
        const confirmedFirstLast =
          outFirstLast === null ? matchIn(confirmedValues, 'first_last_day') : null;
        const firstLast = outFirstLast ?? confirmedFirstLast;
        if (firstLast === null) {
          resolved = { kind: 'partial' };
          break;
        }
        // The pair prefers one source file - out with out, confirmed with
        // confirmed - so the citation names one page. A pair no file carries
        // whole still computes, with a warning naming both keys and urls.
        let miePick = mie;
        let firstLastPick = firstLast;
        if (
          confirmedMie !== null &&
          confirmedFirstLast !== null &&
          (outMie === null || outFirstLast === null)
        ) {
          miePick = confirmedMie;
          firstLastPick = confirmedFirstLast;
        }
        resolved = {
          kind: 'rate',
          rate: { mie: miePick.value, first_last_day: firstLastPick.value },
          source: { key: miePick.key, url: miePick.url },
        };
        if (miePick.url !== firstLastPick.url) {
          warnings.push(
            `${location}: the mie and first_last_day web values come from different sources (${miePick.key} ${miePick.url}; ${firstLastPick.key} ${firstLastPick.url})`,
          );
        }
        break;
      }
      if (resolved !== null) break;
    }
    webRates.set(cacheKey, resolved);
    return resolved;
  };
}

export interface TripInputs {
  readonly trips: ReadonlyMap<string, Json>;
  readonly perDiem: Json;
  /** out/web_values.json's entries, then confirmed/web_values.json's, in search order. */
  readonly outValues: readonly Json[];
  readonly confirmedValues: readonly Json[];
  /** Whether the staged rules data already carries a web value's key. */
  readonly rulesCovered: (key: string) => boolean;
  /** The ledger's meal ids by trip key (`_no_trip` for a meal on no trip) and their USD cents. */
  readonly mealsByTrip: ReadonlyMap<string, readonly string[]>;
  readonly usdByMeal: ReadonlyMap<string, bigint>;
}

const TRIP_NOTE =
  'Both methods shown for the accountant. Lodging for self-employed travel is actual cost only.';

/** One row per trip, then the warning for meals on no trip. */
export function tripComparisons(inputs: TripInputs): { rows: Json[]; warnings: string[] } {
  const { trips, perDiem, mealsByTrip, usdByMeal } = inputs;
  const warnings: string[] = [];
  const webRate = webRateResolver(
    inputs.outValues,
    inputs.confirmedValues,
    inputs.rulesCovered,
    warnings,
  );
  const limit = parseDec(text(perDiem.meal_limit_pct ?? '50'));
  const rows: Json[] = [];
  for (const [tripKey, trip] of trips) {
    // One entry per calendar day the trip covers: the segments' hand-off day — one ends it, the
    // next starts it (issue #2004) — prices once, at the stop the leg landed in, the covering
    // segment whose visit is the latest.
    const owned = new Map<
      number,
      { ordinal: number; location: string; start: number; end: number }
    >();
    for (const rawSegment of asArray(trip.segments)) {
      const segment = asObject(rawSegment);
      const start = dayOrdinal(text(segment.start));
      const end = dayOrdinal(text(segment.end));
      for (let ordinal = start; ordinal <= end; ordinal++) {
        const held = owned.get(ordinal);
        if (held === undefined || start > held.start || (start === held.start && end > held.end)) {
          owned.set(ordinal, { ordinal, location: text(segment.location), start, end });
        }
      }
    }
    const days: { ordinal: number; location: string }[] = [...owned.values()].map(
      ({ ordinal, location }) => ({ ordinal, location }),
    );
    days.sort((a, b) => a.ordinal - b.ordinal);
    const mealIds = mealsByTrip.get(tripKey) ?? [];
    let actual = 0n;
    for (const id of mealIds) actual = addCents(actual, usdByMeal.get(id) ?? 0n);
    const actualAtLimit = percentOfCents(actual, limit);
    const limitPct = text(perDiem.meal_limit_pct ?? '50');
    const actualStep = `meals at ${limitPct}% = ${fmtCents(actual)} x ${limitPct}% = ${fmtCents(actualAtLimit)}`;
    const onlyDay = days[0];
    if (onlyDay !== undefined && days.every((day) => day.ordinal === onlyDay.ordinal)) {
      // One calendar day, so no night away and no M&IE side to price (the rules file's
      // same_day_note, Publication 463 chapter 1's sleep-or-rest rule). The actual meals stay as
      // recorded; no method is named.
      rows.push({
        trip: tripKey,
        entity: strOrNull(trip.entity),
        days: days.length,
        meal_limit_pct: limitPct,
        actual_meals: fmtCents(actual),
        actual_meals_cents: Number(actual),
        actual_meals_at_limit: fmtCents(actualAtLimit),
        actual_meals_at_limit_cents: Number(actualAtLimit),
        per_diem_applies: false,
        mie_per_diem: null,
        mie_per_diem_cents: null,
        mie_per_diem_at_limit: null,
        mie_per_diem_at_limit_cents: null,
        per_diem_complete: true,
        missing_rates: [],
        meal_items: mealIds,
        per_diem_steps: [
          `${ordinalToDay(onlyDay.ordinal)}: one calendar day, no M&IE per diem. ${text(perDiem.same_day_note)}`,
          actualStep,
        ],
        // One reading, so not TRIP_NOTE's "Both methods": the rules file's own reason.
        note: text(perDiem.same_day_note),
      });
      continue;
    }
    let perDiemTotal = 0n;
    const missing = new Set<string>();
    const steps: string[] = [];
    // A web value's effective period must cover the trip's whole span, so the
    // earliest segment start through the latest segment end is what resolution
    // checks against; a rate that expires mid-trip is unresolved for the trip.
    const firstDay = days[0];
    const lastDay = days[days.length - 1];
    const tripStart = firstDay === undefined ? '' : ordinalToDay(firstDay.ordinal);
    const tripEnd = lastDay === undefined ? '' : ordinalToDay(lastDay.ordinal);
    let tripSource: { key: string; url: string } | null = null;
    const partialWarned = new Set<string>();
    for (const [index, { ordinal, location }] of days.entries()) {
      const day = ordinalToDay(ordinal);
      const resolved = findRate(perDiem, location, day);
      // A fallback tier is visible where it priced; a post, standard or recorded-web rate names
      // no tier.
      const tier =
        resolved === null
          ? ''
          : resolved.tier === 'country_other'
            ? ' (country Other rate)'
            : resolved.tier === 'world'
              ? ' (world catch-all rate)'
              : '';
      let rate: Rate | null = resolved === null ? null : resolved.rate;
      if (rate === null) {
        const web = tripStart === '' ? null : webRate(location, tripStart, tripEnd);
        if (web === null) {
          missing.add(location);
          steps.push(`${day} ${location}: no rate in rules data`);
          continue;
        }
        if (web.kind === 'partial') {
          missing.add(location);
          steps.push(`${day} ${location}: no rate in rules data`);
          if (!partialWarned.has(location)) {
            partialWarned.add(location);
            warnings.push(
              `${location}: a recorded web value carries one field of the rate but not the other; no rate applied`,
            );
          }
          continue;
        }
        rate = web.rate;
        if (tripSource === null) tripSource = web.source;
      }
      const firstOrLast = index === 0 || index === days.length - 1;
      const value = parseDec(text(firstOrLast ? rate.first_last_day : rate.mie));
      perDiemTotal = addCents(perDiemTotal, toCents(value));
      steps.push(
        `${day} ${location}: ${fmtCents(toCents(value))}${tier}${firstOrLast ? ' (first or last day)' : ''}`,
      );
    }
    const perDiemAtLimit = percentOfCents(perDiemTotal, limit);
    // Both methods, each at the limit, in the steps as well: no winner is chosen and no
    // difference is computed - the comparison is the accountant's.
    steps.push(actualStep);
    steps.push(
      `per diem at ${limitPct}% = ${fmtCents(perDiemTotal)} x ${limitPct}% = ${fmtCents(perDiemAtLimit)}`,
    );
    const report: Json = {
      trip: tripKey,
      entity: strOrNull(trip.entity),
      days: days.length,
      meal_limit_pct: limitPct,
      actual_meals: fmtCents(actual),
      actual_meals_cents: Number(actual),
      actual_meals_at_limit: fmtCents(actualAtLimit),
      actual_meals_at_limit_cents: Number(actualAtLimit),
      per_diem_applies: true,
      mie_per_diem: fmtCents(perDiemTotal),
      mie_per_diem_cents: Number(perDiemTotal),
      mie_per_diem_at_limit: fmtCents(perDiemAtLimit),
      mie_per_diem_at_limit_cents: Number(perDiemAtLimit),
      per_diem_complete: missing.size === 0,
      missing_rates: [...missing].sort(),
      meal_items: mealIds,
      per_diem_steps: steps,
    };
    if (tripSource !== null) report.per_diem_source = tripSource;
    report.note = TRIP_NOTE;
    rows.push(report);
  }
  const noTrip = mealsByTrip.get('_no_trip');
  if (noTrip !== undefined) warnings.push(`meals outside any trip: ${idList(noTrip)}`);
  return { rows, warnings };
}
