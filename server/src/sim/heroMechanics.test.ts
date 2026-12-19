/*
 * Engine support for the next hero batch (GAME_DESIGN §6): Thiết Ngưu, Ragna, Vesk, Nguyệt Cơ, Rex,
 * and the reworked Gorrum passive. Hero defs here are FIXTURES written from the design table (numbers
 * are examples): they prove each mechanic can be declared with data only (no hero-id code, no custom).
 */
import { describe, expect, it } from 'vitest';
import { mitigate, type InputMsg, type JungleCampDef, type MapDef, type MonsterDef } from '@rift/shared';
import { GORRUM_P, NGUYETCO, RAGNA, REX, THIETNGUU, VESK } from './fixtures/nextHeroes';
import { ROW_Y, damageTo, harness, heroDef, ofType, put, skill } from './fixtures/skillKit';
import { SKILL_MAP } from './fixtures/skillKit';
import { spawnMinion } from './systems/minions';
import type { SimEvent, SimHero } from './types';
import { hasStatus, statusOf } from './units';
import { World } from './World';

const R = { x: 2000, y: ROW_Y };
const L = { x: 0, y: ROW_Y };

function aimAt(w: World, h: SimHero, x: number, y: number): void {
  const msg: InputMsg = { seq: h.lastQueuedSeq + 1, move: { x: 0, y: 0 }, aim: { x, y } };
  w.enqueueInput(h.id, msg);
}

function walk(w: World, h: SimHero, x: number, y: number): void {
  const msg: InputMsg = { seq: h.lastQueuedSeq + 1, move: { x, y }, aim: { x: h.x + x * 100, y: h.y + y * 100 } };
  w.enqueueInput(h.id, msg);
}

function hitsFrom(events: SimEvent[], sourceId: string, targetId: string) {
  return ofType(events, 'damage').filter((e) => e.data.sourceId === sourceId && e.data.targetId === targetId);
}

function redMinion(w: World, x: number, y: number) {
  return spawnMinion(w, 'red', SKILL_MAP.lanes[0]!, 'melee', { x, y });
}

// ── Thiết Ngưu (tank) ────────────────────────────────────────────────────────

