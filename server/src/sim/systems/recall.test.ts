/*
 * Recall (B, M5): RECALL_MS channel then fountain; cancelled by moving, damage, casting, attacking, CC.
 */
import { RECALL_MS, TICK_MS } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { harness, heroDef, put, ROW_Y } from '../fixtures/skillKit';
import { applyStatus } from '../skills/effects';

const TICKS = RECALL_MS / TICK_MS;

function mk() {
  const h = harness(heroDef('t'));
  const { w, a } = h;
  const home = w.spawnPoint('blue', a.spawnIndex, a.radius);
  let seq = 0;
  const move = (x: number, y: number) => w.enqueueInput('a', { seq: ++seq, move: { x, y }, aim: { x: a.x + 100, y: a.y } });
  return { ...h, home, move };
}

describe('recall (B)', () => {
  it('channels RECALL_MS without moving, then lands at the fountain spawn point', () => {
    const { w, a, run, home } = mk();
    const start = { x: a.x, y: a.y };
    expect(w.enqueueRecall('a')).toBe('ok');
    run(1);
    expect(a.recall).toEqual({ startedAt: 0, endsAt: RECALL_MS });
    run(TICKS - 2);
    expect(a.recall).not.toBeNull();
    expect({ x: a.x, y: a.y }).toEqual(start);
    run(1);
    expect(a.recall).toBeNull();
    expect(a.x).toBeCloseTo(home.x, 6);
    expect(a.y).toBeCloseTo(home.y, 6);
    expect(w.timeMs).toBe(RECALL_MS);
  });

  it('drops the basic-attack lock when it starts; a second B while channeling changes nothing', () => {
    const { w, a, run } = mk();
    w.enqueueAttack('a', { targetId: 'b' });
    run(1);
    expect(a.attackTargetId).toBe('b');
    w.enqueueRecall('a');
    run(1);
    expect(a.attackTargetId).toBe('');
    const r = a.recall;
    w.enqueueRecall('a');
    run(1);
    expect(a.recall).toBe(r);
  });

  it('cancelled by WASD', () => {
    const { w, a, run, move } = mk();
    w.enqueueRecall('a');
    run(10);
    move(1, 0);
    run(1);
    expect(a.recall).toBeNull();
    run(TICKS);
    expect(a.y).toBeCloseTo(ROW_Y, 6); // never teleported
  });

  it('cancelled by taking damage (even fully absorbed by a shield)', () => {
    const { w, a, run } = mk();
    w.enqueueRecall('a');
    run(10);
    a.shields.push({ key: 's', amount: 1000, endsAt: 1e9, sourceId: 'a' });
    w.queueDamage({ sourceId: 'b', targetId: 'a', amount: 5, damageType: 'true', isBasicAttack: false });
    run(1);
    expect(a.recall).toBeNull();
  });

  it('cancelled by casting a skill and by an attack command', () => {
    const { w, a, run, cast } = mk();
    w.enqueueRecall('a');
    run(5);
    cast(a, 1, { x: a.x + 100, y: a.y });
    expect(a.recall).toBeNull();
    w.enqueueRecall('a');
    run(5);
    expect(a.recall).not.toBeNull();
    w.enqueueAttack('a', { targetId: 'b' });
    run(1);
    expect(a.recall).toBeNull();
  });

  it('cancelled by crowd control; cannot start while stunned or dead', () => {
    const { w, a, run } = mk();
    w.enqueueRecall('a');
    run(5);
    applyStatus(w, a, 'stun', 500, { sourceId: 'b', sourceTeam: 'red' });
    run(1);
    expect(a.recall).toBeNull();
    w.enqueueRecall('a');
    run(1);
    expect(a.recall).toBeNull(); // still stunned
    run(12);
    a.dead = true;
    a.respawnAt = 1e9;
    w.enqueueRecall('a');
    run(1);
    expect(a.recall).toBeNull();
  });

  it('works from far away too and keeps the hero at its spot until done', () => {
    const { w, a, run, home } = mk();
    put(a, 20 * 48, 5 * 48);
    w.enqueueRecall('a');
    run(TICKS);
    expect(Math.hypot(a.x - home.x, a.y - home.y)).toBeLessThan(1);
  });
});
