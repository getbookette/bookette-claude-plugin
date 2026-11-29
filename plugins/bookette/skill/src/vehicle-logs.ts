// A car's miles from its mileage logs (issue #1944, decision record 0189 item 16): the model maps
// each printed label to a place, code prices every figure from the drives. Pure, and the one
// derivation `pipeline.js build` lays in and check_outputs re-checks: a log figure is code's.

import { optionEffectOf } from './code-applied';
import { PROFILE_FACT_KEY_PREFIX, parseEffect } from './effects';
import { labelMappingProblems, logUseMiles, sumDrives } from './mileage-log';
import type { Drive, RateBand, StagedLog } from './mileage-log';
import { placesBusinessMiles } from './abacus/vehicles';
import { SCALE } from './money';

type Json = Record<string, unknown>;

const isJson = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The places a label maps to that are the car's own counts rather than a use. */
const CAR_COUNT_PLACES = {
  personal: 'personal_miles',
  commuting: 'commuting_miles',
} as const;

/** One log a vehicle entry maps: the staged reading's stem and each label's place. */
export interface LogMapping {
  readonly document: string;
  readonly labels: readonly { readonly label: string; readonly place: string }[];
}

/** Why a vehicle's log mapping is not taken: typed, naming no label and no figure. */
export type LogProblem =
  | 'log_mapping_shape'
  | 'log_not_staged'
  | 'log_not_this_car'
  | 'log_repeated'
  | 'log_refused_by_code'
  | 'label_not_printed'
  | 'place_not_staged'
  | 'label_repeated';

/** The logs a vehicle entry maps, or null when its `logs` is not the shape. Absent is none. */
function logMappingsOf(vehicle: Json): LogMapping[] | null {
  const raw = vehicle['logs'];
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const mappings: LogMapping[] = [];
  for (const entry of raw as unknown[]) {
    if (!isJson(entry) || typeof entry['document'] !== 'string') return null;
    if (!Array.isArray(entry['labels'])) return null;
    const labels: { label: string; place: string }[] = [];
    for (const label of entry['labels'] as unknown[]) {
      if (!isJson(label) || typeof label['label'] !== 'string') return null;
      if (typeof label['place'] !== 'string') return null;
      labels.push({ label: label['label'], place: label['place'] });
    }
    mappings.push({ document: entry['document'], labels });
  }
  return mappings;
}

interface RateBandMiles {
  readonly from: string;
  readonly to: string;
  readonly miles: number;
}

/** The figures the person typed, which a log never replaces: the uses whose miles and the
 *  `veh_<id>:<count>` pairs an answer records (`profile_fact:` keys of answers.json). */
export interface TypedMiles {
  /** Each use's typed bands within the year. */
  readonly uses: ReadonlyMap<string, readonly RateBandMiles[]>;
  readonly counts: ReadonlySet<string>;
}

/** The typed figures `answers.json` records, by the effect `applyProfileFacts` lays: a count the
 *  person cleared (null), or bands none of which is one of the year's `bands`, is no typed figure. */
export function typedMilesOf(answers: unknown, bands: readonly RateBand[]): TypedMiles {
  const uses = new Map<string, RateBandMiles[]>();
  const counts = new Set<string>();
  for (const [key, staged] of isJson(answers) ? Object.entries(answers) : []) {
    if (!key.startsWith(PROFILE_FACT_KEY_PREFIX) || !isJson(staged)) continue;
    const { options, answer } = staged;
    const effect = parseEffect(optionEffectOf({ options, answer, cites: [] }));
    if (effect === null || effect.kind !== 'profile_fact') continue;
    const { target, fact } = effect;
    if (key !== `${PROFILE_FACT_KEY_PREFIX}${target}:${fact.field}`) continue;
    if (fact.field === 'miles') {
      const inYear = fact.bands.filter((typed) =>
        bands.some((band) => band.from === typed.from && band.to === typed.to),
      );
      if (inYear.length > 0) uses.set(target, inYear);
    }
    if (
      (fact.field === 'total_miles' ||
        fact.field === 'commuting_miles' ||
        fact.field === 'personal_miles') &&
      fact.value !== null
    ) {
      counts.add(`${target}:${fact.field}`);
    }
  }
  return { uses, counts };
}

