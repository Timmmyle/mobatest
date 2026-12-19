import { describe, expect, it } from 'vitest';
import { INPUT_STEP_MS, buildCollisionGrid, stepMove, type Vec2 } from '@rift/shared';
import { LocalPredictor, SNAP_DISTANCE } from './prediction';

const P = { speed: 340, radius: 22 };
const STEP = (P.speed * INPUT_STEP_MS) / 1000; // 17

const tiles = ['##########', '#........#', '#........#', '#........#', '##########'];
const grid = buildCollisionGrid({ cols: 10, rows: 5, tileSize: 48, tiles });

/** Minimal authoritative server: applies inputs in order with the shared stepMove. */
class FakeServer {
  pos: Vec2;
  ack = 0;
  speed = P.speed;
  constructor(start: Vec2) {
    this.pos = { ...start };
  }
  apply(seq: number, move: Vec2) {
    this.pos = stepMove(grid, this.pos, move, this.speed, INPUT_STEP_MS, P.radius);
    this.ack = seq;
  }
}

function init(start: Vec2) {
  const pred = new LocalPredictor(grid);
  pred.reconcile(start, 0, P);
  return pred;
}

describe('LocalPredictor', () => {
  it('starts at the first server position', () => {
    const pred = init({ x: 100, y: 100 });
    expect(pred.position).toEqual({ x: 100, y: 100 });
    expect(pred.render(1000)).toEqual({ x: 100, y: 100 });
  });

  it('predicts immediately and stays exact after acks (no correction when server agrees)', () => {
    const start = { x: 100, y: 100 };
    const pred = init(start);
    const server = new FakeServer(start);
    const right = { x: 1, y: 0 };
    let now = 0;
    // 3 ticks of lag: the server always lags 3 inputs behind
    const sent: { seq: number; move: Vec2 }[] = [];
    for (let seq = 1; seq <= 12; seq++) {
      now += 50;
      pred.applyInput(seq, right, P, now);
      sent.push({ seq, move: right });
      if (seq > 3) {
        const i = sent.shift()!;
        server.apply(i.seq, i.move);
        pred.reconcile(server.pos, server.ack, P);
      }
    }
    expect(pred.position.x).toBeCloseTo(start.x + 12 * STEP, 9);
    expect(pred.pendingCount).toBe(3);
    // no correction offset → render equals the logical prediction once the step finished
    expect(pred.render(now + 50).x).toBeCloseTo(pred.position.x, 9);
  });

  it('predicts wall collisions exactly like the server', () => {
    const start = { x: 400, y: 100 };
    const pred = init(start);
    const server = new FakeServer(start);
    for (let seq = 1; seq <= 10; seq++) {
      pred.applyInput(seq, { x: 1, y: 0 }, P, seq * 50);
      server.apply(seq, { x: 1, y: 0 });
    }
    pred.reconcile(server.pos, server.ack, P);
    expect(pred.position).toEqual(server.pos);
    expect(pred.position.x).toBeCloseTo(9 * 48 - P.radius, 6);
  });

  it('replays unacked inputs on top of the authoritative position after a mismatch', () => {
    const start = { x: 100, y: 100 };
    const pred = init(start);
    const server = new FakeServer(start);
    server.speed = 200; // e.g. a slow the client did not know about
    for (let seq = 1; seq <= 5; seq++) pred.applyInput(seq, { x: 1, y: 0 }, P, seq * 50);
    for (let seq = 1; seq <= 2; seq++) server.apply(seq, { x: 1, y: 0 });
    pred.reconcile(server.pos, server.ack, P);
    expect(pred.pendingCount).toBe(3);
    expect(pred.position.x).toBeCloseTo(server.pos.x + 3 * STEP, 9);
  });

  it('smooths small corrections: render is continuous and converges', () => {
    const start = { x: 100, y: 100 };
    const pred = init(start);
    for (let seq = 1; seq <= 4; seq++) pred.applyInput(seq, { x: 1, y: 0 }, P, seq * 50);
    const before = pred.render(300);
    // server says we are 20px behind
    pred.reconcile({ x: 100 + 4 * STEP - 20, y: 100 }, 4, P);
    const after = pred.render(300);
    expect(after.x).toBeCloseTo(before.x, 6); // no visible jump this frame
    const later = pred.render(1300);
    expect(later.x).toBeCloseTo(100 + 4 * STEP - 20, 2); // converged
  });

  it('snaps large corrections (respawn / teleport)', () => {
    const pred = init({ x: 100, y: 100 });
    pred.render(0);
    pred.reconcile({ x: 100 + SNAP_DISTANCE + 50, y: 100 }, 0, P);
    expect(pred.render(16).x).toBeCloseTo(100 + SNAP_DISTANCE + 50, 6);
  });

  it('renders smoothly between 20 Hz input steps (lerp within a step)', () => {
    const pred = init({ x: 100, y: 100 });
    pred.render(0);
    pred.applyInput(1, { x: 1, y: 0 }, P, 1000);
    expect(pred.render(1000).x).toBeCloseTo(100, 6);
    expect(pred.render(1025).x).toBeCloseTo(100 + STEP / 2, 6);
    expect(pred.render(1050).x).toBeCloseTo(100 + STEP, 6);
    // next input mid-way through the frame cadence continues from where the view was
    pred.applyInput(2, { x: 1, y: 0 }, P, 1100);
    expect(pred.render(1100).x).toBeCloseTo(100 + STEP, 6);
    expect(pred.render(1150).x).toBeCloseTo(100 + 2 * STEP, 6);
  });

  it('ignores stale acks (out-of-order state)', () => {
    const pred = init({ x: 100, y: 100 });
    for (let seq = 1; seq <= 3; seq++) pred.applyInput(seq, { x: 1, y: 0 }, P, seq * 50);
    pred.reconcile({ x: 100 + 3 * STEP, y: 100 }, 3, P);
    pred.reconcile({ x: 100 + STEP, y: 100 }, 1, P); // older frame
    expect(pred.lastAck).toBe(3);
    expect(pred.pendingCount).toBe(0);
  });
});

describe('LocalPredictor – structure obstacles (M4)', () => {
  it('never walks into a living tower circle', () => {
    const open = buildCollisionGrid({ cols: 20, rows: 5, tileSize: 48, tiles: ['#'.repeat(20), '#' + '.'.repeat(18) + '#', '#' + '.'.repeat(18) + '#', '#' + '.'.repeat(18) + '#', '#'.repeat(20)] });
    const pred = new LocalPredictor(open);
    pred.reconcile({ x: 100, y: 120 }, 0, P);
    pred.setObstacles([{ x: 300, y: 120, r: 24 }]);
    for (let i = 1; i <= 30; i++) pred.applyInput(i, { x: 1, y: 0 }, P, i * INPUT_STEP_MS);
    expect(pred.position.x).toBeLessThanOrEqual(300 - 24 - P.radius + 1e-6);
    pred.setObstacles([]);
    for (let i = 31; i <= 50; i++) pred.applyInput(i, { x: 1, y: 0 }, P, i * INPUT_STEP_MS);
    expect(pred.position.x).toBeGreaterThan(300);
  });
});
