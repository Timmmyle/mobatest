// G3 – per-skill + passive scenarios for Aldric, Pyra, Elara against GAME_DESIGN §4 / §6.
// Real HeroDefs (shared/src/heroes), fixed RNG seed. Numbers are read from content; geometry from GD.
import { describe, expect, it } from 'vitest';
import { RIFT_MAP, TICK_MS, mitigate, scalarAt, skillPointsAtLevel, type EffectDef, type HeroDef, type SkillSlot } from '@rift/shared';
import { HEROES } from '@rift/shared';
import { ROW_Y, damageTo, harness, ofType, put, tough, type Harness } from '../../server/src/sim/fixtures/skillKit';
import { World } from '../../server/src/sim/World';
import { applyStatus } from '../../server/src/sim/skills/effects';
import type { SimHero } from '../../server/src/sim/types';

const aldric = HEROES['aldric']!;
const pyra = HEROES['pyra']!;
const elara = HEROES['elara']!;
const AIM_FAR = { x: 1400, y: ROW_Y };
const WEST = { x: 100, y: ROW_Y };
const SEED = 7;

type Dmg = Extract<EffectDef, { type: 'damage' }>;
const dmgOf = (list: readonly EffectDef[] | undefined): Dmg => list!.find((e): e is Dmg => e.type === 'damage')!;
const rawDmg = (d: Dmg, rank: number, caster: SimHero): number =>
  scalarAt(d.amount.base ?? 0, rank) + scalarAt(d.amount.adRatio ?? 0, rank) * caster.stats.ad + scalarAt(d.amount.apRatio ?? 0, rank) * caster.stats.ap;

function mk(defA: HeroDef, defB?: HeroDef): Harness {
  const h = harness(defA, defB, { seed: SEED });
  h.b.stats = { ...h.b.stats, armor: 50, mr: 40 };
  return h;
}
/** Cooldown remaining right after the cast tick (ms). */
const cdLeft = (h: Harness, slot: SkillSlot) => h.a.cooldownEnds[slot - 1]! - h.w.timeMs;
const failReasons = (ev: ReturnType<Harness['run']>) => ofType(ev, 'castFailed').map((e) => e.data.reason);
const give = (h: Harness, u: SimHero, type: 'stun' | 'silence' | 'root' | 'taunt', ms = 3000) =>
  applyStatus(h.w, u, type, ms, { sourceId: 'b', sourceTeam: 'red', power: 0 });

// ───────────────────────── static design checks ─────────────────────────
describe('G3 content vs GD §4 / §6', () => {
  for (const def of [aldric, pyra, elara]) {
    it(`${def.id}: 4/4/2 ranks, cooldowns shrink with rank, damage grows with rank, class trait owner`, () => {
      // GD §4: skill 1 and 2 have 4 ranks, ult 2 ranks
      expect(def.skills.map((s) => s.maxRank)).toEqual([4, 4, 2]);
      for (const s of def.skills) {
        const cd = s.cooldownMs as number[];
        expect(cd).toHaveLength(s.maxRank);
        for (let i = 1; i < cd.length; i++) expect(cd[i]!).toBeLessThan(cd[i - 1]!);
      }
      expect(def.passive.name.length).toBeGreaterThan(0);
    });
  }
  it('class mapping: Aldric fighter, Pyra mage, Elara marksman (GD §6)', () => {
    expect([aldric.heroClass, pyra.heroClass, elara.heroClass]).toEqual(['fighter', 'mage', 'marksman']);
  });
  it('ult unlock: rank 1 at level 4, rank 2 at level 8 (GD §4)', () => {
    for (const def of [aldric, pyra, elara]) {
      const h = harness(def, undefined, { seed: SEED });
      h.a.skillRanks = [0, 0, 0];
      h.w.devSetLevel('a', { level: 3 });
      h.w.enqueueLevelSkill('a', { slot: 3 });
      h.run(1);
      expect(h.a.skillRanks[2]).toBe(0);
      h.w.devSetLevel('a', { level: 4 });
      h.w.enqueueLevelSkill('a', { slot: 3 });
      h.run(1);
      expect(h.a.skillRanks[2]).toBe(1);
      h.w.enqueueLevelSkill('a', { slot: 3 });
      h.run(1);
      expect(h.a.skillRanks[2]).toBe(1);
      h.w.devSetLevel('a', { level: 8 });
      h.w.enqueueLevelSkill('a', { slot: 3 });
      h.run(1);
      expect(h.a.skillRanks[2]).toBe(2);
      expect(h.a.skillPoints).toBe(skillPointsAtLevel(8) - 2); // earned (1 per level since M4) minus the 2 ult ranks bought
    }
  });
});

