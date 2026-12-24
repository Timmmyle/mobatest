/*
 * Copies the Colyseus state (decoded schema, mutated in place by the SDK) into plain objects,
 * so frames can be delayed (lag simulation), buffered and interpolated safely.
 */
import { MAX_LEVEL, XP_TABLE, type StatusType, type Team, type UnitKind } from '@rift/shared';
import type { BuffView, EntityView, HeroView, ProjectileView, RosterEntry, Snapshot, StatusView, ZoneView } from './types';

export interface ServerFrame {
  timeMs: number;
  tick: number;
  phase: Snapshot['phase'];
  winner: Team | '';
  mapId: string;
  hostId?: string;
  practice?: Snapshot['practice'];
  heroes: HeroFrame[];
  units: EntityView[];
  zones: ZoneView[];
  projectiles: ProjectileView[];
  /** Every hero (scoreboard), hidden enemies included (M5). */
  roster?: RosterEntry[];
}

/** Minimal structural view of the schema objects (the client decodes them via reflection). */
interface Iter<T> {
  forEach(cb: (value: T, key: string) => void): void;
}
interface ArrayLike<T> {
  length: number;
  forEach(cb: (value: T) => void): void;
}
interface UnitLike {
  id: string;
  kind: string;
  defId: string;
  team: string;
  x: number;
  y: number;
  facing: number;
  hp: number;
  maxHp: number;
  shield: number;
  dead: boolean;
  statuses?: ArrayLike<{ type: string; endsAt: number }>;
  radius?: number;
  attackingAt?: number;
  invulnerable?: boolean;
  targetId?: string;
  buffs?: ArrayLike<{ type: string; endsAt: number }>;
}
interface HeroLike extends UnitLike {
  sessionId: string;
  name: string;
  level: number;
  xp: number;
  gold: number;
  skillPoints: number;
  skillRanks?: ArrayLike<number>;
  cooldownEnds?: ArrayLike<number>;
  items?: ArrayLike<string>;
  kills: number;
  deaths: number;
  assists: number;
  respawnAt: number;
  lastInputSeq: number;
  connected: boolean;
  moveSpeed?: number;
  attackTargetId?: string;
  heroId?: string;
  castingUntil?: number;
  castingSlot?: number;
  channelUntil?: number;
  isBot?: boolean;
  cs?: number;
  recallStartAt?: number;
  recallEndsAt?: number;
}
interface ProjectileLike {
  id: string;
  ownerId: string;
  team: string;
  x: number;
  y: number;
  angle: number;
  radius: number;
  fx: string;
  skillId?: string;
}
interface ZoneLike {
  id: string;
  ownerId: string;
  team: string;
  skillId: string;
  shape: string;
  x: number;
  y: number;
  radius: number;
  length: number;
  width: number;
  angle: number;
  endsAt: number;
  fx?: string;
  hidden?: boolean;
  armed?: boolean;
}
export interface StateLike {
  phase: string;
  timeMs: number;
  tick: number;
  winner: string;
  mapId?: string;
  hostId?: string;
  practice?: boolean;
  practiceFight?: boolean;
  practiceMinions?: boolean;
  heroes?: Iter<HeroLike>;
  units?: Iter<UnitLike>;
  zones?: Iter<ZoneLike>;
  projectiles?: Iter<ProjectileLike>;
}

/** Hero + ack info for reconciliation (lastInputSeq is not part of HeroView). */
export interface HeroFrame extends HeroView {
  lastInputSeq: number;
}

function toArray<T>(a: ArrayLike<T> | undefined): T[] {
  const out: T[] = [];
  a?.forEach((v) => out.push(v));
  return out;
}

function statuses(u: UnitLike): StatusView[] {
  return toArray(u.statuses).map((s) => ({ type: s.type as StatusType, endsAt: s.endsAt }));
}

function unitView(u: UnitLike): EntityView {
  return {
    id: u.id,
    kind: u.kind as UnitKind,
    defId: u.defId,
    team: (u.team || 'neutral') as Team | 'neutral',
    x: u.x,
    y: u.y,
    facing: u.facing,
    hp: u.hp,
    maxHp: u.maxHp,
    shield: u.shield,
    dead: u.dead,
    statuses: statuses(u),
    radius: u.radius,
    attackingAt: u.attackingAt ?? 0,
    invulnerable: !!u.invulnerable,
    targetId: u.targetId ?? '',
    buffs: toArray(u.buffs).map((b): BuffView => ({ id: b.type, endsAt: b.endsAt })),
  };
}

