/** Recall (B) channel progress 0..1 at match time `now`, or -1 when the hero is not recalling. */
export function recallProgress(startAt: number | undefined, endsAt: number | undefined, now: number): number {
  const s = startAt ?? 0;
  const e = endsAt ?? 0;
  if (e <= 0 || e <= s || now >= e || now < s - 50) return -1;
  return Math.min(1, Math.max(0, (now - s) / (e - s)));
}

/** Recall ended by teleporting home (the hero jumped far) rather than being cancelled where it stood. */
export const RECALL_JUMP_PX = 400;

export function recallCompleted(wasRecalling: boolean, nowRecalling: boolean, jumpedPx: number): boolean {
  return wasRecalling && !nowRecalling && jumpedPx >= RECALL_JUMP_PX;
}