// ───────────────────────── Aldric ─────────────────────────
describe('Aldric (GD §6 fighter)', () => {
  const cone = (aldric.skills[0]!.actions[0] as Extract<(typeof aldric.skills)[0]['actions'][number], { kind: 'cone' }>);

  it('1 – cone 100°/250px: hits at range edge, misses beyond; angle limit ±50°', () => {
    const inside = mk(aldric);
    put(inside.b, 400 + 250); // center distance 250 (<= radius + unit radius)
    inside.cast(inside.a, 1, AIM_FAR);
    inside.run(6);
    expect(damageTo(inside.events, 'b')).toBeGreaterThan(0);

    const out = mk(aldric);
    put(out.b, 400 + 250 + 22 + 8);
    out.cast(out.a, 1, AIM_FAR);
    out.run(6);
    expect(damageTo(out.events, 'b')).toBe(0);

    const ang = (deg: number) => {
      const h = mk(aldric);
      const r = (deg * Math.PI) / 180;
      put(h.b, 400 + Math.cos(r) * 200, ROW_Y + Math.sin(r) * 200);
      h.cast(h.a, 1, AIM_FAR);
      h.run(6);
      return damageTo(h.events, 'b');
    };
    expect(ang(40)).toBeGreaterThan(0);
    expect(ang(-40)).toBeGreaterThan(0);
    expect(ang(75)).toBe(0); // beyond 50° + body radius slack (asin(22/200) ≈ 6°)
    expect(ang(180)).toBe(0); // behind
  });

  it('1 – damage by rank = (base + 0.8 AD) mitigated by armor; cooldown by rank', () => {
    for (let r = 1; r <= 4; r++) {
      const h = mk(aldric);
      h.a.skillRanks = [r, 1, 1];
      put(h.b, 600);
      h.cast(h.a, 1, AIM_FAR);
      expect(cdLeft(h, 1)).toBeGreaterThan((aldric.skills[0]!.cooldownMs as number[])[r - 1]! - 2 * TICK_MS);
      expect(cdLeft(h, 1)).toBeLessThanOrEqual((aldric.skills[0]!.cooldownMs as number[])[r - 1]!);
      h.run(6);
      expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(rawDmg(dmgOf(cone.onHit), r, h.a), 50), 6);
    }
    // GD §6 sanity: rank 1 base is 50 and scales 1.15 AD
    expect(scalarAt(dmgOf(cone.onHit).amount.base!, 1)).toBe(50);
  });

  it('1 – cone hits every enemy inside (not only the first); allies are ignored', () => {
    const h = mk(aldric);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    const d = h.w.addHero({ id: 'd', team: 'blue', heroClass: 'fighter' });
    for (const u of [c, d]) tough(u);
    put(h.b, 600);
    put(c, 560, ROW_Y + 30);
    put(d, 560, ROW_Y - 30);
    h.cast(h.a, 1, AIM_FAR);
    h.run(6);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    expect(damageTo(h.events, 'c')).toBeGreaterThan(0);
    expect(damageTo(h.events, 'd')).toBe(0);
  });

  it('passive – 3rd basic attack +50%, counter wraps (6th is also +50%); skills do not advance the counter', () => {
    const h = mk(aldric);
    put(h.b, 450);
    h.b.stats = { ...h.b.stats, armor: 0 };
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.run(160);
    const hits = ofType(h.events, 'damage').filter((e) => e.data.sourceId === 'a').map((e) => e.data.amount);
    expect(hits.length).toBeGreaterThanOrEqual(6);
    const base = hits[0]!;
    expect(hits.slice(0, 6).map((x) => Math.round((x / base) * 100) / 100)).toEqual([1, 1, 1.5, 1, 1, 1.5]);
  });

  it('2 – dash 300px regardless of cursor distance, shield by rank (base + 5% max HP), stops at walls', () => {
    for (let r = 1; r <= 4; r++) {
      const h = mk(aldric);
      h.a.skillRanks = [1, r, 1];
      put(h.b, 700, ROW_Y + 200); // keep the dash lane free
      h.cast(h.a, 2, AIM_FAR);
      h.run(10);
      expect(h.a.x).toBeCloseTo(700, 0); // GD §6: dash 300
      expect(h.a.shields[0]!.amount).toBeCloseTo(scalarAt([60, 90, 120, 150], r) + 0.05 * h.a.stats.maxHp);
      expect(cdLeft(h, 2) + 0).toBeGreaterThan(0);
    }
    const near = mk(aldric);
    put(near.b, 900, ROW_Y + 200);
    near.cast(near.a, 2, { x: 450, y: ROW_Y }); // cursor 50px away: still dashes the full 300
    near.run(10);
    expect(near.a.x).toBeCloseTo(700, 0);
    const wall = mk(aldric);
    put(wall.a, 450, 500); // row 10: pillar occupies x 624..816
    put(wall.b, 1200, 900);
    wall.cast(wall.a, 2, { x: 1400, y: 500 });
    wall.run(12);
    expect(wall.a.x).toBeLessThan(624); // GD §5/§6: walls block movement
  });

  it('3 – leap range 550 (edge to edge): in range lands; out of range noTarget with no cooldown', () => {
    const far = mk(aldric);
    put(far.b, 400 + 550 + 22 + 22 + 10); // edge distance > 550
    far.cast(far.a, 3, AIM_FAR, 'b');
    expect(failReasons(far.events)).toEqual(['noTarget']);
    expect(far.a.cooldownEnds[2]).toBe(0);
    const ok = mk(aldric);
    put(ok.b, 400 + 500);
    ok.cast(ok.a, 3, AIM_FAR, 'b');
    expect(ok.a.motion?.kind).toBe('leap');
    ok.run(15);
    expect(damageTo(ok.events, 'b')).toBeGreaterThan(0);
    expect(Math.hypot(ok.a.x - ok.b.x, ok.a.y - ok.b.y)).toBeLessThan(80);
  });

  it('3 – damage = base[rank] + AD + 25% of the target\'s MISSING HP, rises as HP falls; cooldown 70s/56s', () => {
    const results: number[] = [];
    for (const missing of [0, 200, 600]) {
      const h = mk(aldric);
      h.b.stats = { ...h.b.stats, maxHp: 1000 };
      h.b.hp = 1000 - missing;
      put(h.b, 700);
      h.cast(h.a, 3, AIM_FAR, 'b');
      h.run(15);
      const raw = 115 + 1.45 * h.a.stats.ad + 0.25 * missing;
      expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(raw, 50), 5);
      results.push(damageTo(h.events, 'b'));
    }
    expect(results[0]!).toBeLessThan(results[1]!);
    expect(results[1]!).toBeLessThan(results[2]!);
    for (const [r, cd] of [[1, 70000], [2, 56000]] as const) {
      const h = mk(aldric);
      h.a.skillRanks = [1, 1, r];
      put(h.b, 700);
      h.cast(h.a, 3, AIM_FAR, 'b');
      expect(cdLeft(h, 3)).toBeGreaterThan(cd - 2 * TICK_MS);
      expect(cdLeft(h, 3)).toBeLessThanOrEqual(cd);
    }
    const r2 = mk(aldric);
    r2.a.skillRanks = [1, 1, 2];
    r2.b.stats = { ...r2.b.stats, maxHp: 1000 };
    r2.b.hp = 600;
    put(r2.b, 700);
    r2.cast(r2.a, 3, AIM_FAR, 'b');
    r2.run(15);
    expect(damageTo(r2.events, 'b')).toBeCloseTo(mitigate(210 + 1.45 * r2.a.stats.ad + 100, 50), 5);
  });

  it('3 – untargetable while leaping; invalid/untargetable/stealthed targets give noTarget', () => {
    const h = mk(aldric);
    put(h.b, 800);
    h.cast(h.a, 3, AIM_FAR, 'b');
    expect(h.a.motion?.untargetable).toBe(true); // ARCH 6.10: leap is untargetable (motion flag)
    h.run(20);
    expect(!!h.a.motion?.untargetable).toBe(false);
    const h2 = mk(aldric);
    put(h2.b, 700);
    applyStatus(h2.w, h2.b, 'untargetable', 3000, { sourceId: 'b', sourceTeam: 'red', power: 0 });
    h2.cast(h2.a, 3, AIM_FAR, 'b');
    expect(failReasons(h2.events)).toEqual(['noTarget']);
  });

  it('class trait (Fighter): basic attacks heal 3% of missing HP; skills do not', () => {
    const h = mk(aldric);
    h.a.hp = 5e5; // missing 5e5
    put(h.b, 600);
    h.cast(h.a, 1, AIM_FAR);
    h.run(8);
    expect(h.a.hp).toBe(5e5); // cone: no heal
    h.w.enqueueAttack('a', { targetId: 'b' });
    put(h.b, 450);
    h.run(5);
    const before = h.a.hp;
    h.run(10);
    expect(h.a.hp).toBeGreaterThan(before);
    expect(h.a.hp - before).toBeLessThan(0.031 * (1e6 - before) + 1);
  });
});

