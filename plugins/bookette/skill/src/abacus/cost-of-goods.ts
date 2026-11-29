/**
 * Cost of goods sold (Schedule C Part III, issue #1951): two readings of line 4, shown side by
 * side and never chosen (invariant 5; decision record 0011). Reading B is the purchases total,
 * the booked lines 36 to 39 summed with no inventory; reading A adds the person's opening
 * inventory and takes off their closing inventory, and is computed only when both figures are
 * recorded. Whether a business keeps inventory is the accountant's call, so neither reading
 * is a total: the booked lines count in the expense totals as any booked line does, and the
 * block is a register beside them, as the expensing-or-MACRS comparison is. Line 4 is never booked.
 */
import { addCents, fmtCents } from '../money';
import type { Book } from './schedules';
import { asArray, asObject, strOrNull, type Json } from './values';

/** The Part III purchase lines the rules data groups for a schedule, in the rules file's order. */
export function costOfGoodsLinesOf(scheduleLines: Json, schedule: string | null): string[] {
  const group = asObject(asObject(scheduleLines.cost_of_goods)[schedule ?? '']);
  return asArray(group.lines).map(String);
}

/** The line the group's cost of goods flows to (Schedule C line 4), or null for a schedule without one. */
export function costOfGoodsComputedLineOf(
  scheduleLines: Json,
  schedule: string | null,
): string | null {
  const group = asObject(asObject(scheduleLines.cost_of_goods)[schedule ?? '']);
  return strOrNull(group.computed_line);
}

/** An inventory fact the profile carries: a non-negative whole number of cents, else not recorded. */
export function inventoryCentsOf(value: unknown): bigint | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? BigInt(value)
    : null;
}

export type InventoryMissing = 'opening_inventory' | 'closing_inventory';

export interface CostOfGoods {
  readonly line: string;
  readonly lines: readonly { line: string; label: string; total: bigint }[];
  /** Reading B: the purchases total, lines 36 to 39 summed. */
  readonly linesTotal: bigint;
  readonly opening: bigint | null;
  readonly closing: bigint | null;
  /** Reading A; null while either inventory fact is missing. */
  readonly withInventory: bigint | null;
  readonly missing: readonly InventoryMissing[];
}

/**
 * The book's cost of goods, or null when its schedule has no group or it has neither a booked
 * line in the group nor an inventory fact (nothing to show).
 */
export function costOfGoodsOf(book: Book, scheduleLines: Json): CostOfGoods | null {
  const schedule = strOrNull(book.schedule);
  const group = costOfGoodsLinesOf(scheduleLines, schedule);
  const line = costOfGoodsComputedLineOf(scheduleLines, schedule);
  if (line === null || group.length === 0) return null;
  const lines = group.flatMap((code) => {
    const slot = book.lines.get(code);
    return slot === undefined ? [] : [{ line: code, label: slot.label, total: slot.total }];
  });
  const { openingInventory: opening, closingInventory: closing } = book;
  if (lines.length === 0 && opening === null && closing === null) return null;
  const linesTotal = lines.reduce((sum, entry) => addCents(sum, entry.total), 0n);
  const missing: InventoryMissing[] = [];
  if (opening === null) missing.push('opening_inventory');
  if (closing === null) missing.push('closing_inventory');
  const withInventory =
    opening === null || closing === null ? null : opening + linesTotal - closing;
  return { line, lines, linesTotal, opening, closing, withInventory, missing };
}

const MISSING_WORDS: Record<InventoryMissing, string> = {
  opening_inventory: 'inventory at the beginning of the year is not recorded',
  closing_inventory: 'inventory at the end of the year is not recorded',
};

/** One row of the register's shape; the entity report carries the same object. */
export function costOfGoodsRow(figures: CostOfGoods): Json {
  const steps =
    figures.withInventory === null
      ? []
      : [
          `Inventory at beginning of year ${fmtCents(figures.opening ?? 0n)}`,
          ...figures.lines.map((entry) => `Plus line ${entry.line} ${fmtCents(entry.total)}`),
          `Less inventory at end of year ${fmtCents(figures.closing ?? 0n)}`,
          `Cost of goods sold with inventory ${fmtCents(figures.withInventory)}`,
        ];
  return {
    line: figures.line,
    label: 'Cost of goods sold',
    lines: figures.lines.map((entry) => ({
      line: entry.line,
      label: entry.label,
      total: fmtCents(entry.total),
      total_cents: Number(entry.total),
    })),
    purchases_total: fmtCents(figures.linesTotal),
    purchases_total_cents: Number(figures.linesTotal),
    opening_inventory_cents: figures.opening === null ? null : Number(figures.opening),
    closing_inventory_cents: figures.closing === null ? null : Number(figures.closing),
    with_inventory: figures.withInventory === null ? null : fmtCents(figures.withInventory),
    with_inventory_cents: figures.withInventory === null ? null : Number(figures.withInventory),
    missing: figures.missing.map((reason) => MISSING_WORDS[reason]),
    steps,
  };
}

/** The register: one row per Schedule C book with something to show, in the profile's order. */
export function costOfGoodsRows(books: ReadonlyMap<string, Book>, scheduleLines: Json): Json[] {
  const rows: Json[] = [];
  for (const book of books.values()) {
    const figures = costOfGoodsOf(book, scheduleLines);
    if (figures === null) continue;
    rows.push({
      entity: book.key,
      entity_name: book.name,
      schedule: book.schedule,
      ...costOfGoodsRow(figures),
    });
  }
  return rows;
}
