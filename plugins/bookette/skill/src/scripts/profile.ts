// The profile every Abacus reader computes from (plan row 15.13): the run's resolved profile (or
// the staged one before a run wrote it) with the person's live `profile_fact:` answers overlaid.
// build_books and the home-office readings both come through here, so the sandbox's books, the
// checker's recompute and the importer's rebuild read one profile.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { optionEffectOf } from '../code-applied';
import { type AssetRegisterEffect, PROFILE_FACT_KEY_PREFIX, parseEffect } from '../effects';
import { parseDec, toCents } from '../money';
import { applyProfileFacts, mileageBandsOf } from '../profile-facts';
import type { EquipmentShare, FoundEquipmentTest } from '../profile-facts';
import { foundEquipmentTestOf, loadCapitalCostRules } from './capital_costs';
import { rulesYearOf } from '../rules-year';

type Json = Record<string, unknown>;

// Tolerant like the checker's own loader: a file that is missing or not JSON reads as absent, so a
// malformed answers.json is reported by the gates that own it, never thrown from here.
function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The mileage bands the overlay prices a miles fact against: the staged year's rules file's bands
 * within that year (`rules/ty<year>/mileage.json`, the year the staged `profile.json` names, which
 * code wrote from the workspace row, never the resolved profile's). None when the staged profile
 * names no year the skill carries — the checker's year gate reports that, so this never throws.
 */
export function stagedMileageBands(
  workspace: string,
  skillDir: string,
): { from: string; to: string; cents: string }[] {
  const rules = rulesYearOf(workspace, skillDir);
  if (!rules.ok) return [];
  return mileageBandsOf(readJson(join(rules.dir, 'mileage.json')), rules.year);
}

/**
 * The person's recorded equipment shares by place key, from `answers.json`'s live
 * `equipment_business_use` answers, read as the overlay reads them (issue #1950).
 */
export function recordedEquipmentListsOf(
  workspace: string,
): Map<string, readonly EquipmentShare[]> {
  const loaded = readJson(join(workspace, 'answers.json'));
  const lists = new Map<string, readonly EquipmentShare[]>();
  if (!isObject(loaded)) return lists;
  for (const [key, raw] of Object.entries(loaded)) {
    if (!key.startsWith(PROFILE_FACT_KEY_PREFIX) || !isObject(raw)) continue;
    const effect = parseEffect(
      optionEffectOf({ options: raw['options'], answer: raw['answer'], cites: [] }),
    );
    if (effect?.kind !== 'profile_fact' || effect.fact.field !== 'equipment_business_use') continue;
    if (key !== `${PROFILE_FACT_KEY_PREFIX}${effect.target}:equipment_business_use`) continue;
    lists.set(effect.target, effect.fact.shares);
  }
  return lists;
}

/**
 * The overlay's equipment test from the staged year's rules files (`capital_costs.json` and
 * `depreciation.json`); with no year the skill carries, no asset passes, so no share is laid.
 */
export function stagedFoundEquipmentTest(workspace: string, skillDir: string): FoundEquipmentTest {
  const rules = rulesYearOf(workspace, skillDir);
  if (!rules.ok) return () => false;
  const depreciation = readJson(join(rules.dir, 'depreciation.json'));
  return foundEquipmentTestOf(
    loadCapitalCostRules(rules.dir),
    isObject(depreciation) ? depreciation : {},
  );
}

/**
 * A profile with the recorded facts of `answers.json` applied: the one overlay every reader
 * shares (Abacus through `loadProfile`, and the checker's gates through `resolvedProfileOf`). It
 * returns the profile itself when no `profile_fact:` answer is staged, and never throws.
 */
export function withRecordedFacts(profile: Json, workspace: string, skillDir: string): Json {
  const loaded = readJson(join(workspace, 'answers.json'));
  const answers = new Map<string, { options: unknown; answer: unknown }>();
  if (isObject(loaded)) {
    for (const [key, raw] of Object.entries(loaded)) {
      if (!key.startsWith(PROFILE_FACT_KEY_PREFIX) || !isObject(raw)) continue;
      answers.set(key, { options: raw['options'], answer: raw['answer'] });
    }
  }
  if (answers.size === 0) return profile;
  return applyProfileFacts(
    profile,
    answers,
    stagedMileageBands(workspace, skillDir),
    stagedFoundEquipmentTest(workspace, skillDir),
  );
}

/**
 * The resolved profile with the staged `home_office` pair laid onto each entity entry that omits
 * the key (issue #910): silence keeps the stored areas, as the importer leaves the columns an
 * absent pair names, so Abacus computes from the pair the columns hold. An entry resolves to a
 * staged entity exactly as the importer resolves a row and the checker's profile gate resolves
 * an entry: its `ent_<id>` key names a staged entity, whose pair (or none) is the one kept, and
 * the name is consulted only when the key names no staged entity. A present pair, nulls
 * included, is the entry's own. The recorded facts are laid on after this, so a fact newer than
 * the staged snapshot still wins. apps/tui's importer writes its state's resolved profile through
 * it, so the state keeps the pair the union stood on.
 */
export function withStagedHomeOffice(resolved: Json, staged: unknown): Json {
  const stagedEntities: unknown[] =
    isObject(staged) && Array.isArray(staged['entities']) ? (staged['entities'] as unknown[]) : [];
  const byKey = new Map<string, Json>();
  const byName = new Map<string, Json>();
  for (const raw of stagedEntities) {
    if (!isObject(raw)) continue;
    if (typeof raw['key'] === 'string' && /^ent_\d+$/.test(raw['key']) && !byKey.has(raw['key'])) {
      byKey.set(raw['key'], raw);
    }
    if (typeof raw['name'] === 'string' && !byName.has(raw['name'])) byName.set(raw['name'], raw);
  }
  if (byKey.size === 0 && byName.size === 0) return resolved;
  const entities: unknown[] = Array.isArray(resolved['entities'])
    ? (resolved['entities'] as unknown[])
    : [];
  return {
    ...resolved,
    entities: entities.map((raw) => {
      if (!isObject(raw) || raw['home_office'] !== undefined) return raw;
      const keyed = typeof raw['key'] === 'string' ? byKey.get(raw['key']) : undefined;
      const source =
        keyed ?? (typeof raw['name'] === 'string' ? byName.get(raw['name']) : undefined);
      return source === undefined || !isObject(source['home_office'])
        ? raw
        : { ...raw, home_office: source['home_office'] };
    }),
  };
}

/**
 * The resolved profile with each staged asset's register `kind` laid onto the resolved asset that
 * carries it forward under the same description and states no kind of its own (issue #691):
 * silence keeps the register's word, as with the home-office pair, so a run that drops the key
 * still computes the expensing comparison from the kind the register holds. The entry resolves
 * to a staged entity as `withStagedHomeOffice` resolves it; each staged asset lends its kind
 * once, in order. A resolved asset's own word stays its own (check_outputs refuses a different
 * one).
 */
function withStagedAssetKinds(resolved: Json, staged: unknown): Json {
  const stagedEntities: unknown[] =
    isObject(staged) && Array.isArray(staged['entities']) ? (staged['entities'] as unknown[]) : [];
  const byKey = new Map<string, Json>();
  const byName = new Map<string, Json>();
  for (const raw of stagedEntities) {
    if (!isObject(raw)) continue;
    if (typeof raw['key'] === 'string' && !byKey.has(raw['key'])) byKey.set(raw['key'], raw);
    if (typeof raw['name'] === 'string' && !byName.has(raw['name'])) byName.set(raw['name'], raw);
  }
  if (byKey.size === 0 && byName.size === 0) return resolved;
  const entities: unknown[] = Array.isArray(resolved['entities'])
    ? (resolved['entities'] as unknown[])
    : [];
  return {
    ...resolved,
    entities: entities.map((raw) => {
      if (!isObject(raw) || !Array.isArray(raw['assets'])) return raw;
      const keyed = typeof raw['key'] === 'string' ? byKey.get(raw['key']) : undefined;
      const source =
        keyed ?? (typeof raw['name'] === 'string' ? byName.get(raw['name']) : undefined);
      const lenders = (
        source !== undefined && Array.isArray(source['assets'])
          ? (source['assets'] as unknown[])
          : []
      ).filter(
        (asset): asset is Json =>
          isObject(asset) &&
          typeof asset['kind'] === 'string' &&
          typeof asset['description'] === 'string',
      );
      if (lenders.length === 0) return raw;
      const used = new Set<number>();
      return {
        ...raw,
        assets: (raw['assets'] as unknown[]).map((asset) => {
          if (!isObject(asset) || (asset['kind'] !== undefined && asset['kind'] !== null)) {
            return asset;
          }
          const index = lenders.findIndex(
            (lender, at) => !used.has(at) && lender['description'] === asset['description'],
          );
          if (index < 0) return asset;
          used.add(index);
          return { ...asset, kind: lenders[index]?.['kind'] };
        }),
      };
    }),
  };
}

/** A whole percent the register can hold: a number or a digit-only string, 1 to 100. Abacus reads
 *  exactly these forms, so the gate refuses every other one before the build does. */
export function wholePercentOf(value: unknown): number | null {
  const pct = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof pct === 'number' && Number.isInteger(pct) && pct >= 1 && pct <= 100 ? pct : null;
}

/** The identity of an asset in a fact match: description, placed-in-service day and cost basis
 *  (in cents where it parses) together, never one alone, with the day and cost an `asset_register`
 *  answer sets laid over them when given. Null when any is not stated. */
function assetIdentity(
  asset: Json,
  correction: { placed?: string; costCents?: number } = {},
): string | null {
  const { description, placed_in_service: placed, cost_basis: cost } = asset;
  if (typeof description !== 'string' || typeof placed !== 'string') return null;
  let costKey: string;
  if (typeof cost !== 'string' && typeof cost !== 'number') return null;
  try {
    costKey = toCents(parseDec(String(cost))).toString();
  } catch {
    costKey = String(cost);
  }
  if (correction.costCents !== undefined) costKey = String(correction.costCents);
  return JSON.stringify([description, correction.placed ?? placed, costKey]);
}

/** The `asset_register` effects of the answers staged in `answers.json` (the person's pick of an
 *  option whose effect writes a purchase's cost, land or day), read as the overlay reads its
 *  `profile_fact:` answers. */
export function assetRegisterAnswersOf(workspace: string): AssetRegisterEffect[] {
  const loaded = readJson(join(workspace, 'answers.json'));
  if (!isObject(loaded)) return [];
  return Object.values(loaded).flatMap((raw) => {
    if (!isObject(raw)) return [];
    const effect = parseEffect(
      optionEffectOf({ options: raw['options'], answer: raw['answer'], cites: [] }),
    );
    return effect?.kind === 'asset_register' ? [effect] : [];
  });
}

/** Whether a resolved asset lists, in its `answer_keys`, an answer the person typed in their own
 *  words. Lending only: `check_outputs` admits such a key on an asset only when it is the entity's
 *  typed purchase (`textAnswerArmProblems`), so after that gate the asset is the recorded purchase. */
export function namesTypedAnswerOf(workspace: string): (resolved: Json) => boolean {
  const loaded = readJson(join(workspace, 'answers.json'));
  const typed = new Set<string>();
  if (isObject(loaded)) {
    for (const [key, raw] of Object.entries(loaded)) {
      const answer = isObject(raw) ? raw['answer'] : undefined;
      if (
        isObject(answer) &&
        typeof answer['text'] === 'string' &&
        typeof answer['optionId'] !== 'string'
      ) {
        typed.add(key);
      }
    }
  }
  return (resolved) =>
    Array.isArray(resolved['answer_keys']) &&
    resolved['answer_keys'].some((key) => typeof key === 'string' && typed.has(key));
}

/** The effects naming an entity, by its key or else its name, as the importer resolves a row. */
export function registerAnswersFor(
  effects: readonly AssetRegisterEffect[],
  entity: Json | undefined,
): readonly AssetRegisterEffect[] {
  if (entity === undefined) return [];
  return effects.filter((effect) =>
    typeof entity['key'] === 'string'
      ? effect.entityKey === entity['key']
      : effect.entityName === entity['name'],
  );
}

export interface RecordedFactMatches<Value> {
  /** Resolved asset index to the staged value it carries, for each resolved asset identical to a
   *  staged asset carrying one. */
  readonly lend: ReadonlyMap<number, Value>;
  /** Staged assets carrying the fact whose match is not exactly one resolved asset, or whose
   *  identical staged twins carry different values. */
  readonly unmatched: readonly { readonly stagedIndex: number; readonly why: string }[];
}

export type ShareMatches = RecordedFactMatches<number>;

/**
 * The one rule the gates and the lending share (issue #1950): a staged asset is identified by its
 * description, placed-in-service day and cost basis together. Each staged asset carrying the fact
 * (`valueOf` reads it, undefined when the asset does not carry it as the person's) needs exactly
 * one resolved asset with the same identity (as many as its identical staged twins), and lends its
 * value to that asset alone. A resolved asset also has that identity when the person's own
 * `asset_register` answers (`corrections`, naming the staged asset's entity) correct its day or
 * cost, or when `vouches` holds of a resolved asset of the staged description (the person's typed
 * purchase answer recorded on it, which the caller's gate vouches for); any other difference, an asset the run adds or edits away from the staged identity,
 * matches nothing and so carries none. Identical staged twins with different values are ambiguous
 * and match nothing.
 */
export function matchRecordedAssetFact<Value>(
  stagedAssets: readonly Json[],
  resolvedAssets: readonly Json[],
  valueOf: (staged: Json) => Value | undefined,
  corrections: readonly AssetRegisterEffect[] = [],
  vouches: (resolved: Json) => boolean = () => false,
): RecordedFactMatches<Value> {
  const lend = new Map<number, Value>();
  const unmatched: { stagedIndex: number; why: string }[] = [];
  const groups = new Map<string, number[]>();
  for (const [index, staged] of stagedAssets.entries()) {
    const identity = assetIdentity(staged);
    if (identity === null) {
      if (valueOf(staged) !== undefined)
        unmatched.push({ stagedIndex: index, why: 'unidentified' });
      continue;
    }
    groups.set(identity, [...(groups.get(identity) ?? []), index]);
  }
  for (const [identity, indexes] of groups) {
    const values = indexes.map((index) => valueOf(stagedAssets[index] ?? {}));
    const carried = values.filter((value): value is Value => value !== undefined);
    const [value] = carried;
    if (value === undefined) continue;
    const first = indexes[0] ?? 0;
    if (carried.length !== values.length || new Set(carried).size > 1) {
      unmatched.push({ stagedIndex: first, why: 'ambiguous' });
      continue;
    }
    const accepted = new Set([identity]);
    const stagedAsset = stagedAssets[first] ?? {};
    let corrected: { placed?: string; costCents?: number } = {};
    for (const effect of corrections) {
      if (effect.description !== stagedAsset['description']) continue;
      corrected = {
        ...corrected,
        ...(effect.placedInService !== undefined ? { placed: effect.placedInService } : {}),
        ...(effect.costBasisCents !== undefined ? { costCents: effect.costBasisCents } : {}),
      };
    }
    const identityAfter = assetIdentity(stagedAsset, corrected);
    if (identityAfter !== null) accepted.add(identityAfter);
    const candidates = resolvedAssets.flatMap((asset, index) => {
      const resolvedIdentity = assetIdentity(asset);
      const sameIdentity = resolvedIdentity !== null && accepted.has(resolvedIdentity);
      return sameIdentity || (asset['description'] === stagedAsset['description'] && vouches(asset))
        ? [index]
        : [];
    });
    if (candidates.length !== indexes.length) {
      unmatched.push({
        stagedIndex: first,
        why: candidates.length === 0 ? 'missing' : 'multiple',
      });
      continue;
    }
    for (const index of candidates) lend.set(index, value);
  }
  return { lend, unmatched };
}

/** The person's business-use share on a staged asset: a number, bound whether or not the staging
 *  marks it (no agent path writes a share into a staging, so a staged one is the person's). */
export const stagedShareOf = (staged: Json): number | undefined =>
  typeof staged['business_use_pct'] === 'number' ? staged['business_use_pct'] : undefined;

export function matchBusinessUseShares(
  stagedAssets: readonly Json[],
  resolvedAssets: readonly Json[],
  corrections: readonly AssetRegisterEffect[] = [],
  vouches: (resolved: Json) => boolean = () => false,
): ShareMatches {
  return matchRecordedAssetFact(stagedAssets, resolvedAssets, stagedShareOf, corrections, vouches);
}

/** A fact of a staged asset that the staging marks as the person's own record
 *  (`person_recorded`, written by the run bundle from the database row and never by the agent). */
export const PERSON_RECORDED_KEY = 'person_recorded';

export const stagedSaleDayOf = (staged: Json): string | undefined => {
  const marks = staged[PERSON_RECORDED_KEY];
  const day = staged['disposed_on'];
  return Array.isArray(marks) && marks.includes('disposed_on') && typeof day === 'string'
    ? day
    : undefined;
};

/**
 * The resolved profile with each staged asset's recorded `business_use_pct` (issue #1950) laid
 * onto the one resolved asset `matchBusinessUseShares` pairs it with, when that asset states none:
 * silence keeps the person's share, so Abacus scales what the register holds. The entry resolves
 * to a staged entity as `withStagedHomeOffice` resolves it.
 */
function withStagedAssetShares(
  resolved: Json,
  staged: unknown,
  registerAnswers: readonly AssetRegisterEffect[],
  namesTypedAnswer: (resolved: Json) => boolean,
): Json {
  const stagedEntities: unknown[] =
    isObject(staged) && Array.isArray(staged['entities']) ? (staged['entities'] as unknown[]) : [];
  const byKey = new Map<string, Json>();
  const byName = new Map<string, Json>();
  for (const raw of stagedEntities) {
    if (!isObject(raw)) continue;
    if (typeof raw['key'] === 'string' && !byKey.has(raw['key'])) byKey.set(raw['key'], raw);
    if (typeof raw['name'] === 'string' && !byName.has(raw['name'])) byName.set(raw['name'], raw);
  }
  if (byKey.size === 0 && byName.size === 0) return resolved;
  const entities: unknown[] = Array.isArray(resolved['entities'])
    ? (resolved['entities'] as unknown[])
    : [];
  return {
    ...resolved,
    entities: entities.map((raw) => {
      if (!isObject(raw) || !Array.isArray(raw['assets'])) return raw;
      const keyed = typeof raw['key'] === 'string' ? byKey.get(raw['key']) : undefined;
      const source =
        keyed ?? (typeof raw['name'] === 'string' ? byName.get(raw['name']) : undefined);
      const stagedAssets = (
        source !== undefined && Array.isArray(source['assets'])
          ? (source['assets'] as unknown[])
          : []
      ).filter(isObject);
      const resolvedAssets = raw['assets'] as unknown[];
      const { lend } = matchBusinessUseShares(
        stagedAssets,
        resolvedAssets.filter(isObject),
        registerAnswersFor(registerAnswers, source),
        namesTypedAnswer,
      );
      if (lend.size === 0) return raw;
      let at = -1;
      return {
        ...raw,
        assets: resolvedAssets.map((asset) => {
          if (!isObject(asset)) return asset;
          at += 1;
          const share = lend.get(at);
          return share === undefined ||
            (asset['business_use_pct'] !== undefined && asset['business_use_pct'] !== null)
            ? asset
            : { ...asset, business_use_pct: share };
        }),
      };
    }),
  };
}

/**
 * The workspace's profile (the resolved one, else the staged one) with the staged home-office
 * pair kept where the resolved profile is silent and the recorded facts of `answers.json`
 * applied, or null when the profile is missing, not JSON or not an object: the caller owns the
 * failure, and no byte of the file is quoted. The overlays never throw.
 */
export function loadProfile(workspace: string, skillDir: string): Json | null {
  const resolvedPath = join(workspace, 'out', 'profile.resolved.json');
  const stagedPath = join(workspace, 'profile.json');
  if (!existsSync(resolvedPath)) {
    const staged = readJson(stagedPath);
    return isObject(staged) ? withRecordedFacts(staged, workspace, skillDir) : null;
  }
  const resolved = readJson(resolvedPath);
  if (!isObject(resolved)) return null;
  const staged = readJson(stagedPath);
  return withRecordedFacts(
    withStagedAssetShares(
      withStagedAssetKinds(withStagedHomeOffice(resolved, staged), staged),
      staged,
      assetRegisterAnswersOf(workspace),
      namesTypedAnswerOf(workspace),
    ),
    workspace,
    skillDir,
  );
}
