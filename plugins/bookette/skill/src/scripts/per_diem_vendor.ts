/**
 * The insert half of the foreign per-diem vendors (the design note
 * docs/design-notes/per-diem-foreign-coverage-bulk-vendor.md): records parsed from a saved
 * source table land in `rules/ty<year>/per_diem.json`'s `oconus_mie` windows. Pure: records in,
 * the updated per-diem object out; the CLIs that parse the tables own the reading and the
 * writing. A record is one location key at one effective window; a dropped file inserts records
 * the file does not carry and supersedes, in place, a record it restates at the same key and
 * effective window - the restated rate becomes that record's new content, its key spelling and
 * country provenance stay as vendored, and the superseded value stays in git history. Windows
 * already in the file are never re-dated.
 */
import { isValidDay } from '../dates';

/** A location key as every comparison here sees it: the rules data's own spelling, case folded. */
function foldValueKey(key: string): string {
  return key.toLowerCase();
}

/** One location's rate at one effective window, ready to insert into `oconus_mie`. */
export interface OconusRecord {
  /** The location key as the source table prints it (`Taipei, TAIWAN`, `Other, JAPAN`). */
  key: string;
  /** The window's effective_from, as ISO day. */
  from: string;
  /** The window's effective_to, as ISO day; null when the window is open-ended. */
  to: string | null;
  mie: string;
  first_last_day: string;
  /** The source table's own country (or non-foreign state) column, as printed. */
  country: string;
}

/** Whole cents from a dollar cell, refusing anything that is not a non-negative cent amount. */
export function centsOf(value: string, where: string): number {
  const text = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw new Error(`${where} is not a dollar amount: ${value}`);
  }
  const [dollars = '0', fraction = ''] = text.split('.');
  return Number(dollars) * 100 + Number(fraction.padEnd(2, '0'));
}

function money(cents: number): string {
  return `${String(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, '0')}`;
}

/** The record's rates: first/last day is 75 percent of the M&IE, rounded once at the cent,
 *  throwing when that is not exact (the `gsa_per_diem` transform's own rule). */
export function rateOf(cents: number, where: string): { mie: string; first_last_day: string } {
  if ((cents * 3) % 4 !== 0) {
    throw new Error(`${where} has no first and last day at the cent`);
  }
  return { mie: money(cents), first_last_day: money((cents * 3) / 4) };
}

/** A window's locations as `[key, entry]` pairs, sorted by key, so a touched window serializes
 *  byte-stably however the drop's rows were ordered. */
function sortedEntries(locations: Record<string, unknown>): [string, unknown][] {
  return Object.entries(locations).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The window date field as the string the file carries; anything else sorts as absent. */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export interface InsertReport {
  perDiem: Record<string, unknown>;
  /** The location keys the drop added, in drop order. */
  inserted: string[];
  /** The already-vendored keys whose rates the drop restated, in drop order. */
  superseded: string[];
}

/**
 * The per-diem object with every record inserted into `oconus_mie`. Records the file already
 * carries at the same folded key and effective window supersede that record's `mie` and
 * `first_last_day` in place; everything else is untouched, and a drop that carries one key at
 * one window twice with disagreeing rates throws.
 */
export function insertOconusRecords(
  perDiem: Record<string, unknown>,
  records: readonly OconusRecord[],
): InsertReport {
  for (const record of records) {
    if (record.key.trim() === '') throw new Error('a record carries an empty location key');
    if (!isValidDay(record.from)) throw new Error(`not a valid date: ${record.from}`);
    if (record.to !== null && !isValidDay(record.to)) {
      throw new Error(`not a valid date: ${record.to}`);
    }
  }
  const seen = new Map<string, OconusRecord>();
  for (const record of records) {
    const identity = `${record.from}\u0000${record.to ?? ''}\u0000${foldValueKey(record.key.trim())}`;
    const prior = seen.get(identity);
    if (prior !== undefined) {
      if (prior.mie !== record.mie || prior.first_last_day !== record.first_last_day) {
        throw new Error(
          `the drop carries ${record.key} at ${record.from} twice with differing rates`,
        );
      }
      continue;
    }
    seen.set(identity, record);
  }

  const windows = (Array.isArray(perDiem['oconus_mie']) ? perDiem['oconus_mie'] : []).map(
    (window) => window as Record<string, unknown>,
  );
  const inserted: string[] = [];
  const superseded: string[] = [];
  for (const record of seen.values()) {
    const key = record.key.trim();
    const rate = { mie: record.mie, first_last_day: record.first_last_day };
    const window = windows.find(
      (candidate) =>
        candidate['effective_from'] === record.from &&
        (candidate['effective_to'] ?? null) === record.to,
    );
    if (window === undefined) {
      const locations: Record<string, unknown> = {};
      locations[key] = { ...rate, country: record.country };
      const fresh: Record<string, unknown> = { effective_from: record.from, locations };
      if (record.to !== null) fresh['effective_to'] = record.to;
      windows.push(fresh);
      inserted.push(key);
      continue;
    }
    const locations = (window['locations'] ?? {}) as Record<string, unknown>;
    const existingKey = Object.keys(locations).find(
      (name) => foldValueKey(name) === foldValueKey(key),
    );
    if (existingKey === undefined) {
      locations[key] = { ...rate, country: record.country };
      inserted.push(key);
    } else {
      const entry = (locations[existingKey] ?? {}) as Record<string, unknown>;
      locations[existingKey] = { ...entry, mie: rate.mie, first_last_day: rate.first_last_day };
      superseded.push(existingKey);
    }
    window['locations'] = Object.fromEntries(sortedEntries(locations));
  }
  windows.sort((a, b) => {
    const [fromA, fromB] = [textOf(a['effective_from']), textOf(b['effective_from'])];
    if (fromA !== fromB) return fromA < fromB ? -1 : 1;
    const toA =
      a['effective_to'] === undefined || a['effective_to'] === null
        ? '\uFFFF'
        : textOf(a['effective_to']);
    const toB =
      b['effective_to'] === undefined || b['effective_to'] === null
        ? '\uFFFF'
        : textOf(b['effective_to']);
    if (toA !== toB) return toA < toB ? -1 : 1;
    const [firstA] = sortedEntries((a['locations'] ?? {}) as Record<string, unknown>);
    const [firstB] = sortedEntries((b['locations'] ?? {}) as Record<string, unknown>);
    return (firstA ?? '') < (firstB ?? '') ? -1 : 1;
  });
  return { perDiem: { ...perDiem, oconus_mie: windows }, inserted, superseded };
}

/**
 * The manifest's `files` entry for `file`: the source's entry upserted by its url - an entry
 * already naming that url gets its `fetched` moved to the retrieval date, otherwise the entry
 * appends - so a re-drop of the same source is a no-op.
 */
export function upsertManifestEntry(
  manifest: { files: Record<string, { source_url: string; fetched: string }[]> },
  file: string,
  sourceUrl: string,
  fetched: string,
): void {
  if (!isValidDay(fetched)) throw new Error(`not a valid date: ${fetched}`);
  const entries = manifest.files[file] ?? [];
  const existing = entries.find((entry) => entry.source_url === sourceUrl);
  if (existing !== undefined) {
    existing.fetched = fetched;
    return;
  }
  entries.push({ source_url: sourceUrl, fetched });
  manifest.files[file] = entries;
}