describe('Thiết Ngưu', () => {
  it('passive aura: allies within 500 px get +10 armor; farther allies and enemies do not', () => {
    const h = harness(THIETNGUU);
    const near = h.w.addHero({ id: 'near', team: 'blue', heroClass: 'fighter' });
    const far = h.w.addHero({ id: 'far', team: 'blue', heroClass: 'fighter' });
    put(near, 750);
    put(far, 1000);
    put(h.b, 500, ROW_Y + 100);
    h.run(1);
    expect(near.stats.armor).toBeCloseTo(near.baseStats.armor + 10, 9);
    expect(far.stats.armor).toBeCloseTo(far.baseStats.armor, 9);
    expect(h.b.stats.armor).toBeCloseTo(h.b.baseStats.armor, 9);
  });

  it('1 – self shield + taunt r=250: heroes are forced to attack him, minions switch target too', () => {
    const h = harness(THIETNGUU, heroDef('v'));
    put(h.b, 600);
    h.b.skillRanks = [1, 0, 0];
    // a red minion fighting a blue minion (minions prefer minions over heroes)
    const m = redMinion(h.w, 450, ROW_Y + 150);
    const ally = spawnMinion(h.w, 'blue', SKILL_MAP.lanes[0]!, 'melee', { x: 450, y: ROW_Y + 250 });
    ally.stats = { ...ally.stats, maxHp: 1e6 };
    ally.hp = 1e6;
    h.run(2);
    expect(m.targetId).toBe(ally.id);
    h.cast(h.a, 1, R);
    expect(h.a.shields.some((s) => s.amount === 100)).toBe(true);
    expect(statusOf(h.b, 'taunt')?.sourceId).toBe('a');
    expect(hasStatus(m, 'taunt')).toBe(true);
    h.run(1);
    expect(h.b.attackTargetId).toBe('a');
    expect(m.targetId).toBe('a');
    // a taunted hero cannot cast nor walk away
    walk(h.w, h.b, 1, 0);
    const ev = h.cast(h.b, 1, R);
    expect(ofType(ev, 'castFailed')[0]?.data.reason).toBe('stunned');
    expect(h.b.x).toBeLessThanOrEqual(600 + 1e-6);
    h.run(25);
    expect(hitsFrom(h.events, 'b', 'a').length).toBeGreaterThan(0);
    // taunt over (1 s): the minion goes back to its own rules
    expect(hasStatus(m, 'taunt')).toBe(false);
  });

  it('1 – an idle jungle monster taunted by him attacks him (the camp joins in)', () => {
    const mon: MonsterDef = {
      id: 'wolf', name: 'wolf', collisionRadius: 20, spriteSize: 32, basicAttack: { type: 'melee', windupMs: 100 }, xp: 10, gold: 10,
      stats: { maxHp: 1e5, ad: 10, ap: 0, armor: 0, mr: 0, attackSpeed: 1, attackRange: 100, moveSpeed: 300, cdr: 0, lifesteal: 0 },
    };
    const camp: JungleCampDef = { id: 'pack', kind: 'normal', name: 'pack', monsters: [mon], firstSpawnMs: 0, respawnMs: 60_000 };
    const pos = { x: 408, y: ROW_Y };
    const map: MapDef = { ...SKILL_MAP, camps: [{ id: 'c1', campDefId: 'pack', pos }] };
    const w = new World({ map, seed: 1, heroDefs: { thietnguu: THIETNGUU }, campDefs: { pack: camp } });
    const tn = w.addHero({ id: 'tn', team: 'blue', heroId: 'thietnguu' });
    tn.skillRanks = [1, 0, 0];
    put(tn, pos.x + 200);
    w.step();
    const m = [...w.npcs.values()].find((n) => n.monster)!;
    expect(m.targetId).toBe('');
    w.enqueueCast('tn', { slot: 1, point: { x: 2000, y: ROW_Y } });
    const ev: SimEvent[] = [];
    for (let i = 0; i < 20; i++) {
      w.step();
      ev.push(...w.drainEvents());
    }
    expect(m.targetId).toBe('tn');
    expect(hitsFrom(ev, m.id, 'tn').length).toBeGreaterThan(0);
  });

  it('2 – dash 350 px knocks units it touches back along the dash direction (origin aim)', () => {
    const h = harness(THIETNGUU);
    put(h.b, 650, ROW_Y + 20); // slightly off the dash line
    h.cast(h.a, 2, R);
    h.run(20);
    expect(h.a.x).toBeGreaterThan(700);
    expect(h.b.x).toBeGreaterThan(820); // ≈ 650 + 200 along +x
    expect(Math.abs(h.b.y - (ROW_Y + 20))).toBeLessThan(8); // pushed along the aim, not sideways
  });

  it('3 – silence r=400 for 1.5 s: enemies inside cannot cast, outside can', () => {
    const one = heroDef('v', { skills: { 1: skill(1, [{ kind: 'self', effects: [] }], { cooldownMs: 0 }) } });
    const h = harness(THIETNGUU, one);
    put(h.b, 750);
    const c = h.w.addHero({ id: 'c', team: 'red', heroId: 'v' });
    put(c, 900); // 500 px away
    h.b.skillRanks = [1, 0, 0];
    c.skillRanks = [1, 0, 0];
    h.cast(h.a, 3, R);
    expect(hasStatus(h.b, 'silence')).toBe(true);
    expect(hasStatus(c, 'silence')).toBe(false);
    const ev = h.cast(h.b, 1, R);
    expect(ofType(ev, 'castFailed').find((e) => e.onlyTo === 'b')?.data.reason).toBe('silenced');
    h.run(31);
    expect(hasStatus(h.b, 'silence')).toBe(false);
  });
});

// ── Ragna (fighter) ──────────────────────────────────────────────────────────

