// The header facts a schedule asks for beside its figures (issue #1948), shared by the Report and
// the workbook so the two word them alike: the person's own
// recorded answers, worded by code and shown as they stand. Bookette changes no figure for any of
// them but an asset's business-use share, which Abacus applies to that asset's figures (issue
// #1950), and chooses nothing (invariant 5); a gap reads "Not recorded" so the accountant sees what
// to ask the person.

import { formatCents } from './effects';

/** The accounting method words as the Report, the workbook and Account print them. */
export const ACCOUNTING_METHOD_LABELS: Readonly<Record<string, string>> = {
  cash: 'Cash',
  accrual: 'Accrual',
  other: 'Other',
};

/** The Schedule E property types as the Report, the workbook and Account print them; the
 *  short-term rental is the kind's, worded here so the five surfaces say it alike. */
export const PROPERTY_TYPE_LABELS: Readonly<Record<string, string>> = {
  single_family: 'Single family residence',
  multi_family: 'Multi-family residence',
  commercial: 'Commercial',
  land: 'Land',
  royalties: 'Royalties',
  self_rental: 'Self-rental',
  other: 'Other',
};
export const SHORT_TERM_RENTAL_TYPE_LABEL = 'Vacation/short-term rental';

export const NOT_RECORDED = 'Not recorded';

export interface HeaderFactRow {
  readonly label: string;
  readonly value: string;
}

/** The columns a business's header block reads. */
export interface HeaderFactSource {
  readonly schedule: 'C' | 'E' | 'K1';
  readonly kind: string;
  readonly activityCode: string | null;
  readonly accountingMethod: string | null;
  readonly placedInService: string | null;
  readonly made1099Payments: boolean | null;
  readonly filed1099s: boolean | null;
  readonly propertyType: string | null;
  /** A business's home: its own cost, the land's part of it, and the day it was first used. */
  readonly homeCostCents: number | null;
  readonly homeLandValueCents: number | null;
  readonly homeFirstUsedOn: string | null;
}

/** The method as the report words it; a stored word the labels lack is shown as stored. */
export const accountingMethodLabel = (method: string): string =>
  ACCOUNTING_METHOD_LABELS[method] ?? method;

/** The two 1099 questions as every surface words them, Schedule C's lines I and J for a business
 *  and Schedule E's lines A and B once for all rentals: Account's labels and the Report's and
 *  workbook's rows read these, so they cannot drift apart. */
export const HEADER_1099_LABELS = {
  made: 'Made payments that require 1099s',
  filed: 'Filed or will file the required 1099s',
} as const;

const yesNo = (value: boolean | null): string =>
  value === null ? NOT_RECORDED : value ? 'Yes' : 'No';

/** A 1099 pair as the form asks it: whether payments needing 1099s were made, and, only when
 *  they were, whether the 1099s were filed. A business's header and the rentals' once-for-all
 *  block both read it. */
export function payments1099Rows(made: boolean | null, filed: boolean | null): HeaderFactRow[] {
  const rows: HeaderFactRow[] = [{ label: HEADER_1099_LABELS.made, value: yesNo(made) }];
  if (made === true) rows.push({ label: HEADER_1099_LABELS.filed, value: yesNo(filed) });
  return rows;
}

/** The title Schedule E's 1099 pair sits under on the Report and the workbook: one block for all
 *  rentals, since the form asks it once rather than per property. */
export const RENTALS_1099_TITLE = 'All rentals';

/** The home's own facts as rows, only when the person recorded one: the Report's business header
 *  and the workbook word them alike. A blank beside a recorded one reads "Not recorded". */
export function homeBasisRows(
  source: Pick<HeaderFactSource, 'homeCostCents' | 'homeLandValueCents' | 'homeFirstUsedOn'>,
): HeaderFactRow[] {
  if (
    source.homeCostCents === null &&
    source.homeLandValueCents === null &&
    source.homeFirstUsedOn === null
  ) {
    return [];
  }
  const cents = (value: number | null): string =>
    value === null ? NOT_RECORDED : formatCents(value);
  return [
    { label: 'Home cost', value: cents(source.homeCostCents) },
    { label: 'Home land value', value: cents(source.homeLandValueCents) },
    { label: 'Home first used for the business', value: source.homeFirstUsedOn ?? NOT_RECORDED },
  ];
}