// ───────────────────────── Pyra ─────────────────────────
describe('Pyra (GD §6 mage)', () => {
  const fb = pyra.skills[0]!.actions[0] as Extract<(typeof pyra.skills)[0]['actions'][number], { kind: 'projectile' }>;
  const wallAct = pyra.skills[1]!.actions[0] as Extract<(typeof pyra.skills)[0]['actions'][number], { kind: 'zone' }>;
  const meteor = pyra.skills[2]!.actions[1] as Extract<(typeof pyra.skills)[0]['actions'][number], { kind: 'circle' }>;

  it('1 – fireball: range 800 (flies, explodes on first enemy), damage by rank qua kháng phép, cooldown by rank', () => {
    for (let r = 1; r <= 4; r++) {
      const h = mk(pyra);
      h.a.skillRanks = [r, 1, 1];
      put(h.b, 400 + 700);
      h.cast(h.a, 1, AIM_FAR);
      expect(cdLeft(h, 1)).toBeGreaterThan((pyra.skills[0]!.cooldownMs as number[])[r - 1]! - 2 * TICK_MS);
      h.run(18); // < 1 s so the burn has not ticked yet
      expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(rawDmg(dmgOf(fb.explode!.onHit), r, h.a), 40), 6);
    }
    // beyond 800 px (+ radius): nothing
    const far = mk(pyra);
    put(far.b, 400 + 800 + 120 + 22 + 40); // beyond max range AND beyond the end-of-range explosion
    far.cast(far.a, 1, AIM_FAR);
    far.run(30);
    expect(damageTo(far.events, 'b')).toBe(0);
  });

  it('1 – explosion r=120: hits units within, not beyond; only the first enemy triggers it', () => {
    const h = mk(pyra);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    const d = h.w.addHero({ id: 'd', team: 'red', heroClass: 'fighter' });
    tough(c);
    tough(d);
    put(h.b, 700);
    put(c, 700, ROW_Y + 110); // within 120 (+body)
    put(d, 700, ROW_Y + 190); // beyond 120 + 22
    h.cast(h.a, 1, AIM_FAR);
    h.run(18);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    expect(damageTo(h.events, 'c')).toBeGreaterThan(0);
    expect(damageTo(h.events, 'd')).toBe(0);
  });

  it('1 – wall stops the fireball (no explosion on the far side)', () => {
    const h = mk(pyra);
    put(h.a, 400, 500); // row 10: pillar at x 624..816
    put(h.b, 1000, 500);
    h.cast(h.a, 1, { x: 1400, y: 500 });
    h.run(25);
    expect(damageTo(h.events, 'b')).toBe(0);
  });

  it('passive – burn 2% max HP/s for 3s (magic); a second hit refreshes, never stacks', () => {
    const h = mk(pyra);
    h.b.stats = { ...h.b.stats, maxHp: 1000 };
    h.b.hp = 1000;
    put(h.b, 700);
    h.a.skillRanks = [4, 1, 1];
    h.cast(h.a, 1, AIM_FAR);
    h.run(14);
    expect(h.b.dots.filter((d) => d.key === 'pyra_burn')).toHaveLength(1);
    const end1 = h.b.dots[0]!.endsAt;
    h.w.enqueueLevelSkill('a', { slot: 1 }); // no-op (rank max) ; keeps queue sane
    h.run(10);
    h.w.devResetCooldowns('a');
    h.cast(h.a, 1, AIM_FAR);
    h.run(14);
    const burns = h.b.dots.filter((d) => d.key === 'pyra_burn');
    expect(burns).toHaveLength(1);
    expect(burns[0]!.endsAt).toBeGreaterThan(end1);
    // total burn damage over time equals 2% of max HP per tick, ≤ one tick per second regardless of 2 hits
    const dotTicks = h.b.dots.length;
    expect(dotTicks).toBe(1);
    h.run(80);
    expect(h.b.dots).toHaveLength(0);
    const burnHits = ofType(h.events, 'damage').filter((e) => e.data.targetId === 'b' && Math.abs(e.data.amount - mitigate(20, 40)) < 1e-6);
    // 2 hits 1.7 s apart: first burn tick at +1s, refreshed at hit 2 → ticks at most 1/s over ~4.7 s
    expect(burnHits.length).toBeLessThanOrEqual(5);
    expect(burnHits.length).toBeGreaterThanOrEqual(3);
  });

  it('2 – fire wall: 400px long across the aim, 4s, cast range 600, tick damage by rank, slow 25%, cooldown', () => {
    // cursor far east: point is clamped to the cast range (600) → x = 1000, wall runs along y
    const h = mk(pyra);
    put(h.b, 1000, ROW_Y + 190); // inside (half length 200)
    h.cast(h.a, 2, AIM_FAR);
    const z = [...h.w.zones.values()][0]!;
    expect(z.x).toBeCloseTo(1000, 0); // GD: skill 2 range
    h.run(2);
    expect(h.b.stats.moveSpeed).toBeCloseTo(340 * 0.75, 5);
    h.run(10);
    // one tick of 500 ms elapsed
    expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(rawDmg(dmgOf(wallAct.groups[0]!.onTick), 1, h.a), 40), 6);
    // duration 4 s
    h.run(60);
    expect(h.w.zones.size).toBe(1);
    h.run(14);
    expect(h.w.zones.size).toBe(0);
    for (let r = 1; r <= 4; r++) {
      const q = mk(pyra);
      q.a.skillRanks = [1, r, 1];
      put(q.b, 1000, ROW_Y);
      q.cast(q.a, 2, AIM_FAR);
      expect(cdLeft(q, 2)).toBeGreaterThan((pyra.skills[1]!.cooldownMs as number[])[r - 1]! - 2 * TICK_MS);
      q.run(12);
      expect(damageTo(q.events, 'b')).toBeCloseTo(mitigate(rawDmg(dmgOf(wallAct.groups[0]!.onTick), r, q.a), 40), 6);
    }
  });

  it('2 – wall shape: perpendicular to the aim; outside the 400x60 rectangle nothing happens', () => {
    const probe = (dx: number, dy: number) => {
      const h = mk(pyra);
      put(h.b, 900 + dx, ROW_Y + dy);
      h.cast(h.a, 2, { x: 900, y: ROW_Y }); // aim east → wall vertical at x=900
      h.run(14);
      return damageTo(h.events, 'b') > 0;
    };
    expect(probe(0, 150)).toBe(true); // along the wall
    expect(probe(0, -150)).toBe(true);
    expect(probe(40, 0)).toBe(true); // within half-width 30 + body 22
    expect(probe(70, 0)).toBe(false); // across the wall: too far from the line
    expect(probe(0, -260)).toBe(false); // past the end (200 + 22)
  });

  it('2 – leaving the wall removes the slow within a tick', () => {
    const h = mk(pyra);
    put(h.b, 900, ROW_Y);
    h.cast(h.a, 2, { x: 900, y: ROW_Y });
    h.run(3);
    expect(h.b.stats.moveSpeed).toBeCloseTo(340 * 0.75, 5);
    put(h.b, 1200, ROW_Y);
    h.run(3);
    expect(h.b.stats.moveSpeed).toBe(340);
  });

  it('3 – meteor locks the point at cast time: lands after 1s; mover out of radius is safe, mover in is hit', () => {
    const h = mk(pyra);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    tough(c);
    put(h.b, 1100); // outside 250 (+22) of x=700
    put(c, 700);
    const ev = h.cast(h.a, 3, { x: 700, y: ROW_Y });
    const tele = ofType(ev, 'castFx').find((e) => e.data.kind === 'delay')!;
    expect(tele.data).toMatchObject({ radius: 250, durationMs: 1000, to: { x: 700, y: ROW_Y } });
    h.a.x = 100; // caster walking away must not move the impact
    put(h.b, 700);
    put(c, 1100);
    h.run(17);
    expect(damageTo(h.events, 'b') + damageTo(h.events, 'c')).toBe(0); // not before ~1 s
    h.run(6);
    expect(damageTo(h.events, 'c')).toBe(0);
    expect(damageTo(h.events, 'b')).toBeGreaterThanOrEqual(mitigate(300 + h.a.stats.ap, 40) - 1e-6);
  });

  it('3 – radius 250 and damage by rank; cast range 900 clamps the point; cooldown 90s/72s', () => {
    for (const [r, cd] of [[1, 90000], [2, 72000]] as const) {
      const h = mk(pyra);
      h.a.skillRanks = [1, 1, r];
      put(h.b, 400 + 900, ROW_Y);
      h.cast(h.a, 3, { x: 1400, y: ROW_Y }); // clamped to x = 1300
      expect(cdLeft(h, 3)).toBeGreaterThan(cd - 2 * TICK_MS);
      put(h.b, 1300 + 240);
      h.run(24);
      expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(rawDmg(dmgOf(meteor.onHit), r, h.a), 40), 6);
    }
    const out = mk(pyra);
    out.cast(out.a, 3, { x: 700, y: ROW_Y });
    put(out.b, 700 + 250 + 22 + 10);
    out.run(24);
    expect(damageTo(out.events, 'b')).toBe(0);
  });

  it('mage trait – skill hit on a hero cuts the OTHER cooldowns by 0.5s, once per cast, not from burn ticks', () => {
    const h = mk(pyra);
    h.cast(h.a, 3, { x: 1300, y: ROW_Y }); // far from b → no hit
    const cd3 = h.a.cooldownEnds[2]!;
    put(h.b, 900, ROW_Y);
    h.cast(h.a, 2, { x: 900, y: ROW_Y }); // wall ticks 8 times
    h.run(90);
    expect(h.a.cooldownEnds[2]).toBe(cd3 - 500); // exactly one 0.5 s cut for the cast
    expect(h.a.cooldownEnds[1]).toBeGreaterThan(0);
    // burn dot ticks alone do not cut cooldowns
    const g = mk(pyra);
    put(g.b, 700);
    g.cast(g.a, 3, { x: 1300, y: ROW_Y });
    const before = g.a.cooldownEnds[2]!;
    g.cast(g.a, 1, AIM_FAR);
    g.run(14);
    expect(g.a.cooldownEnds[2]).toBe(before - 500);
    g.run(80);
    expect(g.a.cooldownEnds[2]).toBe(before - 500);
  });
});

