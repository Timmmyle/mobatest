import { HEROES, type SkillAction } from '@rift/shared';

/** skillId -> fx name of its projectile action (snapshot projectiles carry the skill id, not the fx name). */
const PROJECTILE_FX = new Map<string, string>();
/** Finds projectile actions at any depth (channel onTick, onEnd, onArrive, hooks...) so nested shots map too. */
function collectProjectiles(node: unknown, skillId: string, depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 8) return;
  if (Array.isArray(node)) {
    for (const n of node) collectProjectiles(n, skillId, depth + 1);
    return;
  }
  const a = node as { kind?: string; fx?: string };
  if (a.kind === 'projectile' && a.fx && !PROJECTILE_FX.has(skillId)) PROJECTILE_FX.set(skillId, a.fx);
  for (const v of Object.values(node)) collectProjectiles(v, skillId, depth + 1);
}
for (const hero of Object.values(HEROES)) for (const sk of hero.skills) collectProjectiles(sk.actions as readonly SkillAction[], sk.id);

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
