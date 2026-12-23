import type { DeathEvent, Team } from '@rift/shared';

/** One hero kill as shown at the top centre of the screen (same size for both teams). */
export interface KillNotice {
  killer: string;
  killerTeam: Team | null;
  victim: string;
  victimTeam: Team | null;
  /** 'DOUBLE KILL', 'MÁU ĐẦU TIÊN'... or '' for a plain kill. */
  title: string;
}

const MULTI = ['', '', 'DOUBLE KILL!', 'TRIPLE KILL!', 'QUADRA KILL!', 'PENTA KILL!'];

export function multiKillTitle(n: number): string {
  return MULTI[Math.min(n, MULTI.length - 1)] ?? '';
}

export function killNotice(ev: DeathEvent, nameOf: (id: string | undefined) => { label: string; team: Team | null }): KillNotice {
  const k = nameOf(ev.killerId);
  const v = nameOf(ev.unitId);
  return {
    killer: k.label, killerTeam: k.team, victim: v.label, victimTeam: v.team,
    title: multiKillTitle(ev.multiKill ?? 0) || (ev.firstBlood ? 'MÁU ĐẦU TIÊN!' : ''),
  };
}

/** How long a notice stays: shorter while others wait, so a team fight does not lag behind. */
export function noticeMs(waiting: number, big: boolean): number {
  if (waiting >= 3) return 900;
  if (waiting >= 1) return big ? 1500 : 1200;
  return big ? 3000 : 2500;
}
