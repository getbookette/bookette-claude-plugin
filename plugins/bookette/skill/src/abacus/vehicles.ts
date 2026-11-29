/**
 * The vehicle comparison (issue #110, decision record 0105): per vehicle, both methods' figures
 * with no winner. The standard side is priced per use (decision record 0189): each place that
 * uses the car prices its own miles over the mileage file's bands that overlap the tax year (one
 * rounding at the cent over the use's whole sum), and the car's figure is the sum of its uses'
 * rounded figures. The actual side sums the vehicle-attributed ledger lines. The exclusions name
 * why the standard rate is unavailable - shown, never applied to either figure.
 *
 * Where a use's miles are not stated (no band breakdown and no business miles), its standard
 * side prices the miles the person logged on the trips that cite the vehicle (task 37.8, 0105's
 * #1375 amendment): each trip at the band covering its first day, one rounding over the sum. A
 * trip whose miles are not stated adds nothing and is named so in the steps; no mile is ever
 * estimated. Where the year is stated it prices as before, with the trips' sum beside it and a
 * warning when that sum exceeds the year's.
 *
 * A trip counts for its own place: it prices, or sits beside, the use of the place the trip names.
 * A car one place uses that states no miles prices every trip citing it under that one use, and
 * nothing is derived. Otherwise, only while no use of the car states miles, a place whose trips
 * log miles on it and that has no use of it is a use derived here, with no key. Once a use states
 * miles they are the car's stated miles, so a trip of a place with no use is shown beside the car
 * (`trips_beside`) and priced into nothing, as is a trip whose miles are not stated. Beside
 * the figures the row carries the car's total, commuting and personal miles as stated, each
 * place's miles over the total as two integers, the places' miles by schedule and the miles no
 * count names. No share is rounded and nothing is booked from one (decision record 0189).
 */
import { addCents, divideHalfUp, fmtCents, parseDec, SCALE, type Dec } from '../money';
import { mileageBandsOf } from '../profile-facts';
import {
  milesSourceWords,
  vehicleActualCostStep,
  vehicleBandStep,
  vehicleLineStep,
  type MilesSource,
} from '../comparison-words';
import {
  asArray,
  asObject,
  decOrNull,
  fmtDec,
  idList,
  intOrNull,
  strOrNull,
  text,
  type Json,
} from './values';

export interface VehicleInputs {
  /** The profile's vehicles in their own order, a repeated key repeated. */
  readonly vehicles: readonly unknown[];
  /** The profile's trips: a trip by own car citing a vehicle's key logs its miles for it. */
  readonly trips: readonly unknown[];
  /** The workspace's together-used fleet count, or null when not recorded. */
  readonly vehiclesUsedTogether: number | null;
  /** Each profile vehicle's attributed ledger lines, in ledger order. */
  readonly vehicleLines: ReadonlyMap<string, readonly { id: string; cents: bigint }[]>;
  readonly mileageRules: Json;
  readonly taxYear: number;
  /** Each profile entity's schedule by its key: the uses' miles are summed by it. */
  readonly entitySchedules: ReadonlyMap<string, string>;
}

/** A trip by own car that cites a vehicle: its key, place, first and last day, and logged miles. */
interface CitingTrip {
  readonly key: string;
  readonly entity: string | null;
  readonly first: string;
  readonly last: string;
  readonly miles: number | null;
}

/** The trips by own car that cite `vehicleKey`, by first day then key. */
function tripsCiting(trips: readonly unknown[], vehicleKey: string): CitingTrip[] {
  const citing: CitingTrip[] = [];
  for (const raw of trips) {
    const trip = asObject(raw);
    if (trip.travel !== 'own_car' || trip.vehicle !== vehicleKey) continue;
    const days = asArray(trip.segments).flatMap((segment) => [
      text(asObject(segment).start),
      text(asObject(segment).end),
    ]);
    if (days.length === 0) continue;
    days.sort();
    const miles = intOrNull(trip.miles);
    citing.push({
      key: text(trip.key),
      entity: strOrNull(trip.entity),
      first: days[0] ?? '',
      last: days[days.length - 1] ?? '',
      miles: miles !== null && miles > 0 ? miles : null,
    });
  }
  return citing.sort((a, b) =>
    a.first < b.first ? -1 : a.first > b.first ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
  );
}

