import type { Snapshot } from '../net';

/**
 * Latest snapshot drawn by GameScene. Shared with HudScene and the test hook so that
 * GameNet.snapshot() is called exactly once per render frame.
 */
export const frame: { snap: Snapshot | null } = { snap: null };

/** Fields the engine adds to the net contract (T2.1). Read through these so the code works before and after. */
export interface ProjectileLike {
  id: string;
  ownerId: string;
  team: 'blue' | 'red' | 'neutral';
  x: number;
  y: number;
  angle: number;
  radius: number;
  fx: string;
}

export function projectilesOf(snap: Snapshot): readonly ProjectileLike[] {
  return (snap as { projectiles?: readonly ProjectileLike[] }).projectiles ?? [];
}

export function attackTargetOf(hero: unknown): string {
  return (hero as { attackTargetId?: string } | null)?.attackTargetId ?? '';
}

export function attackingAtOf(e: unknown): number {
  return (e as { attackingAt?: number }).attackingAt ?? -1e9;
}

/** Fields engine adds to HeroView for the skill system (T3.1). Optional so older/fake nets keep working. */
export function heroIdOf(e: { defId: string }): string {
  return (e as { heroId?: string }).heroId || e.defId;
}

export function castingUntilOf(e: unknown): number {
  return (e as { castingUntil?: number }).castingUntil ?? 0;
}

export function channelUntilOf(e: unknown): number {
  return (e as { channelUntil?: number }).channelUntil ?? 0;
}

/** Dev-only net helpers (T3.1). Undefined on production nets. */
export interface DevApi {
  teleport(x: number, y: number): void;
  setLevel(n: number): void;
  resetCooldowns(): void;
}

export function devOf(net: unknown): DevApi | undefined {
  return (net as { dev?: DevApi }).dev;
}

/** Skill the player is aiming right now (hold-to-aim), 0 = none, and the cursor in world px. */
export const aimState = { slot: 0, x: 0, y: 0 };