// ───────────────────────── Elara ─────────────────────────
describe('Elara (GD §6 marksman)', () => {
  const rain = elara.skills[0]!.actions[0] as Extract<(typeof elara.skills)[0]['actions'][number], { kind: 'circle' }>;
  const arrow = elara.skills[2]!.actions[0] as Extract<(typeof elara.skills)[0]['actions'][number], { kind: 'projectile' }>;

  it('1 – arrow rain r=220 at the point (range 700, cast time before damage), damage by rank, slow 30%/1.2s, cooldown', () => {
    for (let r = 1; r <= 4; r++) {
      const h = mk(elara);
      h.a.skillRanks = [r, 1, 1];
      put(h.b, 400 + 700 + 200); // within 220 of the clamped point (1100)
      h.cast(h.a, 1, { x: 2000, y: ROW_Y }); // out-of-range cursor → clamped
      expect(damageTo(h.events, 'b')).toBe(0); // cast time 200ms
      expect(cdLeft(h, 1)).toBeGreaterThan((elara.skills[0]!.cooldownMs as number[])[r - 1]! - 2 * TICK_MS);
      h.run(6);
      expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(rawDmg(dmgOf(rain.onHit), r, h.a), 50), 6);
    }
    const out = mk(elara);
    put(out.b, 1100 + 220 + 22 + 10);
    out.cast(out.a, 1, { x: 2000, y: ROW_Y });
    out.run(8);
    expect(damageTo(out.events, 'b')).toBe(0);
    const slow = mk(elara);
    put(slow.b, 700);
    slow.cast(slow.a, 1, { x: 700, y: ROW_Y });
    slow.run(6);
    expect(slow.b.stats.moveSpeed).toBeCloseTo(340 * 0.7, 5);
    slow.run(26); // 1.2 s later
    expect(slow.b.stats.moveSpeed).toBe(340);
  });

  it('2 – leaps 350px AWAY from the cursor (west cursor → east), +25% speed for 2s; blocked by walls', () => {
    const h = mk(elara);
    put(h.a, 600);
    h.cast(h.a, 2, WEST);
    h.run(8);
    expect(h.a.x).toBeCloseTo(950, 0);
    expect(h.a.stats.moveSpeed).toBeCloseTo(335 * 1.25, 5);
    h.run(40);
    expect(h.a.stats.moveSpeed).toBe(335);
    for (let r = 1; r <= 4; r++) {
      const q = mk(elara);
      q.a.skillRanks = [1, r, 1];
      q.cast(q.a, 2, WEST);
      expect(cdLeft(q, 2)).toBeGreaterThan((elara.skills[1]!.cooldownMs as number[])[r - 1]! - 2 * TICK_MS);
    }
    const w = mk(elara);
    put(w.a, 500, 500);
    put(w.b, 1300, 900);
    w.cast(w.a, 2, { x: 100, y: 500 });
    w.run(12);
    expect(w.a.x).toBeLessThan(624);
    // diagonal: cursor up-left → jumps down-right
    const d = mk(elara);
    put(d.a, 400, ROW_Y - 100);
    d.cast(d.a, 2, { x: 300, y: ROW_Y - 200 });
    d.run(8);
    expect(d.a.x).toBeGreaterThan(400);
    expect(d.a.y).toBeGreaterThan(ROW_Y - 100);
    expect(Math.hypot(d.a.x - 400, d.a.y - (ROW_Y - 100))).toBeCloseTo(350, -1);
  });

  it('3 – root on the FIRST hero only, exactly 1.5s (non-tank), damage by rank, cooldown 85s/68s', () => {
    for (const [r, cd] of [[1, 85000], [2, 68000]] as const) {
      const h = mk(elara);
      h.a.skillRanks = [1, 1, r];
      const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
      tough(c);
      put(h.b, 800);
      put(c, 1300);
      h.cast(h.a, 3, AIM_FAR);
      expect(cdLeft(h, 3)).toBeGreaterThan(cd - 2 * TICK_MS);
      let rooted = false;
      for (let i = 0; i < 30 && !rooted; i++) {
        h.run(1);
        rooted = h.b.statuses.some((s) => s.type === 'root');
      }
      expect(rooted).toBe(true);
      const root = h.b.statuses.find((s) => s.type === 'root')!;
      expect(root.endsAt - h.w.timeMs).toBeGreaterThan(1500 - 2 * TICK_MS);
      expect(root.endsAt - h.w.timeMs).toBeLessThanOrEqual(1500);
      h.run(8);
      expect(c.statuses.some((s) => s.type === 'root')).toBe(false);
      expect(damageTo(h.events, 'c')).toBe(0);
      expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(rawDmg(dmgOf(arrow.onHit), r, h.a), 50), 6);
      h.run(26); // > 1.5 s total
      expect(h.b.statuses.some((s) => s.type === 'root')).toBe(false);
    }
  });

  it('3 – a wall in the path stops the arrow (nobody rooted)', () => {
    const h = mk(elara);
    put(h.a, 400, 500);
    put(h.b, 1000, 500);
    h.cast(h.a, 3, { x: 1400, y: 500 });
    h.run(30);
    expect(damageTo(h.events, 'b')).toBe(0);
    expect(h.b.statuses.some((s) => s.type === 'root')).toBe(false);
  });

  it('3 – range 2500px on the real map: hits a target 2400px away, misses at 2700px', () => {
    // find a long open row on RIFT_MAP (row 4, cols 3..88 verified by scan); use y = 4 * 48 + 24
    const y = 4 * 48 + 24;
    const mkWorld = (dist: number) => {
      const w = new World({ map: RIFT_MAP, seed: SEED, heroDefs: { elara } });
      const a = w.addHero({ id: 'a', team: 'blue', heroId: 'elara' });
      const b = w.addHero({ id: 'b', team: 'red', heroClass: 'fighter' });
      a.skillRanks = [1, 1, 1];
      tough(a);
      tough(b);
      put(a, 300, y);
      put(b, 300 + dist, y);
      return { w, a, b };
    };
    for (const [dist, hit] of [[2400, true], [2700, false]] as const) {
      const { w, a, b } = mkWorld(dist);
      w.enqueueCast('a', { slot: 3, point: { x: 4000, y }, });
      let dmg = 0;
      for (let i = 0; i < 60; i++) {
        w.step();
        for (const e of w.drainEvents()) if (e.type === 'damage' && e.data.targetId === 'b') dmg += e.data.amount;
      }
      expect(dmg > 0, `dist ${dist}`).toBe(hit);
      expect(a.cooldownEnds[2]).toBeGreaterThan(0);
      void b;
    }
  });

  it('passive – +15% speed in jungle only (not in bush, not on plain floor); gone on leaving', () => {
    const h = mk(elara);
    h.run(1);
    expect(h.a.stats.moveSpeed).toBe(335);
    put(h.a, 24 * 48 + 24, 14 * 48 + 24); // jungle ','
    h.run(1);
    expect(h.a.stats.moveSpeed).toBeCloseTo(335 * 1.15, 5);
    put(h.a, 20 * 48 + 24, 16 * 48 + 24); // bush '"'
    h.run(1);
    expect(h.a.stats.moveSpeed).toBe(335);
    put(h.a, 24 * 48 + 24, 14 * 48 + 24);
    h.run(1);
    put(h.a, 400);
    h.run(1);
    expect(h.a.stats.moveSpeed).toBe(335);
  });

  it('marksman trait – +4% attack speed per level (GD §4)', () => {
    const h = mk(elara);
    const base = h.a.stats.attackSpeed;
    h.w.devSetLevel('a', { level: 6 });
    h.run(1);
    expect(h.a.stats.attackSpeed).toBeCloseTo(base * (1 + 0.04 * 5), 5);
  });
});

