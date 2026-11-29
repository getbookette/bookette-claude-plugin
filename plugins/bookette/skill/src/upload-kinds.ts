// The closed set of upload-list kinds (issue #1824 option A, design note 43.10): which kind of
// document an upload-list line names, so a line can say found, missing or not on hand per kind.
// One kind is a property of the document, never of its place: every place type's receipts-and-bills
// tag is the one `receipt_or_bill`, because the reader cannot tell a short-term rental's supply
// receipt from a side business's from the page alone. The home office, vehicle and travel lines
// take kinds too, counted by the line a file was picked from (`documents.upload_line`). Owned
// here — not in the web app — because the reader package checks a parsed kind against the set and
// cannot import the app.

import { businessWorkOf, isIncomeKind } from './business-work';
import type { BusinessWork } from './business-work';

/** The ten kinds plus `other`, the only values the reader may name and the columns may store. */
export const UPLOAD_KINDS = [
  'client_1099_or_invoice',
  'platform_summary_or_1099k',
  'mileage_log',
  'rent_statement',
  'lease',
  'mortgage_interest_1098',
  'property_tax_bill',
  'floor_plan',
  'home_rent_or_mortgage_statement',
  'receipt_or_bill',
  'other',
] as const;

export type UploadKind = (typeof UPLOAD_KINDS)[number];

const KINDS: ReadonlySet<string> = new Set(UPLOAD_KINDS);

/**
 * A wire `upload_kind` as the closed set holds it: an exact `UPLOAD_KINDS` value itself, anything
 * else — a misspelling, a key the endpoint left out — folded to `other`. The wire field is a
 * string on purpose (design note 43.10 item 2): `complete()` safeParses the billed answer against
 * the schema it sent, and an enum there would fail the whole chunk on one bad kind.
 */
export function uploadKindOf(value: string): UploadKind {
  return KINDS.has(value) ? (value as UploadKind) : 'other';
}

/**
 * A document's kind (design note 43.10 item 5): the person's pick wins over the reading, and null
 * only while page 1 is unread. A pick stored equal to the read kind still wins, so a later re-read
 * never moves a kind the person chose.
 */
export function documentKindOf(
  pick: UploadKind | null,
  read: UploadKind | null,
): UploadKind | null {
  return pick ?? read;
}

/**
 * The key a line posted under a place that has since been folded into another (`posted` to
 * `stored`, the hint's own rewrite) names now: the place's own line and its home office follow the
 * place; any other key is unchanged. Pure; presign records a picked line by it.
 */
export function foldedLineKey(key: string, posted: string | null, stored: string | null): string {
  if (posted === null || stored === null || posted === stored) return key;
  if (key === posted) return stored;
  if (key === `home-office:${posted}`) return `home-office:${stored}`;
  return key;
}

/** One canonical title per kind, lower-cased for the accountant's fixed sentence (design note
 *  43.10 item 9): the web's upload list keeps each place type's own title for its tags, and this
 *  map is what the Report item and the export's Open items sheet print, so the two builders word
 *  the same fact the same way. */
export const UPLOAD_KIND_TITLES: Record<UploadKind, string> = {
  client_1099_or_invoice: 'client invoices or year-end forms',
  platform_summary_or_1099k: 'platform summaries or year-end tax forms',
  mileage_log: 'a mileage log',
  rent_statement: 'rent statements',
  lease: 'the lease',
  mortgage_interest_1098: 'mortgage interest statements (1098)',
  property_tax_bill: 'property tax bills',
  floor_plan: 'a floor plan',
  home_rent_or_mortgage_statement: 'rent or mortgage statements',
  receipt_or_bill: 'receipts and bills',
  other: 'something else',
};

/** The accountant's fixed sentence for one upload-list line's standing kinds (design note 43.10
 *  item 9): code text only, no person- or model-written word but the line's own name, which each
 *  surface passes through its own display gate first. */
export function missingKindsItemText(lineName: string, kinds: readonly UploadKind[]): string {
  const titles = kinds.map((kind) => UPLOAD_KIND_TITLES[kind]);
  return `About ${lineName}: The person says they do not have: ${titles.join(', ')}.`;
}

/** What an upload-list line is called in the accountant's item: its place's name, the home office
 *  at that place, its vehicle's description, or work travel. The names arrive already gated. */