/** The line the Report's home office block adds under the readings when a home fact is recorded:
 *  the regular reading leaves the home's own depreciation out, and the inputs held are named
 *  as recorded. No figure is computed from them (invariant 5). */
export function homeBasisSentence(
  source: Pick<HeaderFactSource, 'homeCostCents' | 'homeLandValueCents' | 'homeFirstUsedOn'>,
): string | null {
  const held: string[] = [];
  if (source.homeCostCents !== null)
    held.push(`the home's cost ${formatCents(source.homeCostCents)}`);
  if (source.homeLandValueCents !== null) {
    held.push(`the land's part ${formatCents(source.homeLandValueCents)}`);
  }
  if (source.homeFirstUsedOn !== null)
    held.push(`first used for the business ${source.homeFirstUsedOn}`);
  if (held.length === 0) return null;
  const list =
    held.length === 1
      ? (held[0] ?? '')
      : `${held.slice(0, -1).join(', ')} and ${held[held.length - 1] ?? ''}`;
  return `The regular reading leaves the home's own depreciation out. The person recorded ${list}; Bookette computes nothing from them, and they are for your accountant.`;
}

/** The asset register's sale and business-use facts as the Report and the workbook word them. */
export const businessUseWords = (pct: number | null): string =>
  pct === null ? NOT_RECORDED : `${String(pct)}%`;

export const saleProceedsWords = (cents: number | null): string =>
  cents === null ? NOT_RECORDED : formatCents(cents);

/** Said beside every business-use share: the person's record, which Abacus applies to the
 *  asset's own figures (issue #1950). */
export const BUSINESS_USE_NOTE =
  'recorded by the person; once the asset has a class, its depreciation is figured at this share';

/** An asset's sale and business-use facts on one line, as the Report's register and the workbook
 *  word them: the sale day with the proceeds beside it, then the share. Null when none is
 *  recorded. A sale with no proceeds says so rather than showing a blank. */
export function assetFactsWords(facts: {
  readonly disposedOn: string | null;
  readonly proceedsCents: number | null;
  readonly businessUsePct: number | null;
}): string | null {
  const parts: string[] = [];
  if (facts.disposedOn !== null) {
    parts.push(
      facts.proceedsCents === null
        ? `Sold ${facts.disposedOn}, proceeds not recorded`
        : `Sold ${facts.disposedOn} for ${formatCents(facts.proceedsCents)}`,
    );
  }
  if (facts.businessUsePct !== null) {
    parts.push(`Business use ${String(facts.businessUsePct)}% (${BUSINESS_USE_NOTE})`);
  }
  return parts.length === 0 ? null : parts.join(' · ');
}

/** One read-time open item per sold asset whose proceeds are recorded: the sale day and the
 *  proceeds as the person gave them, with no gain or loss and no treatment (invariant 5). */
export function assetSaleSentence(
  place: string,
  asset: string,
  disposedOn: string,
  proceedsCents: number,
): string {
  return `${place}: the person records ${asset} as sold on ${disposedOn} for ${formatCents(proceedsCents)}. Bookette computes no gain or loss from the sale. Talk with them about it.`;
}

/** One read-time open item per equipment row whose recorded business-use share is at or below the
 *  rules data's `equipment_share_open_item_at_or_below_pct` (`thresholdPct`): both readings stay
 *  shown, at the recorded share, and which methods are available is the accountant's call
 *  (invariant 5). UNVERIFIED: whether the special allowance is open to non-listed equipment at
 *  that share; the sentence says only that the share is at or below it. */
export function equipmentShareSentence(place: string, asset: string, thresholdPct: number): string {
  return `${place}: the person records ${asset} at a business-use share of ${String(thresholdPct)}% or less. Which depreciation methods are available is for your accountant. Both readings are shown at the recorded share, and Bookette chose neither.`;
}