/** One band the stated year priced: its period, miles, rate and exact miles x cents product. */
interface PricedBand {
  readonly from: string;
  readonly to: string;
  readonly miles: Dec;
  readonly rate: string;
  readonly product: bigint;
}

/** The priced bands' steps in date order, each band's cents the running sum rounded once at the
 *  cent less the rounded sum before it, so the steps add exactly to the year's one rounding
 *  (0105 item 1). Date order makes the text and the cent the rounding moves deterministic. */
function bandSteps(bands: readonly PricedBand[]): string[] {
  let running = 0n;
  let roundedBefore = 0n;
  const inDateOrder = [...bands].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  return inDateOrder.map((band) => {
    running += band.product;
    const rounded = divideHalfUp(running, SCALE * SCALE);
    const cents = rounded - roundedBefore;
    roundedBefore = rounded;
    return vehicleBandStep(band.from, band.to, fmtDec(band.miles), band.rate, cents);
  });
}

/** A trip's days as a step names them. */
function tripDays(trip: CitingTrip): string {
  return trip.first === trip.last ? trip.first : `${trip.first} to ${trip.last}`;
}

/** A trip's logged miles as a step names them beside a figure they are not priced into. */
function loggedTripStep(trip: CitingTrip): string {
  return `${trip.key} ${tripDays(trip)}: ${trip.miles === null ? 'miles not stated' : `${String(trip.miles)} miles`}`;
}

/** A built vehicle row's miles source in code's words, as books.md, the workbook and the
 *  personal tool print it: `milesSourceWords` over the row's own keys. */
export function vehicleMilesWords(row: Json): string {
  return milesSourceWords({
    source: row.miles_source === 'stated' || row.miles_source === 'trips' ? row.miles_source : null,
    tripMiles: intOrNull(row.trip_miles) ?? 0,
    tripCount: intOrNull(row.trip_count) ?? 0,
    unstatedCount: intOrNull(row.trip_miles_unstated) ?? 0,
  });
}

/** What books.md and the workbook say under the trips of places that have no use of a car. */
export const VEHICLE_TRIPS_BESIDE_NOTE =
  "These trips name a place that has no use of this vehicle. Their logged miles are shown for the accountant and are in neither figure and in no place's miles.";

/** What the build's warning and the workbook say of a car whose one use, stating no miles, took
 *  `count` trips that log miles and name another place. */
export function otherPlaceTripsWords(count: number): string {
  return `${String(count)} trip${count === 1 ? '' : 's'} naming another place ${count === 1 ? 'is' : 'are'} counted under the one place that uses this vehicle`;
}

/** The trips no use of the car takes, by the place each names: counts only, priced into nothing. */
function tripsBeside(unplaced: readonly CitingTrip[]): Json[] {
  const byPlace = new Map<string, { miles: number; logged: number; unstated: number }>();
  for (const trip of unplaced) {
    if (trip.entity === null) continue;
    const place = byPlace.get(trip.entity) ?? { miles: 0, logged: 0, unstated: 0 };
    place.miles += trip.miles ?? 0;
    if (trip.miles === null) place.unstated += 1;
    else place.logged += 1;
    byPlace.set(trip.entity, place);
  }
  return [...byPlace].map(([entity, place]) => ({
    entity,
    trip_miles: place.miles,
    trip_count: place.logged,
    trip_miles_unstated: place.unstated,
  }));
}

/** What books.md and the workbook say under a car whose miles are shown by place. */
export const VEHICLE_SPLIT_NOTE =
  "Each place's miles are shown beside the vehicle's total for the accountant. The split by miles is a convention, and no share is booked on a schedule line.";

/** A built use row's miles over the car's total as Abacus wrote the two integers, or a dash. */
export function vehicleShareWords(use: Json): string {
  if (use.share === null || use.share === undefined) return '-';
  const share = asObject(use.share);
  return `${text(share.miles)} of ${text(share.total_miles)}`;
}

