// The report's and the workbook's open item for a business's two readings of Schedule C line 4
// (issue #1951): derived by code from the persisted Part III row, never a finding, so no model
// text reaches it. Both surfaces word it from here so the two cannot disagree.

/** The title of the group; the report's group and the workbook's block share it. */
export const COST_OF_GOODS_ITEM_TITLE = 'Cost of goods sold, two readings';

/** The item's sentence for one business: no method and no figure (invariant 5). */
export function costOfGoodsItemSentence(place: string): string {
  return `${place}: line 4 has two readings, the purchases total and, once both inventory figures are recorded, the inventory reading. Both are shown and neither is chosen; which applies is for your accountant.`;
}