/** XP bar numbers from the cumulative XP and level (XP_TABLE). */
export function xpProgress(level: number, xp: number): { xpToNext: number; xpLevelStart: number; xpLevelEnd: number } {
  const lv = Math.min(Math.max(Math.floor(level) || 1, 1), MAX_LEVEL);
  const start = XP_TABLE[lv - 1] ?? 0;
  if (lv >= MAX_LEVEL) return { xpToNext: 0, xpLevelStart: start, xpLevelEnd: start };
  const end = XP_TABLE[lv] ?? start;
  return { xpToNext: Math.max(0, end - xp), xpLevelStart: start, xpLevelEnd: end };
}

export function extractFrame(state: StateLike, localSessionId: string): ServerFrame {
  const heroes: HeroFrame[] = [];
  const roster: RosterEntry[] = [];
  state.heroes?.forEach((h) => {
    const visible = Number.isFinite(h.x) && Number.isFinite(h.y);
    roster.push({
      id: h.id,
      sessionId: h.sessionId,
      name: h.name,
      team: h.team as Team,
      heroId: h.heroId ?? '',
      level: h.level,
      kills: h.kills,
      deaths: h.deaths,
      assists: h.assists,
      cs: h.cs ?? 0,
      items: toArray(h.items),
      dead: h.dead,
      respawnAt: h.respawnAt,
      isBot: !!h.isBot,
      connected: h.connected,
      isLocal: h.sessionId === localSessionId,
      visible,
    });
    // Position withheld by the server (enemy in fog / bush / stealth): not visible to this client.
    if (!visible) return;
    const st = statuses(h);
    heroes.push({
      ...unitView(h),
      kind: 'hero',
      sessionId: h.sessionId,
      name: h.name,
      level: h.level,
      xp: h.xp,
      gold: h.gold,
      skillPoints: h.skillPoints,
      skillRanks: toArray(h.skillRanks),
      cooldownEnds: toArray(h.cooldownEnds),
      items: toArray(h.items),
      kills: h.kills,
      deaths: h.deaths,
      assists: h.assists,
      respawnAt: h.respawnAt,
      connected: h.connected,
      isLocal: h.sessionId === localSessionId,
      moveSpeed: h.moveSpeed,
      attackTargetId: h.attackTargetId ?? '',
      heroId: h.heroId ?? '',
      castingUntil: h.castingUntil ?? 0,
      castingSlot: h.castingSlot ?? 0,
      channelUntil: h.channelUntil ?? 0,
      isBot: !!h.isBot,
      cs: h.cs ?? 0,
      recallStartAt: h.recallStartAt ?? 0,
      recallEndsAt: h.recallEndsAt ?? 0,
      stealthed: st.some((s) => s.type === 'stealth'),
      lastInputSeq: h.lastInputSeq,
      ...xpProgress(h.level, h.xp),
    });
  });
  const units: EntityView[] = [];
  state.units?.forEach((u) => units.push(unitView(u)));
  const zones: ZoneView[] = [];
  state.zones?.forEach((z) =>
    zones.push({
      id: z.id,
      ownerId: z.ownerId,
      team: z.team as Team,
      skillId: z.skillId,
      shape: z.shape === 'rect' ? 'rect' : 'circle',
      x: z.x,
      y: z.y,
      radius: z.radius,
      length: z.length,
      width: z.width,
      angle: z.angle,
      endsAt: z.endsAt,
      fx: z.fx ?? '',
      hidden: !!z.hidden,
      armed: !!z.armed,
    }),
  );
  const projectiles: ProjectileView[] = [];
  state.projectiles?.forEach((p) =>
    projectiles.push({
      id: p.id,
      ownerId: p.ownerId,
      team: (p.team || 'neutral') as Team | 'neutral',
      x: p.x,
      y: p.y,
      angle: p.angle,
      radius: p.radius,
      fx: p.fx,
      skillId: p.skillId ?? '',
    }),
  );
  return {
    timeMs: state.timeMs,
    tick: state.tick,
    phase: (['waiting', 'lobby', 'heroSelect', 'playing', 'ended'].includes(state.phase) ? state.phase : 'waiting') as Snapshot['phase'],
    winner: (state.winner || '') as Team | '',
    mapId: state.mapId ?? '',
    hostId: state.hostId ?? '',
    ...(state.practice ? { practice: { fight: !!state.practiceFight, minions: !!state.practiceMinions } } : {}),
    heroes,
    units,
    zones,
    projectiles,
    roster,
  };
}
