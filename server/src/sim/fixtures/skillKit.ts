/*
 * Test kit for skill / status / hook tests: tiny HeroDef builders and a world harness.
 * Hero defs here are fixtures (not game content): each test builds exactly the block it checks.
 */
import type {
  HeroClass,
  HeroDef,
  MapDef,
  PassiveDef,
  SkillAction,
  SkillDef,
  SkillSlot,
  SummonDef,
  Vec2,
} from '@rift/shared';
import type { SimEvent, SimHero } from '../types';
import { World } from '../World';
import { TEST_MAP, tileCenter } from './testMap';

/** Open floor row (row 14), away from both fountains and pillars. */
export const ROW_Y = 14 * 48 + 24;

/**
 * TEST_MAP with the blue fountain moved into the corner (out of reach of row 14 tests) and
 * terrain for hook tests: jungle ',' at row 14 cols 24–27, bush '"' at row 16 cols 20–23.
 */
export const SKILL_MAP: MapDef = {
  ...TEST_MAP,
  id: 'test-skills',
  tiles: TEST_MAP.tiles.map((row, r) => {
    if (r === 14) return row.slice(0, 24) + ',,,,' + row.slice(28);
    if (r === 16) return row.slice(0, 20) + '""""' + row.slice(24);
    return row;
  }),
  bases: { ...TEST_MAP.bases, blue: { ...TEST_MAP.bases.blue, fountain: tileCenter(1, 18) } },
};

export function skill(slot: SkillSlot, actions: readonly SkillAction[], extra: Partial<SkillDef> = {}): SkillDef {
  return {
    id: `t_${slot}`,
    slot,
    name: `Test ${slot}`,
    description: 'test skill',
    maxRank: slot === 3 ? 2 : 4,
    cooldownMs: 5000,
    targeting: 'direction',
    castRange: 1000,
    indicator: { shape: 'self' },
    actions,
    ...extra,
  };
}

export interface DefOptions {
  heroClass?: HeroClass;
  skills?: Partial<Record<SkillSlot, SkillDef>>;
  passive?: Partial<PassiveDef>;
  summons?: readonly SummonDef[];
  ranged?: boolean;
}

export function heroDef(id: string, o: DefOptions = {}): HeroDef {
  const s = (slot: SkillSlot) => o.skills?.[slot] ?? skill(slot, [{ kind: 'self', effects: [] }]);
  return {
    id,
    name: id,
    title: 'fixture',
    world: 'light',
    heroClass: o.heroClass ?? 'fighter',
    difficulty: 'easy',
    spriteSize: 32,
    collisionRadius: 22,
    basicAttack: o.ranged ? { type: 'ranged', windupMs: 100, projectileSpeed: 1500 } : { type: 'melee', windupMs: 100 },
    passive: { id: `${id}_p`, name: 'p', description: 'passive', ...o.passive },
    skills: [s(1), s(2), s(3)],
    ...(o.summons ? { summons: o.summons } : {}),
  };
}

export interface Harness {
  w: World;
  a: SimHero;
  b: SimHero;
  events: SimEvent[];
  /** Steps n ticks, collecting events. */
  run(n: number): SimEvent[];
  /** Queues a cast for hero `h` and steps one tick. */
  cast(h: SimHero, slot: SkillSlot, point: Vec2, targetId?: string): SimEvent[];
}

/**
 * World with hero 'a' (blue, def A) at x=400 and hero 'b' (red, def B or class fighter) at x=700 on ROW_Y.
 * Every skill of 'a' is learned at rank 1 (ult rank 1 too). Both heroes get lots of HP unless `fragile`.
 */
export function harness(defA: HeroDef, defB?: HeroDef, opts: { fragile?: boolean; seed?: number; regen?: boolean } = {}): Harness {
  const defs: Record<string, HeroDef> = { [defA.id]: defA };
  if (defB) defs[defB.id] = defB;
  const w = new World({ map: SKILL_MAP, seed: opts.seed ?? 1, heroDefs: defs });
  const a = w.addHero({ id: 'a', team: 'blue', heroId: defA.id });
  const b = w.addHero({ id: 'b', team: 'red', ...(defB ? { heroId: defB.id } : { heroClass: 'fighter' }) });
  put(a, 400);
  put(b, 700);
  // exact HP checks: no passive regeneration unless a test turns it on (opts.regen)
  if (!opts.regen) {
    a.stats = { ...a.stats, hpRegen: 0 };
    b.stats = { ...b.stats, hpRegen: 0 };
  }
  a.skillRanks = [1, 1, 1];
  if (!opts.fragile) {
    tough(a);
    tough(b);
  }
  const events: SimEvent[] = [];
  const run = (n: number) => {
    const out: SimEvent[] = [];
    for (let i = 0; i < n; i++) {
      w.step();
      out.push(...w.drainEvents());
    }
    events.push(...out);
    return out;
  };
  const cast = (h: SimHero, slot: SkillSlot, point: Vec2, targetId?: string) => {
    w.enqueueCast(h.id, { slot, point, ...(targetId ? { targetId } : {}) });
    return run(1);
  };
  return { w, a, b, events, run, cast };
}

export function put(h: { x: number; y: number }, x: number, y = ROW_Y): void {
  h.x = x;
  h.y = y;
}

/** Huge HP (base stats override), so a test never kills by accident. */
export function tough(h: SimHero): void {
  h.stats = { ...h.stats, maxHp: 1e6 };
  h.hp = 1e6;
}

export function damageTo(events: SimEvent[], targetId: string): number {
  let sum = 0;
  for (const e of events) if (e.type === 'damage' && e.data.targetId === targetId) sum += e.data.amount;
  return sum;
}

export function ofType<K extends SimEvent['type']>(events: SimEvent[], type: K): Extract<SimEvent, { type: K }>[] {
  return events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);
}
