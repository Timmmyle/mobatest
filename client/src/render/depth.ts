/** Depth layers. Tall objects sort by foot Y; everything else uses fixed layers. */
export const DEPTH_FLOOR = 0;
/** Flat things on the ground (shadows, team rings, lock marks, zones). */
export const DEPTH_GROUND = 5;
/** Tall objects: depth = DEPTH_TALL + foot y (world px). */
export const DEPTH_TALL = 10;
/** Hero silhouette seen through tall objects, hp bars and names. */
export const DEPTH_OVERLAY = 100000;
/** Floating damage numbers. */
export const DEPTH_FLOAT = 200000;

export function tallDepth(footY: number): number {
  return DEPTH_TALL + footY;
}