/** The places that use a built vehicle row's car, by profile key, in the uses' order. */
export function vehicleUseEntities(row: Json): string[] {
  return asArray(row.uses)
    .map((use) => strOrNull(asObject(use).entity))
    .filter((entity) => entity !== null);
}

/** Whether a profile use states the year's miles: a band breakdown, or business miles above zero. */
function useStatesMiles(use: Json): boolean {
  return asArray(use.miles).length > 0 || (decOrNull(use.business_miles)?.v ?? 0n) > 0n;
}

/**
 * The places that use a profile vehicle, by profile key: the place of each of its uses, in the
 * uses' order, then, only for a car no place or several places use while none states miles, each
 * place whose own-car trips log miles on the car and that has no use of it, in the trips' order.
 * A car one place uses takes every trip under that use or beside it, and a trip whose miles are
 * not stated gives its place no use. A car with two places is one whose miles are shown by place
 * (decision record 0189).
 */
export function vehiclePlaces(vehicle: Json, trips: readonly unknown[]): string[] {
  return placesOf(vehicle, tripsCiting(trips, text(vehicle.key)));
}

function placesOf(vehicle: Json, citing: readonly CitingTrip[]): string[] {
  const places = new Set<string>();
  for (const use of asArray(vehicle.uses)) {
    const entity = strOrNull(asObject(use).entity);
    if (entity !== null) places.add(entity);
  }
  if (places.size === 1 || asArray(vehicle.uses).map(asObject).some(useStatesMiles)) {
    return [...places];
  }
  for (const trip of citing) {
    if (trip.entity !== null && trip.miles !== null) places.add(trip.entity);
  }
  return [...places];
}

/**
 * Several uses of one car by one place as that place's one use: the uses' totals summed (a use's
 * total is its bands' sum, else its `business_miles`; an empty band list is no breakdown, as it
 * is when the use is priced), under the first use's key. The band breakdown is kept only when
 * every use that states miles carries one: each band of any of them, a use without that band, or
 * with no miles at all, counting zero, so the bands sum to the total; otherwise the total stands
 * alone. Staging names a folded place's use under its target, and the import that consumes the
 * fold stores this same merge (decision record 0189), so the books before and after it agree.
 */
export function mergeProfileUses(uses: readonly Json[]): Json {
  const [first] = uses;
  if (first === undefined || uses.length === 1) return first ?? {};
  const bandLists = uses.map((use) =>
    Array.isArray(use.miles) && use.miles.length > 0 ? (use.miles as Json[]) : null,
  );
  const bands = new Map<string, { from: string; to: string; miles: bigint }>();
  let total = 0n;
  let unbandedMiles = 0n;
  for (const [index, use] of uses.entries()) {
    const list = bandLists[index] ?? null;
    if (list === null) {
      unbandedMiles += decOrNull(use.business_miles)?.v ?? 0n;
      continue;
    }
    for (const band of list.map(asObject)) {
      const from = text(band.from);
      const to = text(band.to);
      const miles = decOrNull(band.miles)?.v ?? 0n;
      const merged = bands.get(`${from} ${to}`) ?? { from, to, miles: 0n };
      merged.miles += miles;
      bands.set(`${from} ${to}`, merged);
      total += miles;
    }
  }
  const merged: Json = { ...first, business_miles: fmtDec({ v: total + unbandedMiles }) };
  delete merged.miles;
  if (bands.size > 0 && unbandedMiles === 0n) {
    merged.miles = [...bands.values()].map((band) => ({
      from: band.from,
      to: band.to,
      miles: fmtDec({ v: band.miles }),
    }));
  }
  return merged;
}

/** A car's uses with one entry per place, in the order the places first appear. */
function usesByPlace(uses: readonly Json[]): Json[] {
  const byPlace = new Map<string | null, Json[]>();
  for (const use of uses) {
    const entity = strOrNull(use.entity);
    byPlace.set(entity, [...(byPlace.get(entity) ?? []), use]);
  }
  return [...byPlace.values()].map(mergeProfileUses);
}

/** The warning for ledger lines that cite a vehicle the profile does not carry, or null. */
export function strayVehicleWarning(ids: readonly string[]): string | null {
  return ids.length > 0 ? `vehicle citations outside any profile vehicle: ${idList(ids)}` : null;
}

