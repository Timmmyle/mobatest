/*
 * Copies the Colyseus state (decoded schema, mutated in place by the SDK) into plain objects,
 * so frames can be delayed (lag simulation), buffered and interpolated safely.
 */
import type { StatusType, Team, UnitKind } from '@rift/shared';
import type { EntityView, HeroView, ProjectileView, Snapshot, StatusView, ZoneView } from './types';

export interface ServerFrame {
  timeMs: number;
  tick: number;
  phase: Snapshot['phase'];
  winner: Team | '';
  mapId: string;
  heroes: HeroFrame[];
  units: EntityView[];
  zones: ZoneView[];
  projectiles: ProjectileView[];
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
}
export interface StateLike {
  phase: string;
  timeMs: number;
  tick: number;
  winner: string;
  mapId?: string;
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
  };
}

export function extractFrame(state: StateLike, localSessionId: string): ServerFrame {
  const heroes: HeroFrame[] = [];
  state.heroes?.forEach((h) => {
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
      lastInputSeq: h.lastInputSeq,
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
    }),
  );
  return {
    timeMs: state.timeMs,
    tick: state.tick,
    phase: (['waiting', 'heroSelect', 'playing', 'ended'].includes(state.phase) ? state.phase : 'waiting') as Snapshot['phase'],
    winner: (state.winner || '') as Team | '',
    mapId: state.mapId ?? '',
    heroes,
    units,
    zones,
    projectiles,
  };
}