/** `doc_<id>` stems in id order, the order staging echoes them in. */
const byStem = (a: string, b: string): number => Number(a.slice(4)) - Number(b.slice(4));

/** The page and sheet row of one drive a figure summed. */
export interface DriveRow {
  readonly page: number;
  readonly row: number;
}

/** A use's figures from its logs, in the resolved profile's shape, with the rows each log gave. */
export interface LogUseFigures {
  readonly miles: readonly { readonly from: string; readonly to: string; readonly miles: string }[];
  readonly business_miles: string;
  readonly documents: readonly string[];
  readonly rows: ReadonlyMap<string, readonly DriveRow[]>;
}

/** The car's counts from its logs, with the logs and rows they came from. */
export interface LogCountFigures {
  readonly fields: Readonly<Record<string, string | null>>;
  readonly documents: readonly string[];
  readonly rows: ReadonlyMap<string, readonly DriveRow[]>;
}

/** What a vehicle's logs give it, and what keeps them from giving it anything. */
export interface VehicleLogFill {
  /** What the person typed for this car: any of its counts, and the uses whose miles. */
  readonly typed: { readonly counts: boolean; readonly uses: ReadonlySet<string> };
  /** The counts `profile.json` stages null beside a typed one, which the build lays null. */
  readonly countsNull: readonly string[];
  readonly uses: ReadonlyMap<string, LogUseFigures>;
  readonly counts: LogCountFigures | null;
  readonly unmapped: ReadonlyMap<string, readonly string[]>;
  readonly outside: ReadonlyMap<string, number>;
  readonly overlap: readonly string[];
  /** Figures a staged log of the car gave that this run's logs no longer price: each is cleared,
   *  so a re-read log's miles are never kept beside the place it now prices. On a hold, every use
   *  a log gave. */
  readonly cleared: ReadonlySet<string>;
  /** Whether the car's counts, which its logs gave, are cleared: on a hold, while the person typed
   *  none of them. */
  readonly countsCleared: boolean;
  readonly problems: readonly { readonly document: string | null; readonly code: LogProblem }[];
}

/** The logs a staged vehicle's figures name, as staging echoed them. */
function stagedFigureLogs(staged: unknown): {
  readonly car: readonly string[];
  readonly uses: ReadonlyMap<string, readonly string[]>;
} {
  const stems = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((stem): stem is string => typeof stem === 'string') : [];
  const uses = new Map<string, string[]>();
  if (isJson(staged) && Array.isArray(staged['uses'])) {
    for (const use of staged['uses'] as unknown[]) {
      if (isJson(use) && typeof use['key'] === 'string')
        uses.set(use['key'], stems(use['documents']));
    }
  }
  return { car: isJson(staged) ? stems(staged['counts_documents']) : [], uses };
}

/**
 * Whether two logs overlap: the inclusive ranges of their drives within the year's rate periods
 * meet, a shared single day included, since a drive on a day both logs cover may be one drive
 * written twice and code cannot tell (decision record 0189 item 16). Drives outside the year are
 * priced nowhere, so they decide no overlap. The one rule the build and the import both apply.
 */
export function logsOverlap(a: StagedLog, b: StagedLog, bands: readonly RateBand[]): boolean {
  const inYear = (iso: string): boolean => bands.some((band) => iso >= band.from && iso <= band.to);
  const range = (log: StagedLog): [string, string] | null => {
    const days = log.drives
      .map((drive) => drive.iso)
      .filter(inYear)
      .sort();
    const [first] = days;
    const last = days.at(-1);
    return first === undefined || last === undefined ? null : [first, last];
  };
  const x = range(a);
  const y = range(b);
  return x !== null && y !== null && x[0] <= y[1] && y[0] <= x[1];
}