describe('Ragna', () => {
  it('passive: +8% per consecutive hit on the same target (max 5 stacks); switching target resets', () => {
    const h = harness(RAGNA);
    put(h.b, 520);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 400, ROW_Y + 100);
    c.stats = { ...c.stats, maxHp: 1e6, hpRegen: 0 };
    c.hp = 1e6;
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.run(1);
    for (let i = 0; i < 300 && hitsFrom(h.events, 'a', 'b').length < 7; i++) {
      h.w.enqueueAttack('a', { targetId: 'b' });
      h.run(1);
    }
    const base = mitigate(h.a.stats.ad, h.b.stats.armor);
    const ratios = hitsFrom(h.events, 'a', 'b').map((e) => e.data.amount / base);
    expect(ratios.map((r) => +r.toFixed(2))).toEqual([1, 1.08, 1.16, 1.24, 1.32, 1.4, 1.4]);
    // switch to c: bonus starts over, b loses its stacks (exclusive mark)
    const before = h.events.length;
    for (let i = 0; i < 100 && hitsFrom(h.events.slice(before), 'a', 'c').length < 2; i++) {
      h.w.enqueueAttack('a', { targetId: 'c' });
      h.run(1);
    }
    const onC = hitsFrom(h.events.slice(before), 'a', 'c').map((e) => +(e.data.amount / mitigate(h.a.stats.ad, c.stats.armor)).toFixed(2));
    expect(onC).toEqual([1, 1.08]);
    expect(h.b.marks.some((m) => m.markId === 'ragna_hunt')).toBe(false);
  });

  it('3 – spear flies up to 900 px, Ragna dashes to where it stopped (unit hit or end of flight)', () => {
    const h = harness(RAGNA);
    put(h.b, 1000);
    h.cast(h.a, 3, R);
    h.run(40);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    expect(Math.abs(h.a.x - h.b.x)).toBeLessThan(70);
    // miss: flies to the wall on the left and dashes there
    const h2 = harness(RAGNA);
    put(h2.b, 1000, ROW_Y + 200);
    h2.cast(h2.a, 3, L);
    h2.run(40);
    expect(damageTo(h2.events, 'b')).toBe(0);
    expect(h2.a.x).toBeLessThan(130);
  });
});

// ── Vesk (assassin) ──────────────────────────────────────────────────────────

describe('Vesk', () => {
  it('passive: heals 1% max HP per second while standing in a bush, not outside', () => {
    const h = harness(VESK, undefined, { fragile: true });
    const bush = { x: 21 * 48 + 24, y: 16 * 48 + 24 };
    put(h.a, bush.x, bush.y);
    const max = h.a.stats.maxHp;
    h.a.hp = max / 2;
    h.run(21); // ticks at t = 0 and t = 1000
    expect(h.a.hp).toBeCloseTo(max / 2 + 0.02 * max, 6);
    put(h.a, 400, ROW_Y);
    const hp = h.a.hp;
    h.run(40);
    expect(h.a.hp).toBe(hp);
  });

  it('2 – blink 400 px; killing a hero resets its cooldown (minion kills do not)', () => {
    const h = harness(VESK, undefined, { fragile: true });
    h.cast(h.a, 2, R);
    expect(h.a.x).toBeCloseTo(800, 0);
    expect(h.a.cooldownEnds[1]).toBeGreaterThan(h.w.timeMs);
    const m = redMinion(h.w, h.a.x + 80, ROW_Y);
    h.cast(h.a, 1, R);
    h.run(1);
    expect(m.dead).toBe(true);
    expect(h.a.cooldownEnds[1]).toBeGreaterThan(h.w.timeMs);
    put(h.b, h.a.x + 100);
    h.cast(h.a, 1, R);
    h.run(1);
    expect(h.b.dead).toBe(true);
    expect(h.a.cooldownEnds[1]).toBeLessThanOrEqual(h.w.timeMs);
  });

  it('3 – night zone r=500 for 6 s: enemy heroes inside are nearsighted (vision system), Vesk +30% move speed', () => {
    const h = harness(VESK);
    h.run(1);
    // b (300 px away, vision 1200) sees Vesk; the red fountain is > 1000 px away
    expect(h.w.vision.canSeeUnit('red', h.a)).toBe(true);
    const speed = h.a.stats.moveSpeed;
    h.cast(h.a, 3, R);
    expect(statusOf(h.b, 'nearsight')?.power).toBe(150);
    expect(h.w.vision.canSeeUnit('red', h.a)).toBe(false);
    h.run(1);
    expect(h.a.stats.moveSpeed).toBeCloseTo(speed * 1.3, 6);
    h.run(120);
    expect(hasStatus(h.b, 'nearsight')).toBe(false);
    expect(h.w.vision.canSeeUnit('red', h.a)).toBe(true);
    expect(h.a.stats.moveSpeed).toBeCloseTo(speed, 6);
  });
});

