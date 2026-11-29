// The workspace side of a car's log miles (issue #1944, 0189 item 16): `pipeline.js build`'s lay-in
// and the gate check_outputs runs in the sandbox and at import. Every set the gate checks is read
// from the staged files, never the run's output; a message names keys and stems, never a label.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { hasUrlShape, scanForIdentifiers } from '@bookette/identifier-scan';

import { disagreeingTotals, milesByLabel, stagedLogOf } from '../mileage-log';
import type { StagedLog } from '../mileage-log';
import { LOG_LABEL_FACT, parseOpenQuestionKey } from '../question-keys';
import { typedMilesOf, vehicleLogFill, withLogFigures } from '../vehicle-logs';
import { stagedMileageBands } from './profile';
import { rulesYearOf } from '../rules-year';
import type { VehicleLogFill } from '../vehicle-logs';

type Json = Record<string, unknown>;

const isJson = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function loadJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

/** The typed codes of the gate, named in each message. */
export const LOG_MAPPING_REFUSED = 'log_mapping_refused';
export const LOG_MILES_NOT_CODE = 'log_miles_not_code';
export const LOG_DOCUMENT_UNBACKED = 'log_document_unbacked';
export const LOG_CAR_OMITTED = 'log_car_omitted';
export const LOG_LABEL_UNASKED = 'log_label_unasked';
export const LOG_REOFFER_UNUSED = 'log_reoffer_unused';
export const LOG_TOTALS_UNNOTED = 'log_totals_unnoted';
export const LOG_OVERLAP_UNNOTED = 'log_overlap_unnoted';
export const LOG_UNUSED_UNNOTED = 'log_unused_unnoted';
export const LOG_OUTSIDE_UNNOTED = 'log_outside_unnoted';

/** The staged use field naming, for a place ticked since its car's logs were last read, the logs
 *  read before the tick. */
export const TICKED_SINCE_READ = 'ticked_since_read';

/** The batch as the gate reads it: every staged document's stem, each staged log by stem (a
 *  reading a page of which declares a mileage table) and each log's car, the code-built
 *  `log_vehicle` staging writes (a log with none prices nothing). */
interface Batch {
  readonly stems: ReadonlySet<string>;
  readonly logs: ReadonlyMap<string, StagedLog>;
  readonly cars: ReadonlyMap<string, string>;
}

function batchOf(workspace: string): Batch {
  const stems = new Set<string>();
  const logs = new Map<string, StagedLog>();
  const cars = new Map<string, string>();
  const dir = join(workspace, 'extractions');
  if (!existsSync(dir)) return { stems, logs, cars };
  for (const name of readdirSync(dir)
    .filter((entry) => entry.endsWith('.json'))
    .sort()) {
    const stem = name.slice(0, -'.json'.length);
    const file = loadJson(join(dir, name));
    stems.add(stem);
    const log = stagedLogOf(file);
    if (log !== null) logs.set(stem, log);
    if (isJson(file) && typeof file['log_vehicle'] === 'string')
      cars.set(stem, file['log_vehicle']);
  }
  return { stems, logs, cars };
}

function vehiclesOf(profile: unknown): unknown[] {
  return isJson(profile) && Array.isArray(profile['vehicles']) ? profile['vehicles'] : [];
}

/** A `documents` list as stems, or none when the field is not a list of strings. */
const stemsOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((stem): stem is string => typeof stem === 'string') : [];

/** The stems of the staged logs code ties to `key`. */
function logsOfCar(logVehicles: ReadonlyMap<string, string>, key: unknown): Set<string> {
  return new Set([...logVehicles].filter(([, car]) => car === key).map(([document]) => document));
}

function stagedVehicles(workspace: string): Map<unknown, Json> {
  return new Map(
    vehiclesOf(loadJson(join(workspace, 'profile.json')))
      .filter(isJson)
      .map((vehicle) => [vehicle['key'], vehicle]),
  );
}

/**
 * Each vehicle entry of the resolved profile with what its logs give it, from the workspace's
 * staged logs and their cars, rules year, typed figures and staged echoes: the one derivation
 * `pipeline.js build` lays in, the gate re-checks and the importer writes the rows of.
 */