export function missingKindsLineName(
  line: string,
  placeName: string | null,
  vehicleName: string | null,
): string {
  if (line === 'travel') return 'work travel';
  if (line.startsWith('vehicle:')) return vehicleName ?? 'a vehicle';
  if (line.startsWith('home-office:')) return `the home office at ${placeName ?? 'a place'}`;
  return placeName ?? 'a place';
}

/** Where each folded place went, by `ent_<id>` key (`entities.folded_into`). The import's fold
 *  re-points a place's ledger lines and facts but leaves `documents` as staged, so a reader
 *  follows a document's hint and picked line through this map. */
export type PlaceFolds = ReadonlyMap<string, string>;

/** The fold map of a workspace's places as stored (`id`, `folded_into`). Pure. */
export function placeFoldsOf(
  rows: readonly { readonly id: number; readonly foldedInto: number | null }[],
): Map<string, string> {
  return new Map(
    rows.flatMap((row) =>
      row.foldedInto === null ? [] : [[`ent_${String(row.id)}`, `ent_${String(row.foldedInto)}`]],
    ),
  );
}

/** The live place `placeKey` stands for: the place a fold took it into, followed to the end; a
 *  place no fold took is itself. Pure. */
export function foldedPlaceKey(placeKey: string, folds: PlaceFolds): string {
  let key = placeKey;
  for (let hops = 0; hops < folds.size; hops += 1) {
    const into = folds.get(key);
    if (into === undefined) break;
    key = into;
  }
  return key;
}

const PLACE_LINE = /^(?:home-office:)?(ent_[1-9][0-9]*)$/;

/** The line a picked line counts at now: a place's own line and its home office's follow the
 *  place's fold (`foldedLineKey`), any other line is itself. Pure. */
export function foldedUploadLine(line: string, folds: PlaceFolds): string {
  const place = PLACE_LINE.exec(line)?.[1];
  return place === undefined ? line : foldedLineKey(line, place, foldedPlaceKey(place, folds));
}

/** The upload-list lines a document counts at, the one rule the upload list, the Report and the
 *  export place documents by: the places its ledger lines sit at, else its upload hint's, plus the
 *  line it was picked from (`documents.upload_line`), the hint and the line followed through any
 *  fold (`folds`). Keys arrive formatted (`ent_<id>`). Pure. */
export function kindLinesOf(
  placeKeys: readonly string[],
  hintKey: string | null,
  uploadLine: string | null,
  folds: PlaceFolds,
): string[] {
  const hint = hintKey === null ? null : foldedPlaceKey(hintKey, folds);
  const lines = placeKeys.length > 0 ? [...placeKeys] : hint === null ? [] : [hint];
  const picked = uploadLine === null ? null : foldedUploadLine(uploadLine, folds);
  if (picked !== null && !lines.includes(picked)) lines.push(picked);
  return lines;
}

/** A line's standing "I don't have one" kinds that are still unfound there: a kind a counted
 *  document of that line already holds drops off (the same found-wins rule as the upload list's
 *  tags), and a document of another line drops nothing. Pure. */
export function unfoundKindsOf(
  line: string,
  standing: readonly UploadKind[],
  documents: readonly {
    readonly kind: UploadKind | null;
    readonly lines: readonly string[];
  }[],
): UploadKind[] {
  if (standing.length === 0) return [];
  const found = new Set<UploadKind>();
  for (const document of documents) {
    if (document.kind === null || !document.lines.includes(line)) continue;
    found.add(document.kind);
  }
  return standing.filter((kind) => !found.has(kind));
}

/** The kinds each place type's line takes, kinds only, in the line's own order (issue #1824): the
 *  web's `KIND_DOCUMENTS` lays its titles over these and a spec holds the two equal, so the upload
 *  list, the Report and the export judge a line's kinds by one list. */
export const PLACE_TYPE_KINDS = {
  freelance: ['client_1099_or_invoice', 'receipt_or_bill'],
  gig: ['platform_summary_or_1099k', 'mileage_log', 'receipt_or_bill'],
  side_business: ['platform_summary_or_1099k', 'receipt_or_bill'],
  RENTAL: [
    'rent_statement',
    'lease',
    'mortgage_interest_1098',
    'property_tax_bill',
    'receipt_or_bill',
  ],
  STR_RENTAL: [
    'platform_summary_or_1099k',
    'mortgage_interest_1098',
    'property_tax_bill',
    'receipt_or_bill',
  ],
} as const satisfies Record<BusinessWork | 'RENTAL' | 'STR_RENTAL', readonly UploadKind[]>;