/** The profile's together-used fleet count: an absent-or-null fact the report shows. */
export function vehiclesUsedTogetherOf(profile: Json): number | null {
  return profile.vehicles_used_together === null || profile.vehicles_used_together === undefined
    ? null
    : Number(profile.vehicles_used_together);
}

interface MileageContext {
  readonly mileageBands: readonly { from: string; to: string; cents: string }[];
  readonly yearBands: readonly { from: string; to: string; cents: string }[];
  readonly taxYear: number;
}

interface UseComparison {
  readonly row: Json;
  readonly standardCents: bigint | null;
  readonly complete: boolean;
  readonly milesSource: MilesSource | null;
  /** The miles the use counts for its place: the year's as stated, else its trips' logged sum. */
  readonly miles: Dec | null;
  readonly errors: string[];
  readonly warnings: string[];
}

/** One use's standard side: its own miles priced, or its citing trips' logged miles. */
function useComparison(
  vehicleKey: string,
  use: Json,
  citing: readonly CitingTrip[],
  { mileageBands, yearBands, taxYear }: MileageContext,
): UseComparison {
  const errors: string[] = [];
  const warnings: string[] = [];
  const yearStart = `${String(taxYear)}-01-01`;
  const yearEnd = `${String(taxYear)}-12-31`;
  const bandRows = asArray(use.miles) as Json[];
  const businessMiles = decOrNull(use.business_miles);
  const logged = citing.filter((trip) => trip.miles !== null);
  const tripMiles = logged.reduce((sum, trip) => sum + (trip.miles ?? 0), 0);
  const milesSteps: string[] = [];
  let useMiles: Dec | null = null;
  let milesSource: MilesSource | null = useStatesMiles(use) ? 'stated' : null;
  let standardCents: bigint | null = null;
  let complete = false;
  if (milesSource === null && logged.length > 0) {
    // The year states no miles: the standard side prices the trips' logged miles, each trip at
    // the band covering its first day, with one rounding over the whole sum.
    milesSource = 'trips';
    useMiles = { v: BigInt(tripMiles) * SCALE };
    let pricedProduct = 0n;
    let priced = yearBands.length > 0;
    for (const trip of citing) {
      if (trip.miles === null) {
        milesSteps.push(`${trip.key} ${tripDays(trip)}: miles not stated`);
        continue;
      }
      const band = yearBands.find(
        (candidate) => candidate.from <= trip.first && trip.first <= candidate.to,
      );
      if (band === undefined) {
        priced = false;
        milesSteps.push(`${trip.key} ${tripDays(trip)}: ${String(trip.miles)} miles`);
        continue;
      }
      pricedProduct += BigInt(trip.miles) * SCALE * parseDec(band.cents).v;
      milesSteps.push(
        `${trip.key} ${tripDays(trip)}: ${String(trip.miles)} miles x ${band.cents} cents`,
      );
    }
    if (yearBands.length === 0) {
      warnings.push(
        `${vehicleKey}: the mileage file carries no band for tax year ${String(taxYear)}; the standard figure is not computed`,
      );
    } else if (!priced) {
      warnings.push(
        `${vehicleKey}: a trip's first day falls in no mileage band of tax year ${String(taxYear)}; the standard figure is not computed`,
      );
    } else {
      // Miles times cents-per-mile is cents; both factors carry SCALE, so one rounding
      // divides the trips' whole sum by the money scale squared.
      standardCents = divideHalfUp(pricedProduct, SCALE * SCALE);
      complete = true;
    }
    milesSteps.push(
      `standard mileage = ${String(tripMiles)} miles from the trips = ${standardCents === null ? 'not computed' : fmtCents(standardCents)}`,
    );
  } else {
    const milesTotal = { v: 0n };
    let pricedProduct = 0n;
    const priced: PricedBand[] = [];
    const seenBands = new Set<string>();
    let coveredBands = 0;
    let unknownBand = false;
    for (const rawBand of bandRows) {
      const band = asObject(rawBand);
      const from = text(band.from);
      const to = text(band.to);
      const fileBand = mileageBands.find(
        (candidate) => candidate.from === from && candidate.to === to,
      );
      if (fileBand === undefined) {
        errors.push(
          `${vehicleKey}: miles band ${from} to ${to} matches no band in the mileage file`,
        );
        unknownBand = true;
        continue;
      }
      if (!(from <= yearEnd && to >= yearStart)) continue;
      // A repeated band would count its miles twice and could complete the year short a band.
      if (seenBands.has(`${from} ${to}`)) {
        errors.push(`${vehicleKey}: miles band ${from} to ${to} is repeated`);
        unknownBand = true;
        continue;
      }
      seenBands.add(`${from} ${to}`);
      const miles = decOrNull(band.miles);
      if (miles === null) {
        errors.push(`${vehicleKey}: miles band ${from} to ${to} carries no parsable miles value`);
        continue;
      }
      if (miles.v < 0n) {
        errors.push(`${vehicleKey}: miles band ${from} to ${to} carries negative miles`);
        unknownBand = true;
        continue;
      }
      milesTotal.v += miles.v;
      const product = miles.v * parseDec(fileBand.cents).v;
      pricedProduct += product;
      priced.push({ from, to, miles, rate: fileBand.cents, product });
      coveredBands += 1;
    }
    if (unknownBand) {
      // The error above names the band; the standard side stays unpriced.
    } else if (yearBands.length === 0) {
      warnings.push(
        `${vehicleKey}: the mileage file carries no band for tax year ${String(taxYear)}; the standard figure is not computed`,
      );
    } else if (bandRows.length === 0 && yearBands.length === 1) {
      // No band breakdown staged: a single-band year prices the year's business_miles total.
      // With several overlapping bands no single rate answers, so the year falls through to
      // the partial-cover warning below.
      const only = yearBands[0];
      if (only !== undefined && businessMiles !== null && businessMiles.v >= 0n) {
        const product = businessMiles.v * parseDec(only.cents).v;
        standardCents = divideHalfUp(product, SCALE * SCALE);
        complete = true;
        milesSteps.push(
          ...bandSteps([
            { from: only.from, to: only.to, miles: businessMiles, rate: only.cents, product },
          ]),
        );
      } else {
        warnings.push(
          `${vehicleKey}: no miles breakdown and no business_miles; the standard figure is not computed`,
        );
      }
    } else if (coveredBands === yearBands.length) {
      // Miles times cents-per-mile is cents; both factors carry SCALE, so one rounding divides
      // the whole year's sum by the money scale squared.
      standardCents = divideHalfUp(pricedProduct, SCALE * SCALE);
      complete = true;
      milesSteps.push(...bandSteps(priced));
      if (businessMiles !== null && businessMiles.v !== milesTotal.v) {
        errors.push(
          `${vehicleKey}: business_miles ${text(use.business_miles)} disagrees with the band total ${fmtDec(milesTotal)}`,
        );
      }
    } else {
      // Partial band cover prices nothing: the standard side is simply incomplete.
      warnings.push(
        `${vehicleKey}: the miles list does not cover every band of tax year ${String(taxYear)}; the standard figure is not computed`,
      );
    }
    if (citing.length > 0) {
      // The trips' logged miles beside the stated year, priced into neither figure.
      milesSteps.push(...citing.map(loggedTripStep));
      milesSteps.push(
        `trips' logged miles = ${String(tripMiles)}${milesSource === 'stated' ? ", beside the year's" : ''}`,
      );
    }
    const statedMiles = bandRows.length > 0 ? milesTotal : businessMiles;
    if (milesSource === 'stated') useMiles = statedMiles;
    if (
      milesSource === 'stated' &&
      statedMiles !== null &&
      BigInt(tripMiles) * SCALE > statedMiles.v
    ) {
      warnings.push(
        `${vehicleKey}: the trips' logged miles (${String(tripMiles)}) exceed the year's stated business miles (${fmtDec(statedMiles)})`,
      );
    }
  }
  return {
    row: {
      use: strOrNull(use.key),
      entity: strOrNull(use.entity),
      business_miles: strOrNull(use.business_miles),
      miles: useMiles === null ? null : fmtDec(useMiles),
      miles_source: milesSource,
      trip_miles: tripMiles,
      trip_count: logged.length,
      trip_miles_unstated: citing.length - logged.length,
      standard_mileage: standardCents === null ? null : fmtCents(standardCents),
      standard_mileage_cents: standardCents === null ? null : Number(standardCents),
      standard_complete: complete,
      steps: milesSteps,
    },
    standardCents,
    complete,
    milesSource,
    miles: useMiles,
    errors,
    warnings,
  };
}