export function vehicleLogFills(
  workspace: string,
  skillDir: string,
  profile: unknown,
): (VehicleLogFill | null)[] {
  return fillsOf(workspace, skillDir, profile, batchOf(workspace));
}

function fillsOf(
  workspace: string,
  skillDir: string,
  profile: unknown,
  batch: Batch,
): (VehicleLogFill | null)[] {
  const bands = stagedMileageBands(workspace, skillDir);
  const typed = typedMilesOf(loadJson(join(workspace, 'answers.json')), bands);
  const staged = stagedVehicles(workspace);
  const rules = rulesYearOf(workspace, skillDir);
  const context = {
    trips: isJson(profile) && Array.isArray(profile['trips']) ? profile['trips'] : [],
    taxYear: rules.ok ? rules.year : 0,
  };
  return vehiclesOf(profile).map((vehicle) =>
    isJson(vehicle)
      ? vehicleLogFill(
          vehicle,
          batch.logs,
          logsOfCar(batch.cars, vehicle['key']),
          batch.stems,
          bands,
          typed,
          context,
          staged.get(vehicle['key']),
        )
      : null,
  );
}

/**
 * Lays each vehicle's log figures into out/profile.resolved.json (`pipeline.js build`'s first
 * step), so the figures the books carry are code's and never the agent's. A missing or malformed
 * profile, or one with no log mapping, is left as it is; the gates report it.
 */
export function layLogFigures(workspace: string, skillDir: string): number {
  const path = join(workspace, 'out', 'profile.resolved.json');
  const profile = loadJson(path);
  if (!isJson(profile) || !Array.isArray(profile['vehicles'])) return 0;
  const each = vehicleLogFills(workspace, skillDir, profile);
  let laid = 0;
  const vehicles = (profile['vehicles'] as unknown[]).map((vehicle, index) => {
    const fill = each[index];
    if (!isJson(vehicle) || fill === null || fill === undefined) return vehicle;
    if (
      fill.uses.size === 0 &&
      fill.counts === null &&
      fill.cleared.size === 0 &&
      !fill.countsCleared &&
      fill.countsNull.length === 0
    ) {
      return vehicle;
    }
    laid += 1;
    return withLogFigures(vehicle, fill);
  });
  if (laid > 0) writeFileSync(path, `${JSON.stringify({ ...profile, vehicles }, null, 2)}\n`);
  return laid;
}

type GateProblem = { code: 'invariant' | 'schema'; message: string };

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function listOf(path: string): Json[] {
  const parsed = loadJson(path);
  return Array.isArray(parsed) ? parsed.filter(isJson) : [];
}

const citesOf = (entry: Json): string[] =>
  Array.isArray(entry['cites'])
    ? entry['cites'].filter((cite): cite is string => typeof cite === 'string')
    : [];

/** The words a `log_label` prompt quotes for the drives a log prints with no purpose. */
export const NO_PURPOSE_WORDS = 'no purpose written';

