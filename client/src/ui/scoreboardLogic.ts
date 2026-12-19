import type { Team } from '@rift/shared';
import type { RosterEntry } from '../net';

export function formatKda(e: Pick<RosterEntry, 'kills' | 'deaths' | 'assists'>): string {
  return `${e.kills}/${e.deaths}/${e.assists}`;
}

/** Name shown in the scoreboard / kill feed: "[BOT] name", or "name (mất kết nối)" for a dropped player. */
export function displayName(e: Pick<RosterEntry, 'name' | 'isBot' | 'connected'>): string {
  if (e.isBot) return `[BOT] ${e.name}`;
  return e.connected ? e.name : `${e.name} (mất kết nối)`;
}

/** Roster split by team, each side in stable id order. */
export function splitTeams(roster: readonly RosterEntry[]): Record<Team, RosterEntry[]> {
  const sorted = [...roster].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { blue: sorted.filter((r) => r.team === 'blue'), red: sorted.filter((r) => r.team === 'red') };
}

/** id -> name/team lookup for the kill feed (covers enemies hidden by fog, unlike Snapshot.heroes). */
export function nameIndex(roster: readonly RosterEntry[]): Map<string, { name: string; team: Team }> {
  const m = new Map<string, { name: string; team: Team }>();
  for (const r of roster) m.set(r.id, { name: r.name, team: r.team });
  return m;
}

/** Row text cells, for the table and the tests. `gold` is '' when unknown (hero not visible). */
export interface ScoreRow {
  id: string;
  name: string;
  heroId: string;
  level: string;
  kda: string;
  cs: string;
  gold: string;
  items: readonly string[];
  dead: boolean;
  isLocal: boolean;
}

export function scoreRow(e: RosterEntry, gold: number | undefined): ScoreRow {
  return {
    id: e.id,
    name: displayName(e),
    heroId: e.heroId,
    level: String(e.level),
    kda: formatKda(e),
    cs: String(e.cs),
    gold: gold === undefined ? '' : String(Math.floor(gold)),
    items: e.items,
    dead: e.dead,
    isLocal: e.isLocal,
  };
}

/** Cheap change detector so the table only re-renders text when something changed. */
export function rowsKey(rows: readonly ScoreRow[]): string {
  return rows.map((r) => `${r.id}|${r.name}|${r.level}|${r.kda}|${r.cs}|${r.gold}|${r.items.join(',')}|${r.dead ? 1 : 0}`).join(';');
}