/** A car's use entries as Abacus prices them, one per place (its uses merged, then each place
 *  whose trips log miles on a car no use states miles for), each with its comparison. */
function useComparisonsOf(
  vehicle: Json,
  trips: readonly unknown[],
  mileage: MileageContext,
): {
  citing: CitingTrip[];
  logged: CitingTrip[];
  stored: Json[];
  useEntries: Json[];
  takesEveryTrip: boolean;
  soleUse: Json | undefined;
  uses: UseComparison[];
} {
  const vehicleKey = text(vehicle.key);
  const citing = tripsCiting(trips, vehicleKey);
  const logged = citing.filter((trip) => trip.miles !== null);
  const stored = usesByPlace(asArray(vehicle.uses).map(asObject));
  const usedBy = new Set(stored.map((use) => strOrNull(use.entity)));
  const derived = placesOf(vehicle, citing)
    .filter((entity) => !usedBy.has(entity))
    .map((entity): Json => ({ entity }));
  const useEntries = [...stored, ...derived];
  // A car one place uses that states no miles takes every citing trip under that use.
  const [soleUse] = stored;
  const takesEveryTrip =
    stored.length === 1 &&
    derived.length === 0 &&
    soleUse !== undefined &&
    !useStatesMiles(soleUse);
  const uses = useEntries.map((use) =>
    useComparison(
      vehicleKey,
      use,
      takesEveryTrip ? citing : citing.filter((trip) => trip.entity === strOrNull(use.entity)),
      mileage,
    ),
  );
  return { citing, logged, stored, useEntries, takesEveryTrip, soleUse, uses };
}