// ── Nguyệt Cơ (mage) ─────────────────────────────────────────────────────────

describe('Nguyệt Cơ', () => {
  it('passive: slows stack a frost mark; the 3rd stack freezes (stun 1 s, fx freeze) and is consumed', () => {
    const h = harness(NGUYETCO);
    for (let i = 0; i < 2; i++) {
      h.cast(h.a, 1, R);
      h.run(6);
    }
    expect(hasStatus(h.b, 'slow')).toBe(true);
    expect(hasStatus(h.b, 'stun')).toBe(false);
    expect(h.b.marks.find((m) => m.markId === 'frost')?.stacks).toBe(2);
    h.cast(h.a, 1, R);
    h.run(6);
    expect(hasStatus(h.b, 'stun')).toBe(true);
    expect(h.b.marks.some((m) => m.markId === 'frost')).toBe(false);
    h.run(20);
    expect(hasStatus(h.b, 'stun')).toBe(false);
  });

  it('2 – ice ring r=200 freezes after 1 s at the locked point', () => {
    const h = harness(NGUYETCO);
    h.cast(h.a, 2, { x: 700, y: ROW_Y });
    h.run(15);
    expect(hasStatus(h.b, 'stun')).toBe(false);
    h.run(6);
    expect(statusOf(h.b, 'stun')).toBeDefined();
  });

  it('3 – blizzard r=450 for 4 s: 40% slow while inside + damage every 0.5 s', () => {
    const h = harness(NGUYETCO);
    h.run(1);
    const speed = h.b.stats.moveSpeed;
    h.cast(h.a, 3, { x: 700, y: ROW_Y });
    h.run(1);
    expect(h.b.stats.moveSpeed).toBeCloseTo(speed * 0.6, 6);
    h.run(79);
    const ticks = hitsFrom(h.events, 'a', 'b');
    expect(ticks.length).toBeGreaterThanOrEqual(7);
    expect(ticks.length).toBeLessThanOrEqual(8);
    expect(ticks[0]!.data.amount).toBeCloseTo(mitigate(20, h.b.stats.mr), 6);
    h.run(3);
    expect(h.b.stats.moveSpeed).toBeCloseTo(speed, 6);
  });
});

// ── Rex (marksman) ───────────────────────────────────────────────────────────

describe('Rex', () => {
  it('passive: every 6th basic attack (after 5 shots) is a 450 px cone that also hits units behind', () => {
    const h = harness(REX);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 800);
    c.stats = { ...c.stats, maxHp: 1e6, hpRegen: 0 };
    c.hp = 1e6;
    for (let i = 0; i < 165; i++) {
      h.w.enqueueAttack('a', { targetId: 'b' });
      h.run(1);
    }
    expect(hitsFrom(h.events, 'a', 'b')).toHaveLength(6);
    expect(hitsFrom(h.events, 'a', 'c')).toHaveLength(1);
    expect(ofType(h.events, 'castFx').filter((e) => e.data.casterId === 'a' && e.data.kind === 'cone')).toHaveLength(1);
  });

  it('1 – cone 450 px', () => {
    const h = harness(REX);
    put(h.b, 800);
    h.cast(h.a, 1, R);
    h.run(1);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
  });

  it('2 – grenade knocks every enemy within 180 px of the blast away from its center', () => {
    const h = harness(REX);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 680, ROW_Y + 100);
    h.cast(h.a, 2, R);
    h.run(20);
    expect(h.b.x).toBeGreaterThan(800);
    expect(c.y).toBeGreaterThan(ROW_Y + 180);
  });

  it('3 – channel 3 s, rooted, fires at ×4 attack speed toward the live cursor, 60% AD per bullet', () => {
    const h = harness(REX);
    aimAt(h.w, h.a, 700, ROW_Y);
    h.run(1);
    const as = h.a.stats.attackSpeed;
    const ev = h.cast(h.a, 3, R);
    expect(h.a.channel).not.toBeNull();
    h.w.enqueueInput('a', { seq: h.a.lastQueuedSeq + 1, move: { x: 0, y: 1 }, aim: { x: 700, y: ROW_Y } });
    ev.push(...h.run(1));
    expect(h.a.y).toBe(ROW_Y);
    ev.push(...h.run(30));
    // aim straight up: the next bullets miss b
    aimAt(h.w, h.a, 400, ROW_Y - 500);
    ev.push(...h.run(40));
    expect(h.a.channel).toBeNull();
    const shots = ofType(ev, 'castFx').filter((e) => e.data.casterId === 'a' && e.data.kind === 'projectile');
    expect(shots.length).toBe(Math.ceil(3000 / (1000 / (as * 4))));
    const hits = hitsFrom(h.events, 'a', 'b');
    expect(hits.length).toBeGreaterThan(2);
    expect(hits.length).toBeLessThan(shots.length);
    expect(hits[0]!.data.amount).toBeCloseTo(mitigate(0.6 * h.a.stats.ad, h.b.stats.armor), 6);
  });
});

