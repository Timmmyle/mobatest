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
