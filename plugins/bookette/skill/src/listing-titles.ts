/**
 * A listing title as a payout statement prints it (decision record 0191): Airbnb's earnings
 * export names a listing by its title in its Listing column ("Juniper A-Frame w/ Hot Tub near the
 * Lake"), not by a number. Which declared rental a title means is the books agent's judgement;
 * these are the anchors code holds it to: a whole printed cell, compared with a declared listing
 * by key.
 */
import { LISTING_PLATFORMS, listingIdLongEnough, listingKey } from './declared-entity';

const PLATFORM_WORDS: ReadonlySet<string> = new Set(LISTING_PLATFORMS.map(listingKey));

/** Whether a key's run is a word that names something: letters, and no platform's name. */
const isNameWord = (run: string): boolean => /\p{L}/u.test(run) && !PLATFORM_WORDS.has(run);

/**
 * A title's runs once a leading platform word is dropped, or null when it is no title. This is
 * the one place a listing is classed: a text whose id reaches the listing floor is an id; one
 * word and a number ("Vrbo 1234", "Booking 1234") is a short id, read by its digits as #1387 reads
 * it; one with no letter run but a platform's ("Airbnb", "1170.00") names no listing; anything
 * else ("Airbnb 2BR", "Unit 3B", "Seaside Cottage") is a title, read whole.
 */
function titleRunsOf(text: string): string[] | null {
  if (listingIdLongEnough(text)) return null;
  const runs = listingKey(text).split(' ');
  const letterRuns = runs.filter((run) => /\p{L}/u.test(run)).length;
  if (runs.some((run) => /^\d+$/.test(run)) && letterRuns <= 1) return null;
  const [first, ...rest] = runs;
  const title = first !== undefined && PLATFORM_WORDS.has(first) && rest.length > 0 ? rest : runs;
  return title.some(isNameWord) ? title : null;
}

/**
 * The comparison key of a text read as a title, or null when it is no title, a leading platform
 * word dropped, so the declared "Airbnb Juniper A-Frame" meets the cell "Juniper A-Frame" its
 * statement prints. A match or register may record any title a cited cell prints whole.
 */
export function titleKeyOf(text: string): string | null {
  return titleRunsOf(text)?.join(' ') ?? null;
}

/**
 * The key of a title that anchors a statement to the rental declaring it, or null: a title of
 * at least two words, each of two or more letters, platform words aside. One word with or without a number or a
 * letter ("Cottage", "Downtown", "2BR", "Unit 3B") is a property type, an area or a unit as often
 * as a listing, so code never books a statement by it, as it never reads a short id as printed.
 */
export function anchorKeyOf(text: string): string | null {
  const runs = titleRunsOf(text);
  const words = runs?.filter((run) => isNameWord(run) && run.length >= 2) ?? [];
  return runs !== null && words.length >= 2 ? runs.join(' ') : null;
}

/** The title keys of a document's printed cells. */
export function printedTitleKeys(cells: readonly string[]): Set<string> {
  const keys = new Set<string>();
  for (const cell of cells) {
    const key = titleKeyOf(cell);
    if (key !== null) keys.add(key);
  }
  return keys;
}

/** Whether a listing is a title one of a document's cells prints whole. */
export function printsTitle(printed: ReadonlySet<string>, listing: string): boolean {
  const key = titleKeyOf(listing);
  return key !== null && printed.has(key);
}

/** Whether a listing is an anchoring title one of a document's cells prints whole. */
export function anchorsTitle(printed: ReadonlySet<string>, listing: string): boolean {
  const key = anchorKeyOf(listing);
  return key !== null && printed.has(key);
}