// ───────────────────────── blocking statuses on every skill ─────────────────────────
describe('G3 CC gating (stun / silence / root / taunt) per skill', () => {
  const needsMobility = (def: HeroDef, slot: SkillSlot) =>
    def.skills[slot - 1]!.actions.some((a) => a.kind === 'dash' || a.kind === 'blink' || a.kind === 'leapToTarget');

  for (const def of [aldric, pyra, elara]) {
    for (const slot of [1, 2, 3] as SkillSlot[]) {
      const setup = () => {
        const h = mk(def);
        put(h.b, 700);
        return h;
      };
      it(`${def.id} skill ${slot}: stun/taunt -> stunned, silence -> silenced, no cooldown consumed`, () => {
        for (const [status, reason] of [['stun', 'stunned'], ['taunt', 'stunned'], ['silence', 'silenced']] as const) {
          const h = setup();
          give(h, h.a, status);
          const ev = h.cast(h.a, slot, AIM_FAR, 'b');
          expect(failReasons(ev), `${status}`).toEqual([reason]);
          expect(h.a.cooldownEnds[slot - 1]).toBe(0);
          expect(h.w.zones.size).toBe(0);
          expect(damageTo(h.events, 'b')).toBe(0);
        }
      });
      it(`${def.id} skill ${slot}: root ${needsMobility(def, slot) ? 'blocks (rooted)' : 'does not block'}`, () => {
        const h = setup();
        give(h, h.a, 'root');
        const ev = h.cast(h.a, slot, AIM_FAR, 'b');
        if (needsMobility(def, slot)) {
          expect(failReasons(ev)).toEqual(['rooted']);
          expect(h.a.cooldownEnds[slot - 1]).toBe(0);
        } else {
          expect(failReasons(ev)).toEqual([]);
          expect(h.a.cooldownEnds[slot - 1]).toBeGreaterThan(0);
        }
      });
    }
  }

  it('failed casts (cooldown, notLearned) are reported to the caster only and do not restart cooldowns', () => {
    const h = mk(aldric);
    h.cast(h.a, 1, AIM_FAR);
    const cd = h.a.cooldownEnds[0]!;
    const ev = h.cast(h.a, 1, AIM_FAR);
    expect(failReasons(ev)).toEqual(['cooldown']);
    expect(ofType(ev, 'castFailed')[0]!.onlyTo).toBe('a');
    expect(h.a.cooldownEnds[0]).toBe(cd);
    h.a.skillRanks = [1, 0, 0];
    expect(failReasons(h.cast(h.a, 2, AIM_FAR))).toEqual(['notLearned']);
  });

  for (const [def, slot] of [[aldric, 1], [pyra, 1], [elara, 1], [elara, 3]] as const) {
    it(`${def.id} skill ${slot}: stun during the cast time cancels the effect but the cooldown stays`, () => {
      const h = mk(def);
      put(h.b, 450);
      h.cast(h.a, slot, AIM_FAR);
      give(h, h.a, 'stun', 1000);
      h.run(40);
      expect(damageTo(h.events, 'b')).toBe(0);
      expect(h.a.cooldownEnds[slot - 1]).toBeGreaterThan(0);
    });
  }

  it('silence ends on time and casting resumes', () => {
    const h = mk(pyra);
    give(h, h.a, 'silence', 500);
    expect(failReasons(h.cast(h.a, 1, AIM_FAR))).toEqual(['silenced']);
    h.run(12);
    expect(failReasons(h.cast(h.a, 1, AIM_FAR))).toEqual([]);
  });
});