/**
 * The business miles Abacus's total check sums for a profile vehicle: each place's use as stated,
 * else its trips' logged miles. The one rule, so a caller weighing a total against the places
 * agrees with the check that refuses it. Miles at the money scale.
 */
export function placesBusinessMiles(
  vehicle: Json,
  trips: readonly unknown[],
  yearBands: readonly { from: string; to: string }[],
  taxYear: number,
): bigint {
  const bands = yearBands.map((band) => ({ ...band, cents: '0' }));
  return useComparisonsOf(vehicle, trips, {
    mileageBands: bands,
    yearBands: bands,
    taxYear,
  }).uses.reduce((sum, use) => sum + (use.miles?.v ?? 0n), 0n);
}

/** The uses' business miles as the car's: none stated is null, one is its own text, more their sum. */
function businessMilesOf(uses: readonly Json[]): string | null {
  const stated = uses.map((use) => strOrNull(use.business_miles)).filter((miles) => miles !== null);
  const [only] = stated;
  if (only === undefined) return null;
  if (stated.length === 1) return only;
  return fmtDec({ v: stated.reduce((sum, miles) => sum + (decOrNull(miles)?.v ?? 0n), 0n) });
}

/** A use's share of the car: its miles over the car's total, the two integers and no ratio. */
interface UseShare {
  readonly miles: string;
  readonly total_miles: string;
}

/** A count the profile states as a non-negative number, or null with its error named. */
function statedCount(
  vehicleKey: string,
  vehicle: Json,
  field: 'total_miles' | 'commuting_miles' | 'personal_miles',
  errors: string[],
): Dec | null {
  if (vehicle[field] === undefined || vehicle[field] === null) return null;
  const count = decOrNull(vehicle[field]);
  if (count === null || count.v < 0n) {
    errors.push(`${vehicleKey}: ${field} is not a non-negative number`);
    return null;
  }
  return count;
}

