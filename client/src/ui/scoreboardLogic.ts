import type { Team } from '@rift/shared';
import type { RosterEntry } from '../net';

export function formatKda(e: Pick<RosterEntry, 'kills' | 'deaths' | 'assists'>): string {
  return `${e.kills}/${e.deaths}/${e.assists}`;
}

/** Match ranking score: kill +2, assist +1, death −1. */
export function kdaScore(e: Pick<RosterEntry, 'kills' | 'deaths' | 'assists'>): number {
  return e.kills * 2 + e.assists - e.deaths;
}

/** Best first: score, then kills, then fewer deaths, then id (stable). */
export function byScore(a: RosterEntry, b: RosterEntry): number {
  return kdaScore(b) - kdaScore(a) || b.kills - a.kills || a.deaths - b.deaths || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function topOf(roster: readonly RosterEntry[], team: Team, n: number): RosterEntry[] {
  return roster.filter((r) => r.team === team).sort(byScore).slice(0, n);
}

/** Hero id → place in the whole match (1 = best). */
export function matchRanks(roster: readonly RosterEntry[]): Map<string, number> {
  return new Map([...roster].sort(byScore).map((r, i) => [r.id, i + 1]));
}

/** Name shown in the scoreboard / kill feed: "[BOT] name", or "name (mất kết nối)" for a dropped player. */
export function displayName(e: Pick<RosterEntry, 'name' | 'isBot' | 'connected'>): string {
  if (e.isBot) return `[BOT] ${e.name}`;
  return e.connected ? e.name : `${e.name} (mất kết nối)`;
}

/** Roster split by team, each side best score first. */
export function splitTeams(roster: readonly RosterEntry[]): Record<Team, RosterEntry[]> {
  const sorted = [...roster].sort(byScore);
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
  score: string;
  /** Place in the whole match, 1 = best. */
  rank: string;
  cs: string;
  gold: string;
  items: readonly string[];
  dead: boolean;
  isLocal: boolean;
}

export function scoreRow(e: RosterEntry, gold: number | undefined, rank = 0): ScoreRow {
  return {
    id: e.id,
    name: displayName(e),
    heroId: e.heroId,
    level: String(e.level),
    kda: formatKda(e),
    score: String(kdaScore(e)),
    rank: rank > 0 ? String(rank) : '',
    cs: String(e.cs),
    gold: gold === undefined ? '' : String(Math.floor(gold)),
    items: e.items,
    dead: e.dead,
    isLocal: e.isLocal,
  };
}

/** Cheap change detector so the table only re-renders text when something changed. */
export function rowsKey(rows: readonly ScoreRow[]): string {
  return rows.map((r) => `${r.id}|${r.name}|${r.level}|${r.kda}|${r.rank}|${r.cs}|${r.gold}|${r.items.join(',')}|${r.dead ? 1 : 0}`).join(';');
}