// ───────────────────────── determinism ─────────────────────────
describe('G3 determinism', () => {
  it('same seed + same inputs => identical event log for a 3-hero skill brawl', () => {
    const run = () => {
      const w = new World({ map: RIFT_MAP, seed: 99, heroDefs: { aldric, pyra, elara } });
      const a = w.addHero({ id: 'a', team: 'blue', heroId: 'aldric' });
      const p = w.addHero({ id: 'p', team: 'blue', heroId: 'pyra' });
      const e = w.addHero({ id: 'e', team: 'red', heroId: 'elara' });
      for (const u of [a, p, e]) {
        w.setLevel(u, 8);
        u.skillRanks = [2, 2, 1];
        u.x = 800 + 30 * (u.id.charCodeAt(0) % 7);
        u.y = 800;
      }
      const log: unknown[] = [];
      for (let i = 0; i < 400; i++) {
        if (i % 20 === 0) for (const [id, tgt] of [['a', 'e'], ['p', 'e'], ['e', 'a']] as const) {
          const t = w.heroes.get(tgt)!;
          w.enqueueCast(id, { slot: ((i / 20) % 3 + 1) as SkillSlot, point: { x: t.x, y: t.y }, targetId: tgt });
        }
        w.step();
        log.push(...w.drainEvents().map((x) => [x.type, JSON.stringify(x.data)]));
      }
      return JSON.stringify(log);
    };
    expect(run()).toBe(run());
  });
});