/**
 * The car's own counts beside its uses' miles: the total, commuting and personal miles as the
 * profile states them, the places' miles by schedule, each place's share and the miles no count
 * names (total less business, commuting and personal). Business miles above the total, or the
 * three together above it, are an error and nothing is shared; with no total there is no share
 * and no remainder. No "more than half" predicate is computed: which uses count is not settled.
 */
function carMiles(
  vehicleKey: string,
  vehicle: Json,
  uses: readonly UseComparison[],
  entitySchedules: ReadonlyMap<string, string>,
): {
  total: string | null;
  commuting: string | null;
  personal: string | null;
  unclassified: string | null;
  bySchedule: Record<'C' | 'E', string>;
  shares: (UseShare | null)[];
  steps: string[];
  errors: string[];
} {
  const errors: string[] = [];
  const total = statedCount(vehicleKey, vehicle, 'total_miles', errors);
  const commuting = statedCount(vehicleKey, vehicle, 'commuting_miles', errors);
  const personal = statedCount(vehicleKey, vehicle, 'personal_miles', errors);
  const bySchedule = { C: 0n, E: 0n };
  let business = 0n;
  for (const use of uses) {
    if (use.miles === null) continue;
    business += use.miles.v;
    const schedule = entitySchedules.get(text(use.row.entity));
    if (schedule === 'C' || schedule === 'E') bySchedule[schedule] += use.miles.v;
  }
  const named = business + (commuting?.v ?? 0n) + (personal?.v ?? 0n);
  let sound = total !== null;
  if (total !== null && business > total.v) {
    errors.push(`${vehicleKey}: the places' business miles exceed the vehicle's total miles`);
    sound = false;
  } else if (total !== null && named > total.v) {
    errors.push(
      `${vehicleKey}: the business, commuting and personal miles exceed the vehicle's total miles`,
    );
    sound = false;
  }
  const unclassified = total !== null && sound ? { v: total.v - named } : null;
  const steps: string[] = [];
  if (total !== null && unclassified !== null) {
    steps.push(
      `total miles ${fmtDec(total)} = business ${fmtDec({ v: business })} + commuting ${commuting === null ? 'not stated' : fmtDec(commuting)} + personal ${personal === null ? 'not stated' : fmtDec(personal)} + unclassified ${fmtDec(unclassified)}`,
    );
  }
  return {
    total: total === null ? null : fmtDec(total),
    commuting: commuting === null ? null : fmtDec(commuting),
    personal: personal === null ? null : fmtDec(personal),
    unclassified: unclassified === null ? null : fmtDec(unclassified),
    bySchedule: { C: fmtDec({ v: bySchedule.C }), E: fmtDec({ v: bySchedule.E }) },
    shares: uses.map((use) =>
      total !== null && sound && use.miles !== null
        ? { miles: fmtDec(use.miles), total_miles: fmtDec(total) }
        : null,
    ),
    steps,
    errors,
  };
}