/** The kinds the shared lines take (issue #1824): a home office's, a vehicle's and work travel's.
 *  They count only the documents picked from them (`documents.upload_line`), so a receipt ticks
 *  the one line it was picked from. A gig business already lists its own mileage export, so its
 *  vehicle's line leaves the mileage log out (`vehicleOfGig`). The web's `LINE_KIND_DOCUMENTS`
 *  lays its titles over these, pinned by a spec. */
export const LINE_TYPE_KINDS = {
  homeOffice: ['receipt_or_bill', 'home_rent_or_mortgage_statement', 'floor_plan'],
  vehicle: ['mileage_log', 'receipt_or_bill'],
  vehicleOfGig: ['receipt_or_bill'],
  travel: ['receipt_or_bill'],
} as const satisfies Record<string, readonly UploadKind[]>;

/** What decides the upload list's counted lines and their kinds: the stored words, keyed as the
 *  lines are (`ent_<id>`, `veh_<id>`). The database's `readUploadLineFactsInTx` returns one, and
 *  the web's `UploadListFacts` is one. */
export interface UploadLineFacts {
  /** As stored: a word outside the vocabulary (the dormant `k1`) is read past. */
  readonly incomeKinds: readonly string[] | null;
  readonly places: readonly {
    readonly key: string;
    readonly kind: string;
    readonly payers: readonly string[];
    readonly homeOffice: boolean;
  }[];
  readonly vehicles: readonly { readonly key: string; readonly placeKey: string }[];
  readonly travel: boolean;
}

/** Which kinds list a counted upload-list line takes: a place type's or a shared line's. */
export type UploadLineType = keyof typeof PLACE_TYPE_KINDS | keyof typeof LINE_TYPE_KINDS;

const LINE_KINDS: Record<UploadLineType, readonly UploadKind[]> = {
  ...PLACE_TYPE_KINDS,
  ...LINE_TYPE_KINDS,
};

/** Each counted upload-list line's type, by line key: a business's by the work its payers say
 *  (`businessWorkOf`), a rental's by its kind, a place's home office, each vehicle a place uses
 *  (a gig business's without its mileage log, a shared car with the union of its uses') and work
 *  travel. A line the list does not build (a folded or gone place, a vehicle no live place uses)
 *  is absent. Pure; the upload list lays its
 *  titles over it, and `uploadLineKinds` gives the Report, the export and the writers its kinds. */
export function uploadLineTypes(facts: UploadLineFacts): ReadonlyMap<string, UploadLineType> {
  const types = new Map<string, UploadLineType>();
  const incomeKinds = facts.incomeKinds === null ? null : facts.incomeKinds.filter(isIncomeKind);
  const gigPlaces = new Set<string>();
  for (const place of facts.places) {
    if (place.kind === 'BUSINESS') {
      const work = businessWorkOf(incomeKinds, place.payers);
      types.set(place.key, work);
      if (work === 'gig') gigPlaces.add(place.key);
    } else if (place.kind === 'RENTAL' || place.kind === 'STR_RENTAL') {
      types.set(place.key, place.kind);
    }
  }
  for (const place of facts.places) {
    if (place.homeOffice) types.set(`home-office:${place.key}`, 'homeOffice');
  }
  // A shared car takes the union of its uses' kinds, whatever their order: the mileage log is left
  // off only while every place using it is a gig business.
  const loggedVehicles = new Set(
    facts.vehicles.filter((vehicle) => !gigPlaces.has(vehicle.placeKey)).map(({ key }) => key),
  );
  for (const vehicle of facts.vehicles) {
    types.set(
      `vehicle:${vehicle.key}`,
      loggedVehicles.has(vehicle.key) ? 'vehicle' : 'vehicleOfGig',
    );
  }
  if (facts.travel) types.set('travel', 'travel');
  return types;
}

/** The kinds each counted upload-list line takes now, by line key (`uploadLineTypes`' lists). A
 *  line the list does not build is absent, so a stored "I don't have one" for it prints nowhere. */
export function uploadLineKinds(
  facts: UploadLineFacts,
): ReadonlyMap<string, readonly UploadKind[]> {
  return new Map([...uploadLineTypes(facts)].map(([key, type]) => [key, LINE_KINDS[type]]));
}