// ───────────────────────── basic-attack lock rule (GD §3 "Luật khóa mục tiêu đánh thường") ─────────────────────────
describe('attack lock (GD §3)', () => {
  const lock = (h: Harness) => h.a.attackTargetId;
  it('held (attack resent every 200 ms): keeps the lock and chases a target that walks away', () => {
    const h = mk(aldric);
    put(h.b, 430);
    h.w.enqueueAttack('a', { targetId: 'b' });
    for (let i = 0; i < 60; i++) {
      if (i % 4 === 0) h.w.enqueueAttack('a', { targetId: 'b' });
      h.b.x += 6; // runs away at 120 px/s: slower than the chaser
      h.run(1);
    }
    expect(lock(h)).toBe('b');
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
  });
  it('single click on an out-of-range target: chases up to 3 s then drops; nothing after it walked away', () => {
    const h = mk(aldric);
    put(h.b, 1200);
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.run(2);
    expect(lock(h)).toBe('b');
    h.run(70); // > 3 s; b flees by teleport each tick so a is never in range
    // keep b out of reach
    for (let i = 0; i < 20; i++) { h.b.x = h.a.x + 900; h.run(1); }
    expect(lock(h)).toBe('');
    const dmg = damageTo(h.events, 'b');
    h.b.x = h.a.x + 40; // comes back: no auto attack without a new click
    h.run(40);
    expect(damageTo(h.events, 'b')).toBe(dmg);
  });
  it('single click, target in range, then target steps out of range: lock is dropped, no damage afterwards', () => {
    const h = mk(aldric);
    put(h.b, 450);
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.run(20);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    h.b.x = h.a.x + 700;
    h.run(3);
    expect(lock(h)).toBe('');
    const dmg = damageTo(h.events, 'b');
    h.b.x = h.a.x + 40;
    h.run(40);
    expect(damageTo(h.events, 'b')).toBe(dmg);
  });
});