/** The group's title for the item above in the Report's open items and the Open items sheet. */
export function equipmentShareTitle(thresholdPct: number): string {
  return `Equipment with business use of ${String(thresholdPct)}% or less, for your accountant`;
}

/** One open item per recorded equipment share that no asset of its place takes in these books
 *  (`equipment_shares_unmatched`, issue #1950): no reading is scaled by it, and whether the
 *  equipment is listed under other words is the accountant's to take up. */
export function unmatchedShareSentence(place: string, asset: string, firstUsed: string): string {
  return `${place}: the person records a business-use share for ${asset}, first used ${firstUsed}, but these books list no equipment of that description and day, so no reading is scaled by it. Whether the equipment is listed under other words is for your accountant.`;
}

/** The place named in the item above when neither these books nor the workspace hold its name
 *  any more (the place was deleted): never the books' raw key. */
export const UNMATCHED_SHARE_PLACE_GONE = 'A place no longer in your setup';

/** The group's title for the item above in the Report's open items and the Open items sheet. */
export const UNMATCHED_SHARE_TITLE =
  'Business-use shares that match no equipment in these books, for your accountant';

/** The note beside an expensing-or-MACRS row carrying the item: the readings above are at the
 *  recorded share, so this is no limit that is "never applied". */
export function equipmentShareNote(thresholdPct: number): string {
  return `The readings above are at the recorded business-use share, which is ${String(thresholdPct)}% or less; which methods are available is for your accountant.`;
}

/** The group's title in the Report's open items and the workbook's Open items sheet. */
export const ASSET_SALE_TITLE = 'Assets sold, for your accountant';

/** A property's type: a short-term rental's is its kind's, any other the person's recorded one. */
function propertyTypeValue(source: HeaderFactSource): string {
  if (source.kind === 'STR_RENTAL') return SHORT_TERM_RENTAL_TYPE_LABEL;
  return source.propertyType === null
    ? NOT_RECORDED
    : (PROPERTY_TYPE_LABELS[source.propertyType] ?? source.propertyType);
}

/**
 * A place's header block, in the form's own order: a business's accounting method, activity code
 * and 1099 pair, then "Started this year", derived from the placed-in-service day and never asked
 * (left out when no day is recorded); a rental's type. Schedule E asks its 1099 pair once for all
 * rentals, so it is the workspace's and shown in its own block (`payments1099Rows`), never in a
 * property's. A K-1 interest has none.
 */
export function headerFactRows(source: HeaderFactSource, taxYear: number): HeaderFactRow[] {
  if (source.schedule === 'E') {
    return [{ label: 'Property type', value: propertyTypeValue(source) }];
  }
  if (source.schedule !== 'C') return [];
  const rows: HeaderFactRow[] = [
    {
      label: 'Accounting method',
      value:
        source.accountingMethod === null
          ? NOT_RECORDED
          : accountingMethodLabel(source.accountingMethod),
    },
    { label: 'Activity code', value: source.activityCode ?? NOT_RECORDED },
    ...payments1099Rows(source.made1099Payments, source.filed1099s),
    ...homeBasisRows(source),
  ];
  if (source.placedInService !== null) {
    rows.push({
      label: 'Started this year',
      value: source.placedInService.startsWith(`${String(taxYear)}-`) ? 'Yes' : 'No',
    });
  }
  return rows;
}

/** Whether a stored method is one the books do not date by: anything but cash. */
export const isNonCashMethod = (method: string | null): method is string =>
  method !== null && method !== 'cash';

/** The open item's sentence: the person's answer and the books' dating rule, with no choice and
 *  no figure (decision record 0148). */
export function nonCashMethodSentence(place: string, method: string): string {
  return `${place}: the person records the ${accountingMethodLabel(method).toLowerCase()} method for this business. Bookette dates each line by the day the money moved and changes nothing for the method. Talk with them about it.`;
}
