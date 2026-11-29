// The income-kind vocabulary and the work a business does (ADR 0120, issue #1824): the stored
// words of `workspaces.income_kinds` and `entities.payers` that decide which kinds of document a
// place's upload-list line asks for. Owned here, words only and no display copy, because the web
// app's upload list and Report and the worker's export all judge a place's kinds by the same rule.

/** The closed vocabulary, in the order the chips show and the cards follow. The CHECK
 *  `workspaces_income_kinds_vocabulary` (migration 0058, widened for the side business by
 *  20261108010019, issue #1659) admits these and the dormant `k1`, which
 *  no chip offers since a K-1 is handed to the accountant (decision record 0135, issue #1166): a
 *  posted `k1` is refused like any word outside this list, and a stored one is read past. */
export const INCOME_KINDS = [
  'freelance',
  'gig',
  'side_business',
  'long_term_rental',
  'short_term_rental',
] as const;

export type IncomeKind = (typeof INCOME_KINDS)[number];

export function isIncomeKind(value: string): value is IncomeKind {
  return (INCOME_KINDS as readonly string[]).includes(value);
}

/** The work a business card asks about: its question and its payer chips. */
export const BUSINESS_WORK = [
  'freelance',
  'gig',
  'side_business',
] as const satisfies readonly IncomeKind[];

export type BusinessWork = (typeof BUSINESS_WORK)[number];

export function isBusinessWork(kind: IncomeKind): kind is BusinessWork {
  return (BUSINESS_WORK as readonly IncomeKind[]).includes(kind);
}

/** The payer chips a business card offers, by the work it asks about; a payer the person names
 *  with "Another payer" joins them as a picked chip. Platform names are copied as they print. */
export const PAYER_CHIPS = {
  freelance: ['Direct clients', 'Upwork', 'Fiverr', 'Thumbtack', 'Angi'],
  gig: ['Uber', 'Lyft', 'DoorDash', 'Instacart', 'Grubhub'],
  side_business: ['Direct clients', 'Etsy', 'Shopify', 'Square', 'PayPal'],
} as const satisfies Record<BusinessWork, readonly string[]>;

/**
 * The work a business card asks about when the step does not say. For an edit (`payers` given),
 * the first work whose own chips (not freelance's, which every business may name) include a payer
 * the business names; failing that, or for a further card, the first business work the person
 * picked, in the vocabulary's order; freelance failing both.
 */
export function businessWorkOf(
  incomeKinds: readonly IncomeKind[] | null,
  payers: readonly string[] = [],
): BusinessWork {
  const freelance: readonly string[] = PAYER_CHIPS.freelance;
  const named = BUSINESS_WORK.find((work) => {
    const chips: readonly string[] = PAYER_CHIPS[work];
    return payers.some((payer) => chips.includes(payer) && !freelance.includes(payer));
  });
  return (
    named ??
    INCOME_KINDS.filter((kind) => incomeKinds?.includes(kind)).find(isBusinessWork) ??
    'freelance'
  );
}