/** One row per profile vehicle, each carrying one row per place that uses it. */
export function vehicleComparisons(inputs: VehicleInputs): {
  rows: Json[];
  errors: string[];
  warnings: string[];
} {
  const { vehiclesUsedTogether, vehicleLines, mileageRules, taxYear } = inputs;
  const errors: string[] = [];
  const warnings: string[] = [];
  const mileage: MileageContext = {
    mileageBands: (asArray(mileageRules.business_cents_per_mile) as Json[]).map((band) => ({
      from: text(band.from),
      to: text(band.to),
      cents: text(band.cents),
    })),
    yearBands: mileageBandsOf(mileageRules, taxYear),
    taxYear,
  };
  const fiveOrMoreThreshold = intOrNull(
    mileageRules.unavailable_when_vehicles_used_together_at_least,
  );
  const rows: Json[] = [];
  for (const rawVehicle of inputs.vehicles) {
    const vehicle = asObject(rawVehicle);
    const vehicleKey = text(vehicle.key);
    const { citing, logged, stored, useEntries, takesEveryTrip, soleUse, uses } = useComparisonsOf(
      vehicle,
      inputs.trips,
      mileage,
    );
    // Only a trip whose miles are priced under the use counts: one stating no miles moves none.
    const otherPlaceTrips =
      takesEveryTrip && soleUse !== undefined
        ? logged.filter((trip) => trip.entity !== null && trip.entity !== strOrNull(soleUse.entity))
            .length
        : 0;
    if (otherPlaceTrips > 0) {
      warnings.push(`${vehicleKey}: ${otherPlaceTripsWords(otherPlaceTrips)}`);
    }
    const placed = new Set(useEntries.map((use) => strOrNull(use.entity)));
    const unplaced = takesEveryTrip ? [] : citing.filter((trip) => !placed.has(trip.entity));
    if (useEntries.length === 0) {
      warnings.push(
        `${vehicleKey}: no place uses this vehicle; the standard figure is not computed`,
      );
    }
    for (const use of uses) {
      errors.push(...use.errors);
      warnings.push(...use.warnings);
    }
    // The car's standard figure is the sum of its uses' rounded figures, so the places add up to
    // the whole by construction; one unpriced use leaves the car's unpriced.
    const standardCents =
      uses.length === 0 || uses.some((use) => use.standardCents === null)
        ? null
        : uses.reduce((sum, use) => addCents(sum, use.standardCents ?? 0n), 0n);
    const attributed = vehicleLines.get(vehicleKey) ?? [];
    let actual = 0n;
    for (const line of attributed) actual = addCents(actual, line.cents);
    const counts = carMiles(vehicleKey, vehicle, uses, inputs.entitySchedules);
    errors.push(...counts.errors);
    for (const [index, use] of uses.entries()) {
      use.row.schedule = inputs.entitySchedules.get(text(use.row.entity)) ?? null;
      use.row.share = counts.shares[index] ?? null;
    }
    const steps = [
      ...uses.flatMap((use) => use.row.steps as string[]),
      ...(uses.length > 1 && standardCents !== null
        ? [
            `standard mileage = ${uses.map((use) => fmtCents(use.standardCents ?? 0n)).join(' + ')} = ${fmtCents(standardCents)}`,
          ]
        : []),
      ...unplaced.map(loggedTripStep),
      ...counts.steps,
      ...attributed.map((line) => vehicleLineStep(line.id, line.cents)),
      vehicleActualCostStep(actual),
    ];
    const unavailable: string[] = [];
    if (strOrNull(vehicle.first_year_method) === 'actual_cost')
      unavailable.push('first_year_actual');
    const taken = decOrNull(vehicle.depreciation_taken);
    if (taken !== null && taken.v > 0n) unavailable.push('depreciation_taken');
    if (
      vehiclesUsedTogether !== null &&
      fiveOrMoreThreshold !== null &&
      vehiclesUsedTogether >= fiveOrMoreThreshold
    ) {
      unavailable.push('five_or_more');
    }
    const milesSource: MilesSource | null = uses.some((use) => use.milesSource === 'stated')
      ? 'stated'
      : uses.some((use) => use.milesSource === 'trips')
        ? 'trips'
        : null;
    rows.push({
      vehicle: vehicleKey,
      description: strOrNull(vehicle.description),
      first_year_method: strOrNull(vehicle.first_year_method),
      standard_mileage: standardCents === null ? null : fmtCents(standardCents),
      standard_mileage_cents: standardCents === null ? null : Number(standardCents),
      standard_complete: uses.length > 0 && uses.every((use) => use.complete),
      actual_cost: fmtCents(actual),
      actual_cost_cents: Number(actual),
      business_miles: businessMilesOf(stored),
      total_miles: counts.total,
      commuting_miles: counts.commuting,
      personal_miles: counts.personal,
      unclassified_miles: counts.unclassified,
      miles_by_schedule: counts.bySchedule,
      miles_source: milesSource,
      trip_miles: logged.reduce((sum, trip) => sum + (trip.miles ?? 0), 0),
      trip_count: logged.length,
      trip_miles_unstated: citing.length - logged.length,
      unavailable_reasons: unavailable,
      uses: uses.map((use) => use.row),
      other_place_trips: otherPlaceTrips,
      trips_beside: tripsBeside(unplaced),
      steps,
      note: 'Both methods shown for the accountant; the exclusions are listed, never applied. Parking and tolls stay on their own lines, in neither figure.',
    });
  }
  return { rows, errors, warnings };
}