// ── Gorrum rework: reactive passive ──────────────────────────────────────────

describe('Gorrum (reworked passive)', () => {
  const def = heroDef('gorrum', {
    heroClass: 'tank',
    passive: { hooks: [GORRUM_P] },
    skills: {
      1: skill(1, [{ kind: 'circle', radius: 300, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'status', status: 'slow', power: 0.3, durationMs: 1500 }] }], {
        targeting: 'self',
        castRange: 0,
        cooldownMs: 0,
      }),
    },
  });
  const hit = (w: World, src: string, amount = 10) => w.queueDamage({ sourceId: src, targetId: 'a', amount, damageType: 'true', isBasicAttack: false });

  it('shield when an enemy hero damages him; minions / sourceless damage do not trigger at high HP; internal cooldown', () => {
    const h = harness(def, undefined, { fragile: true });
    h.a.stats = { ...h.a.stats, maxHp: 1000, hpRegen: 0 };
    h.a.hp = 1000;
    const m = redMinion(h.w, 1100, ROW_Y + 200);
    h.run(1);
    hit(h.w, m.id);
    hit(h.w, 'ghost');
    h.run(1);
    expect(h.a.shields).toHaveLength(0);
    hit(h.w, 'b');
    h.run(1);
    expect(h.a.shields.find((s) => s.key === 'gorrum_p')?.amount).toBeCloseTo(100, 6);
    h.run(70); // shield expired, still on cooldown
    expect(h.a.shields).toHaveLength(0);
    hit(h.w, 'b');
    h.run(1);
    expect(h.a.shields).toHaveLength(0);
    h.run(100); // cooldown over
    hit(h.w, 'b');
    h.run(1);
    expect(h.a.shields).toHaveLength(1);
  });

  it('…or when any damage leaves him under 40% HP', () => {
    const h = harness(def, undefined, { fragile: true });
    h.a.stats = { ...h.a.stats, maxHp: 1000, hpRegen: 0 };
    h.a.hp = 1000;
    h.run(1);
    hit(h.w, 'ghost', 500);
    h.run(1);
    expect(h.a.shields).toHaveLength(0);
    hit(h.w, 'ghost', 200);
    h.run(1);
    expect(h.a.shields).toHaveLength(1);
  });

  it('self-cast circle at the caster hits enemies around him', () => {
    const h = harness(def);
    put(h.b, 650);
    h.cast(h.a, 1, R);
    expect(hasStatus(h.b, 'slow')).toBe(true);
  });

  it('cooldownGroup: hooks of one group share the internal cooldown', () => {
    const counter = { type: 'buff' as const, to: 'caster' as const, key: 'cnt', durationMs: 1e6, maxStacks: 99, mods: [{ stat: 'ad' as const, mode: 'flat' as const, value: 1 }] };
    const g = heroDef('g', {
      passive: {
        hooks: [
          { on: 'onTick', cooldownMs: 5000, cooldownGroup: 'g', condition: { casterStationaryMs: 500 }, effects: [counter] },
          { on: 'onDamaged', cooldownMs: 5000, cooldownGroup: 'g', condition: { targetKinds: ['hero'] }, effects: [counter] },
        ],
      },
    });
    const h = harness(g);
    const stacks = () => h.a.buffs.find((b) => b.key === 'cnt')?.stacks ?? 0;
    h.run(12);
    expect(stacks()).toBe(1); // onTick fired at 500 ms
    hit(h.w, 'b');
    h.run(1);
    expect(stacks()).toBe(1); // onDamaged shares the cooldown
    h.run(110);
    expect(stacks()).toBe(2); // onTick again after 5 s
  });
});
