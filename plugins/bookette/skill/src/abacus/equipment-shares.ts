// The person's recorded equipment shares that name no asset of the run (issue #1950). A share is
// keyed by the found asset's description and first-use day, and each run re-reads the documents,
// so a run that words the equipment differently, or no longer finds it, leaves the share on
// nothing and both readings unscaled. That is no error — a deleted document can take the asset
// away — so the books list each such share for the accountant, with no figure and no method.
import type { EquipmentShare, FoundEquipmentTest } from '../profile-facts';
import { asArray, text, type Json } from './values';

/** One recorded share no asset of its place takes: the place's key and the share's pair. */
export interface UnmatchedEquipmentShare {
  readonly entity: string;
  readonly asset: string;
  readonly placed_in_service: string;
}

/**
 * Each place's recorded shares that no asset of the place takes, as the overlay matches them
 * (`recordedEquipmentShareOf`: description, day and the equipment test), walked from the recorded
 * lists in their order, so a place the run left out of its profile, or keyed otherwise, lists
 * every share it holds.
 */
export function unmatchedEquipmentShares(
  entities: readonly Json[],
  lists: ReadonlyMap<string, readonly EquipmentShare[]>,
  isEquipment: FoundEquipmentTest,
): UnmatchedEquipmentShare[] {
  const unmatched: UnmatchedEquipmentShare[] = [];
  for (const [key, shares] of lists) {
    const entity = entities.find((candidate) => text(candidate.key) === key);
    const assets = asArray(entity?.assets).filter(
      (asset): asset is Json =>
        typeof asset === 'object' && asset !== null && !Array.isArray(asset),
    );
    for (const share of shares) {
      const taken = assets.some(
        (asset) =>
          isEquipment(asset) &&
          asset.description === share.asset &&
          asset.placed_in_service === share.placed_in_service,
      );
      if (!taken) {
        unmatched.push({
          entity: key,
          asset: share.asset,
          placed_in_service: share.placed_in_service,
        });
      }
    }
  }
  return unmatched;
}
