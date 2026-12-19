/** Grace period before a missing lock target counts as gone (interpolation buffers lag a little). */
const GRACE_MS = 400;

/**
 * Detects that the unit the local hero locked onto is no longer in the snapshot (left vision, went into a bush,
 * stealthed, died and was removed). `shouldDrop` returns true once per lost target after the grace period so the
 * scene can send `stopAttack`. Display/input side only; the server also validates its own lock.
 */
export class LockWatch {
  private id = '';
  private missingSince = -1;
  private dropped = '';

  shouldDrop(lockedId: string, visibleIds: ReadonlySet<string>, nowMs: number): boolean {
    if (lockedId === '' || visibleIds.has(lockedId)) {
      this.id = lockedId;
      this.missingSince = -1;
      if (lockedId === '') this.dropped = '';
      return false;
    }
    if (lockedId !== this.id) {
      this.id = lockedId;
      this.missingSince = nowMs;
    } else if (this.missingSince < 0) {
      this.missingSince = nowMs;
    }
    if (lockedId === this.dropped) return false;
    if (nowMs - this.missingSince < GRACE_MS) return false;
    this.dropped = lockedId;
    return true;
  }
}
