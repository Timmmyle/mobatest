import { HEROES, type SkillAction } from '@rift/shared';

/** skillId -> fx name of its projectile action (snapshot projectiles carry the skill id, not the fx name). */
const PROJECTILE_FX = new Map<string, string>();
for (const hero of Object.values(HEROES)) {
  for (const s of hero.skills) {
    for (const a of s.actions as readonly SkillAction[]) {
      if (a.kind === 'projectile' && a.fx) PROJECTILE_FX.set(s.id, a.fx);
    }
  }
}

/** Visual name of a projectile: the skill's declared fx, or the raw fx (basic attacks, minions, towers). */
export function projectileFxName(fx: string): string {
  return PROJECTILE_FX.get(fx) ?? fx;
}

/** Data-driven "stone shell": a shield together with a slow status (Hóa đá) shows a rock skin. Display only. */
export function hasStoneSkin(e: { shield: number; statuses: readonly { type: string; endsAt: number }[] }, timeMs: number): boolean {
  return e.shield > 0 && e.statuses.some((s) => s.type === 'slow' && s.endsAt > timeMs);
}

/**
 * Visibility of a hero sprite given the ids present this frame and those seen last frame.
 * `appeared` / `vanished` drive the smoke puff (vanished ones are enemies that went stealth or out of sight).
 */
export function diffVisible(prev: ReadonlySet<string>, now: ReadonlySet<string>): { appeared: string[]; vanished: string[] } {
  const appeared: string[] = [];
  const vanished: string[] = [];
  for (const id of now) if (!prev.has(id)) appeared.push(id);
  for (const id of prev) if (!now.has(id)) vanished.push(id);
  return { appeared, vanished };
}

/** Attack lock is only meaningful while the locked unit is still visible to this client. */
export function visibleLock(lockedId: string, visibleIds: ReadonlySet<string>): string {
  return lockedId !== '' && visibleIds.has(lockedId) ? lockedId : '';
}