/**
 * The figures a vehicle's logs (`carLogs`, the staged logs code ties to it) give it. A car two of
 * whose logs overlap is held, priced from none of them, since a figure from part of a car's logs
 * would be read as the whole. Each rate period's sum across the logs is rounded once, and the
 * total is the sum of every label group's rounded miles, so no rounding makes the places exceed it.
 */
export function vehicleLogFill(
  vehicle: Json,
  stagedLogs: ReadonlyMap<string, StagedLog>,
  carLogs: ReadonlySet<string>,
  batch: ReadonlySet<string>,
  bands: readonly RateBand[],
  typed: TypedMiles,
  context: { readonly trips: readonly unknown[]; readonly taxYear: number },
  staged?: unknown,
): VehicleLogFill {
  const stagedLogsOfFigures = stagedFigureLogs(staged);
  const uses = new Map<string, LogUseFigures>();
  const unmapped = new Map<string, string[]>();
  const outside = new Map<string, number>();
  const problems: { document: string | null; code: LogProblem }[] = [];
  const vehicleKey = typeof vehicle['key'] === 'string' ? vehicle['key'] : '';
  const anyCountTyped = [...typed.counts].some((pair) => pair.startsWith(`${vehicleKey}:`));
  const countsNull =
    anyCountTyped && isJson(staged)
      ? ['total_miles', 'commuting_miles', 'personal_miles'].filter(
          (field) => staged[field] === null,
        )
      : [];
  const none = (): VehicleLogFill => ({
    typed: { counts: anyCountTyped, uses: new Set(typed.uses.keys()) },
    countsNull,
    uses,
    counts: null,
    unmapped,
    outside,
    overlap: [],
    cleared: new Set(),
    countsCleared: false,
    problems,
  });
  const mappings = logMappingsOf(vehicle);
  if (mappings === null) {
    problems.push({ document: null, code: 'log_mapping_shape' });
    return none();
  }
  const useByPlace = new Map<string, string>();
  for (const use of Array.isArray(vehicle['uses']) ? (vehicle['uses'] as unknown[]) : []) {
    if (isJson(use) && typeof use['key'] === 'string' && typeof use['entity'] === 'string') {
      useByPlace.set(use['entity'], use['key']);
    }
  }
  const own = new Map(
    [...carLogs].flatMap((document) => {
      const log = stagedLogs.get(document);
      return log === undefined || log.problems.length > 0 ? [] : [[document, log] as const];
    }),
  );
  const labelsOf = new Map<string, LogMapping['labels']>();
  for (const mapping of mappings) {
    const log = stagedLogs.get(mapping.document);
    const code: LogProblem | null = labelsOf.has(mapping.document)
      ? 'log_repeated'
      : log === undefined
        ? 'log_not_staged'
        : !carLogs.has(mapping.document)
          ? 'log_not_this_car'
          : log.problems.length > 0
            ? 'log_refused_by_code'
            : null;
    if (code !== null) {
      problems.push({ document: mapping.document, code });
      continue;
    }
    labelsOf.set(mapping.document, mapping.labels);
  }
  for (const [document, log] of own) {
    const summed = sumDrives(log.drives, bands);
    if (summed.outside.length > 0) outside.set(document, summed.outside.length);
    const anchors = labelMappingProblems(
      summed.purposes.map((each) => each.purpose),
      labelsOf.get(document) ?? [],
      [...useByPlace.keys()],
    );
    for (const code of anchors.problems) problems.push({ document, code });
    unmapped.set(document, [...anchors.unmapped]);
  }
  if (problems.length > 0) return none();
  const overlapping = new Set<string>();
  const ownLogs = [...own];
  for (const [at, [a, aLog]] of ownLogs.entries()) {
    for (const [b, bLog] of ownLogs.slice(at + 1)) {
      if (!logsOverlap(aLog, bLog, bands)) continue;
      overlapping.add(a);
      overlapping.add(b);
    }
  }
  if (overlapping.size > 0) {
    return {
      ...none(),
      overlap: [...overlapping].sort(byStem),
      cleared: new Set(
        [...stagedLogsOfFigures.uses]
          .filter(([useKey, logs]) => logs.length > 0 && !typed.uses.has(useKey))
          .map(([useKey]) => useKey),
      ),
      countsCleared: stagedLogsOfFigures.car.length > 0 && !anyCountTyped,
    };
  }
  // A staged figure that names a document of the batch is the batch's to give again: priced from
  // the car's readable logs, or cleared, so a log re-read without a table, skipped or refused by
  // code takes its old miles with it.
  const inBatch = (logs: readonly string[]): boolean => logs.some((log) => batch.has(log));
  const clearedOf = (priced: ReadonlyMap<string, unknown>): Set<string> =>
    new Set(
      [...stagedLogsOfFigures.uses]
        .filter(([useKey, logs]) => !priced.has(useKey) && !typed.uses.has(useKey) && inBatch(logs))
        .map(([useKey]) => useKey),
    );
  // The counts staged from logs outside the batch stand only while the places' miles, as Abacus
  // sums them now (a trip may have landed since), fit under their total.
  const stagedCountsExceed = (cleared: ReadonlySet<string>): boolean => {
    if (anyCountTyped || stagedLogsOfFigures.car.length === 0 || !isJson(staged)) return false;
    const count = (field: string): number => Number(staged[field] ?? 0) || 0;
    const places = placesBusinessMiles(
      standingVehicle(vehicle, uses, typed, cleared),
      context.trips,
      bands,
      context.taxYear,
    );
    return (
      places + BigInt(count('commuting_miles') + count('personal_miles')) * SCALE >
      BigInt(count('total_miles')) * SCALE
    );
  };
  const countsClearedOf = (counted: boolean): boolean =>
    !counted && !anyCountTyped && inBatch(stagedLogsOfFigures.car);
  if (own.size === 0) {
    const cleared = clearedOf(uses);
    return {
      ...none(),
      cleared,
      countsCleared: countsClearedOf(false) || stagedCountsExceed(cleared),
    };
  }
  // Every drive of every log, its purpose replaced by the label group it falls in, so one
  // `sumDrives` sums each group across the logs and one `logUseMiles` rounds it once a period.
  const UNMAPPED = '\u0000unmapped';
  const drives: Drive[] = [];
  const origin: { document: string; row: DriveRow }[] = [];
  for (const [document, log] of own) {
    const groupOf = new Map(
      (labelsOf.get(document) ?? []).map(({ label, place }) => [label, place]),
    );
    for (const drive of log.drives) {
      const row = log.rows[drive.record];
      if (row === undefined) continue;
      drives.push({
        ...drive,
        record: drives.length,
        purpose: groupOf.get(drive.purpose) ?? UNMAPPED,
      });
      origin.push({ document, row });
    }
  }
  const { purposes } = sumDrives(drives, bands);
  const rowsOf = (records: readonly number[]): Map<string, DriveRow[]> => {
    const rows = new Map<string, DriveRow[]>();
    for (const record of records) {
      const from = origin[record];
      if (from !== undefined)
        rows.set(from.document, [...(rows.get(from.document) ?? []), from.row]);
    }
    return rows;
  };
  for (const [place, useKey] of useByPlace) {
    if (typed.uses.has(useKey)) continue;
    const priced = logUseMiles(purposes, [place], bands);
    if (priced.records.length === 0) continue;
    const rows = rowsOf(priced.records);
    uses.set(useKey, {
      miles: priced.bands.map((band) => ({
        from: band.from,
        to: band.to,
        miles: String(band.miles),
      })),
      business_miles: String(priced.miles),
      documents: [...rows.keys()].sort(byStem),
      rows,
    });
  }
  let counts: LogCountFigures | null = null;
  if (!anyCountTyped && purposes.length > 0) {
    const groups = purposes.map((each) => each.purpose);
    const total = groups.reduce(
      (sum, group) => sum + logUseMiles(purposes, [group], bands).miles,
      0,
    );
    // Commuting and personal are stated only where a mapped label gives them; a log that maps
    // none states no zero.
    const fields: Record<string, string | null> = { total_miles: String(total) };
    let named = 0;
    for (const [place, field] of Object.entries(CAR_COUNT_PLACES)) {
      const priced = logUseMiles(purposes, [place], bands);
      fields[field] = priced.records.length === 0 ? null : String(priced.miles);
      named += priced.miles;
    }
    // A use keeps miles the logs do not give (typed, answered, from trips): a total below the
    // places as Abacus sums them would make every run fail its check, so the logs give no counts.
    const places = placesBusinessMiles(
      standingVehicle(vehicle, uses, typed, clearedOf(uses)),
      context.trips,
      bands,
      context.taxYear,
    );
    if (places + BigInt(named) * SCALE <= BigInt(total) * SCALE) {
      const rows = rowsOf(purposes.flatMap((each) => each.records));
      counts = { fields, documents: [...rows.keys()].sort(byStem), rows };
    }
  }
  return {
    ...none(),
    uses,
    counts,
    cleared: clearedOf(uses),
    countsCleared: countsClearedOf(counts !== null),
  };
}

