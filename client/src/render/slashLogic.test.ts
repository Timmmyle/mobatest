import { describe, expect, it } from 'vitest';
import { HEROES, type CastFxEvent } from '@rift/shared';
import { basicSlashPlan, casterIsMelee, isMeleeAttacker, skillSlashPlan, slashRadius } from './slashLogic';
import { skillRefById } from './skillLogic';

const melee = Object.values(HEROES).find((h) => h.basicAttack.type === 'melee')!;
const ranged = Object.values(HEROES).find((h) => h.basicAttack.type === 'ranged')!;

describe('basicSlashPlan', () => {
  const hit = { source: 'basic' as const, x: 200, y: 100 };
  it('melee hero basic attack slashes toward the target', () => {
    const p = basicSlashPlan(hit, { kind: 'hero', defId: melee.id, x: 100, y: 100, radius: 20 })!;
    expect(p).not.toBeNull();
    expect(p.angle).toBeCloseTo(0);
    expect(p.x).toBeLessThan(200);
    expect(p.x).toBeGreaterThan(100);
  });
  it('ranged heroes, ranged minions, towers, skills and dots draw nothing', () => {
    expect(basicSlashPlan(hit, { kind: 'hero', defId: ranged.id, x: 100, y: 100 })).toBeNull();
    expect(basicSlashPlan({ ...hit, source: 'minion' }, { kind: 'minion', defId: 'ranged', x: 100, y: 100 })).toBeNull();
    expect(basicSlashPlan({ ...hit, source: 'tower' }, { kind: 'tower', defId: 't', x: 100, y: 100 })).toBeNull();
    expect(basicSlashPlan({ ...hit, source: 'skill' }, { kind: 'hero', defId: melee.id, x: 100, y: 100 })).toBeNull();
    expect(basicSlashPlan({ ...hit, source: 'dot' }, { kind: 'hero', defId: melee.id, x: 100, y: 100 })).toBeNull();
  });
  it('hidden attacker (undefined) draws nothing', () => {
    expect(basicSlashPlan(hit, undefined)).toBeNull();
  });
  it('melee minions slash; bosses are bigger and heavy', () => {
    const m = basicSlashPlan({ ...hit, source: 'minion' }, { kind: 'minion', defId: 'melee', x: 100, y: 100, radius: 16 })!;
    const b = basicSlashPlan({ ...hit, source: 'monster' }, { kind: 'boss', defId: 'unknown_boss', x: 0, y: 100, radius: 70 })!;
    expect(m.heavy).toBe(false);
    expect(b.heavy).toBe(true);
    expect(b.radius).toBeGreaterThan(m.radius);
  });
  it('size is clamped', () => {
    expect(slashRadius(1)).toBe(40);
    expect(slashRadius(500)).toBe(150);
  });
  it('isMeleeAttacker follows BasicAttackDef', () => {
    expect(isMeleeAttacker({ kind: 'hero', defId: melee.id })).toBe(true);
    expect(isMeleeAttacker({ kind: 'hero', defId: ranged.id })).toBe(false);
    expect(isMeleeAttacker({ kind: 'nexus', defId: 'x' })).toBe(false);
  });
});

describe('skillSlashPlan', () => {
  const ev = (o: Partial<CastFxEvent>): CastFxEvent => ({ casterId: 'h', skillId: 'x', slot: 1, kind: 'cone', from: { x: 0, y: 0 }, ...o });
  const dmgSkill = { id: 's', actions: [{ kind: 'cone', effects: [{ type: 'damage' }] }] } as never;
  const noDmg = { id: 's', actions: [{ kind: 'self', effects: [{ type: 'shield' }] }] } as never;

  it('cone sweeps over its own angle and range', () => {
    const p = skillSlashPlan(ev({ kind: 'cone', radius: 200, angleDeg: 120, to: { x: 0, y: 50 } }), dmgSkill, true)!;
    expect(p.type).toBe('arc');
    if (p.type === 'arc') {
      expect(p.radius).toBe(200);
      expect(p.sweep).toBeCloseTo((120 * Math.PI) / 180);
      expect(p.angle).toBeCloseTo(Math.PI / 2);
    }
  });
  it('self circle spins, targeted circle does not', () => {
    expect(skillSlashPlan(ev({ kind: 'circle', radius: 250 }), dmgSkill, true)?.type).toBe('spin');
    expect(skillSlashPlan(ev({ kind: 'circle', radius: 250, to: { x: 400, y: 0 } }), dmgSkill, true)).toBeNull();
    expect(skillSlashPlan(ev({ kind: 'circle', radius: 900 }), dmgSkill, true)).toBeNull();
  });
  it('damaging dash lunges', () => {
    expect(skillSlashPlan(ev({ kind: 'dash', to: { x: 300, y: 0 } }), dmgSkill, true)?.type).toBe('lunge');
  });
  it('needs a melee caster, damage, slot > 0 and no own look', () => {
    expect(skillSlashPlan(ev({ radius: 200 }), dmgSkill, false)).toBeNull();
    expect(skillSlashPlan(ev({ radius: 200 }), noDmg, true)).toBeNull();
    expect(skillSlashPlan(ev({ radius: 200 }), undefined, true)).toBeNull();
    expect(skillSlashPlan(ev({ radius: 200, slot: 0 }), dmgSkill, true)).toBeNull();
    expect(skillSlashPlan(ev({ radius: 200, fx: 'slash' }), dmgSkill, true)).toBeNull();
  });
  it('real data: melee dash skill with damage lunges, ranged caster does not', () => {
    const ref = skillRefById('thietnguu_2')!;
    const e = ev({ kind: 'dash', skillId: 'thietnguu_2', to: { x: 400, y: 0 } });
    expect(skillSlashPlan(e, ref.skill, true)?.type).toBe('lunge');
    expect(casterIsMelee('a', [{ id: 'a', defId: melee.id }])).toBe(true);
    expect(casterIsMelee('a', [{ id: 'a', defId: 'x', heroId: ranged.id }])).toBe(false);
  });
});