/** The spans a prompt quotes, in typographic or straight double quotation marks. */
function quotedSpans(prompt: string): Set<string> {
  return new Set([...prompt.matchAll(/[“"]([^”"]*)[”"]/g)].map((match) => match[1] ?? ''));
}

/** Whether a label can be quoted in a question: one the identifier and URL scan would refuse
 *  cannot, so the run notes the log instead of asking a question that is never imported. */
function quotableLabel(label: string): boolean {
  // A quotation mark inside the label would end the quoted span early (`quotedSpans`).
  return scanForIdentifiers(label) === null && !hasUrlShape(label) && !/[“”"]/.test(label);
}

const isLogLabelQuestion = (question: Json, document: string): boolean =>
  citesOf(question).includes(document) &&
  (question['fact'] === LOG_LABEL_FACT ||
    (typeof question['key'] === 'string' &&
      parseOpenQuestionKey(question['key'], [LOG_LABEL_FACT]) !== null));

const noteCites = (findings: readonly Json[], document: string): boolean =>
  findings.some((finding) => finding['kind'] === 'note' && citesOf(finding).includes(document));

/** A staged use states miles when it carries bands or business miles above zero. */
const statesMiles = (use: Json): boolean =>
  (use['miles'] !== undefined && use['miles'] !== null) ||
  (use['business_miles'] !== undefined &&
    use['business_miles'] !== null &&
    use['business_miles'] !== '0');

const COUNT_FIELDS = ['total_miles', 'commuting_miles', 'personal_miles'] as const;

/** The log gate, over the cars the staged files tie the batch's logs to: what it refuses is each
 *  message's typed code. */
export function vehicleLogProblems(workspace: string, skillDir: string): GateProblem[] {
  const profile = loadJson(join(workspace, 'out', 'profile.resolved.json'));
  const vehicles = vehiclesOf(profile);
  const batch = batchOf(workspace);
  const { logs, cars: logVehicles } = batch;
  if (vehicles.length === 0 && logs.size === 0) return [];
  const each = fillsOf(workspace, skillDir, profile, batch);
  const stagedByKey = stagedVehicles(workspace);
  const questions = listOf(join(workspace, 'out', 'questions.json'));
  const findings = listOf(join(workspace, 'out', 'findings.json'));
  const notes = findings.filter((finding) => finding['kind'] === 'note');
  const problems: GateProblem[] = [];
  const invariant = (message: string): void => {
    problems.push({ code: 'invariant', message });
  };
  const resolvedKeys = new Set(vehicles.filter(isJson).map((vehicle) => vehicle['key']));
  for (const key of new Set([...logVehicles].filter(([d]) => logs.has(d)).map(([, k]) => k))) {
    if (!resolvedKeys.has(key)) {
      invariant(
        `${LOG_CAR_OMITTED}: profile.resolved.json carries no vehicle entry ${key}, whose logs are staged; carry every staged vehicle`,
      );
    }
  }
  const toNote = new Map<string, string>();
  for (const [index, raw] of vehicles.entries()) {
    const fill = each[index];
    if (!isJson(raw) || fill === null || fill === undefined) continue;
    const name = `profile.resolved.json vehicle entry ${String(index)}`;
    for (const { document, code } of fill.problems) {
      problems.push({
        code: code === 'log_mapping_shape' ? 'schema' : 'invariant',
        message: `${LOG_MAPPING_REFUSED}: ${name}${document === null ? '' : ` log ${document}`} ${code}`,
      });
    }
    const stagedVehicle = stagedByKey.get(raw['key']);
    const resolvedUses = Array.isArray(raw['uses']) ? raw['uses'].filter(isJson) : [];
    // A figure the batch's logs no longer give is cleared as pipeline.js build writes it, every
    // field present: the import is presence-keyed, so a left-out field would keep the log's miles.
    for (const useKey of fill.cleared) {
      const use = resolvedUses.find((each) => each['key'] === useKey);
      if (
        use === undefined ||
        use['miles'] !== null ||
        use['business_miles'] !== '0' ||
        use['documents'] !== undefined
      ) {
        invariant(
          `${LOG_MILES_NOT_CODE}: ${name} use ${useKey} does not carry the miles cleared that its logs no longer give; run pipeline.js build, which clears them`,
        );
      }
    }
    if (
      fill.countsCleared &&
      (COUNT_FIELDS.some((field) => raw[field] !== null) || raw['counts_documents'] !== undefined)
    ) {
      invariant(
        `${LOG_MILES_NOT_CODE}: ${name} does not carry its counts cleared that its logs no longer give; run pipeline.js build, which clears them`,
      );
    }
    // A count staging carries as null beside a typed one was cleared with the logs' link: it is
    // written null, since the presence-keyed import would keep the logs' count left out.
    if (fill.typed.counts && isJson(stagedVehicle)) {
      for (const field of COUNT_FIELDS) {
        if (stagedVehicle[field] === null && raw[field] !== null) {
          invariant(
            `${LOG_MILES_NOT_CODE}: ${name} field ${field} is not written null as profile.json stages it beside the typed count; carry it as staged`,
          );
        }
      }
    }
    if (fill.overlap.length > 0) {
      // Held, the car carries its staged figures with those its logs gave cleared, and nothing else;
      // one note names every overlapping log so the person deletes the duplicate.
      const expected = withLogFigures(isJson(stagedVehicle) ? stagedVehicle : { uses: [] }, fill);
      const expectedUses = new Map(
        (Array.isArray(expected['uses']) ? expected['uses'].filter(isJson) : []).map((use) => [
          use['key'],
          use,
        ]),
      );
      const keptStaged =
        resolvedUses.every((use) => {
          if (fill.cleared.has(String(use['key']))) return true;
          // A use the run adds holds no miles.
          const before = expectedUses.get(use['key']) ?? { business_miles: '0' };
          return (
            same(use['miles'] ?? null, before['miles'] ?? null) &&
            (use['business_miles'] ?? '0') === (before['business_miles'] ?? '0') &&
            same(use['documents'] ?? null, before['documents'] ?? null)
          );
        }) &&
        (fill.countsCleared ||
          [...COUNT_FIELDS, 'counts_documents'].every((field) =>
            same(raw[field] ?? null, expected[field] ?? null),
          ));
      if (!keptStaged) {
        invariant(
          `${LOG_MILES_NOT_CODE}: ${name} carries miles other than its staged ones with those its logs gave cleared, while its logs overlap; run pipeline.js build`,
        );
      }
      if (!notes.some((note) => fill.overlap.every((log) => citesOf(note).includes(log)))) {
        invariant(
          `${LOG_OVERLAP_UNNOTED}: logs ${fill.overlap.join(', ')} of ${name} cover days in common, so no log prices its miles this run, and no one note finding cites them all`,
        );
      }
      continue;
    }
    for (const document of fill.outside.keys()) toNote.set(document, LOG_OUTSIDE_UNNOTED);
    const stagedUses = new Map(
      (isJson(stagedVehicle) && Array.isArray(stagedVehicle['uses'])
        ? stagedVehicle['uses'].filter(isJson)
        : []
      ).map((use) => [use['key'], use]),
    );
    for (const use of resolvedUses) {
      const useKey = typeof use['key'] === 'string' ? use['key'] : '';
      const figures = fill.uses.get(useKey);
      const stagedUse = stagedUses.get(useKey);
      if (fill.cleared.has(useKey)) {
        continue;
      } else if (figures !== undefined) {
        if (
          !same(use['miles'], figures.miles) ||
          use['business_miles'] !== figures.business_miles ||
          !same(use['documents'], figures.documents)
        ) {
          invariant(
            `${LOG_MILES_NOT_CODE}: ${name} use ${useKey} does not carry the miles code priced from its log; run pipeline.js build and write no figure of a log`,
          );
        }
      } else if (use['documents'] !== undefined) {
        if (stagedUse === undefined || !same(use['documents'], stagedUse['documents'])) {
          invariant(
            `${LOG_DOCUMENT_UNBACKED}: ${name} use ${useKey} names a document no log of the batch priced it from and profile.json does not stage`,
          );
        } else if (
          !same(use['miles'], stagedUse['miles']) ||
          use['business_miles'] !== stagedUse['business_miles']
        ) {
          // A staged key holds only while the miles it names stay as the log gave them (0189
          // item 15): changed miles are no longer the log's.
          invariant(
            `${LOG_MILES_NOT_CODE}: ${name} use ${useKey} carries its staged log on miles that changed; drop the document or keep the miles as staged`,
          );
        }
      }
    }
    if (fill.counts !== null) {
      const laid = { ...fill.counts.fields, counts_documents: fill.counts.documents };
      for (const [field, value] of Object.entries(laid)) {
        if (!same(raw[field], value)) {
          invariant(
            `${LOG_MILES_NOT_CODE}: ${name} field ${field} is not the count code read from its log; run pipeline.js build and write no figure of a log`,
          );
        }
      }
    } else if (!fill.countsCleared && raw['counts_documents'] !== undefined) {
      if (
        !isJson(stagedVehicle) ||
        !same(raw['counts_documents'], stagedVehicle['counts_documents'])
      ) {
        invariant(
          `${LOG_DOCUMENT_UNBACKED}: ${name} field counts_documents names a document no log of the batch gave its counts and profile.json does not stage`,
        );
      } else if (COUNT_FIELDS.some((field) => raw[field] !== stagedVehicle[field])) {
        invariant(
          `${LOG_MILES_NOT_CODE}: ${name} field counts_documents carries its staged logs on counts that changed; drop the document or keep the counts as staged`,
        );
      }
    }
    for (const [document, labels] of fill.unmapped) {
      const quoted = new Set(
        questions
          .filter((question) => isLogLabelQuestion(question, document))
          .flatMap((question) =>
            typeof question['prompt'] === 'string' ? [...quotedSpans(question['prompt'])] : [],
          ),
      );
      for (const label of labels) {
        if (!quotableLabel(label)) {
          if (!noteCites(findings, document)) toNote.set(document, LOG_LABEL_UNASKED);
          continue;
        }
        if (!quoted.has(label === '' ? NO_PURPOSE_WORDS : label)) {
          invariant(
            `${LOG_LABEL_UNASKED}: ${name} log ${document} leaves a printed label unmapped that no log_label question citing the log quotes exactly`,
          );
          break;
        }
      }
    }
    // A place ticked since the car's logs were last read is priced from each of those logs in the
    // batch (staging names them on its use), or a miles question for that use cites it (0189).
    for (const stagedUse of stagedUses.values()) {
      if (statesMiles(stagedUse)) continue;
      const useKey = String(stagedUse['key']);
      const resolved = resolvedUses.find((use) => use['key'] === useKey);
      for (const document of stemsOf(stagedUse[TICKED_SINCE_READ]).filter((d) => logs.has(d))) {
        const askedFor = questions.some(
          (question) =>
            citesOf(question).includes(document) &&
            typeof question['key'] === 'string' &&
            question['key'].startsWith(`open_${useKey}_miles`),
        );
        if (!stemsOf(resolved?.['documents']).includes(document) && !askedFor) {
          invariant(
            `${LOG_REOFFER_UNUSED}: ${name} use ${useKey} was ticked since log ${document} was last read, and the run neither priced it from the log nor asked a miles question citing it`,
          );
        }
      }
    }
  }
  for (const [document, log] of logs) {
    // A log with no car, or one code refused, prices nothing and still reaches the accountant.
    if (!logVehicles.has(document) || log.problems.length > 0) {
      toNote.set(document, LOG_UNUSED_UNNOTED);
    }
    // A total agrees with its own sheet's drives or with the whole log's.
    const whole = milesByLabel(log.drives);
    const disagrees = log.printed.some(
      (total) =>
        disagreeingTotals(
          milesByLabel(log.drives.filter((drive) => log.rows[drive.record]?.page === total.page)),
          [total],
        ).length > 0 && disagreeingTotals(whole, [total]).length > 0,
    );
    // A total code could not read is the accountant's to see, as one that disagrees with the
    // drives of the sheet it is printed on is.
    if (log.printedUnreadable || disagrees) {
      toNote.set(document, LOG_TOTALS_UNNOTED);
    }
  }
  const NOTE_REASON: Record<string, string> = {
    [LOG_OUTSIDE_UNNOTED]: "carries drives outside the year's rate periods, summed nowhere",
    [LOG_TOTALS_UNNOTED]: 'prints a total its rows do not add up to, or one code could not read',
    [LOG_LABEL_UNASKED]: 'leaves unmapped a label a question cannot quote',
    [LOG_UNUSED_UNNOTED]:
      "prices nothing, since the books cannot tell which vehicle it is for or could not read its rows; ask the person to delete it and upload it from that vehicle's line",
  };
  for (const [document, code] of toNote) {
    if (noteCites(findings, document)) continue;
    invariant(`${code}: log ${document} ${NOTE_REASON[code] ?? ''}, and no note finding cites it`);
  }
  return problems;
}