/** The vehicle as Abacus will read it after this fill and the overlay: each use the logs price
 *  carries their figure, each they clear none, and each typed use its typed bands alone. */
function standingVehicle(
  vehicle: Json,
  priced: ReadonlyMap<string, LogUseFigures>,
  typed: TypedMiles,
  cleared: ReadonlySet<string>,
): Json {
  const uses = (Array.isArray(vehicle['uses']) ? (vehicle['uses'] as unknown[]) : []).map((use) => {
    if (!isJson(use) || typeof use['key'] !== 'string') return use;
    const typedBands = typed.uses.get(use['key']);
    if (typedBands !== undefined) {
      return {
        ...use,
        miles: typedBands.map((band) => ({ ...band, miles: String(band.miles) })),
        business_miles: String(typedBands.reduce((sum, band) => sum + band.miles, 0)),
      };
    }
    const figures = priced.get(use['key']);
    if (figures !== undefined) {
      return { ...use, miles: figures.miles, business_miles: figures.business_miles };
    }
    return cleared.has(use['key']) ? { ...use, miles: null, business_miles: '0' } : use;
  });
  return { ...vehicle, uses };
}

/** The vehicle entry with its logs' figures laid in: each priced use's miles, business miles and
 *  `documents`, the car's counts with their `counts_documents`, and each figure a hold or a
 *  re-read cleared. A copy, never the input. */
export function withLogFigures(vehicle: Json, fill: VehicleLogFill): Json {
  const result: Json = { ...vehicle };
  for (const field of fill.countsNull) result[field] = null;
  if (fill.counts !== null) {
    Object.assign(result, fill.counts.fields, { counts_documents: [...fill.counts.documents] });
  }
  if (fill.countsCleared) {
    Object.assign(result, { total_miles: null, commuting_miles: null, personal_miles: null });
    delete result['counts_documents'];
  }
  if (Array.isArray(vehicle['uses'])) {
    result['uses'] = (vehicle['uses'] as unknown[]).map((use) => {
      if (!isJson(use) || typeof use['key'] !== 'string') return use;
      const figures = fill.uses.get(use['key']);
      if (figures === undefined && fill.cleared.has(use['key'])) {
        const kept: Json = { ...use, miles: null, business_miles: '0' };
        delete kept['documents'];
        return kept;
      }
      return figures === undefined
        ? use
        : {
            ...use,
            miles: figures.miles.map((band) => ({ ...band })),
            business_miles: figures.business_miles,
            documents: [...figures.documents],
          };
    });
  }
  return result;
}
