import Phaser from 'phaser';
import type { CastFxEvent, DamageEvent } from '@rift/shared';
import type { GameNet } from '../net';
import { teamColor } from './colors';
import { DEPTH_OVERLAY } from './depth';
import { frame, heroIdOf } from './frameState';
import { heroColor } from './heroInfo';
import { monsterLook } from './monsterInfo';
import { themeFor } from './fxTheme';
import { skillRefById } from './skillLogic';
import { basicSlashPlan, casterIsMelee, skillSlashPlan, type AttackerLike } from './slashLogic';

const POOL = 40;
const CULL = 260;
const BASIC_MS = 180;
const SKILL_MS = 300;
/** Min gap between two slashes of the same attacker (fast attack speed would otherwise stack). */
const MIN_GAP_MS = 90;

type Mode = 'arc' | 'spin' | 'lunge';

interface Slot {
  g: Phaser.GameObjects.Graphics | null;
  active: boolean;
  mode: Mode;
  born: number;
  life: number;
  /** arc/spin: radius; lunge: length. */
  r: number;
  /** arc: total sweep. */
  sweep: number;
  width: number;
  heavy: boolean;
  /** Local x of the hit point (arc) for the impact spark; <0 = no spark. */
  hitX: number;
  color: number;
  seq: number;
}

/**
 * Pooled slash effects. Basic melee attacks come from `damage` events (source basic/minion/monster, attacker resolved
 * from the snapshot so ranged units and hidden attackers draw nothing); melee skills come from `castFx` events by
 * shape (cone sweep, self-circle spin, dash lunge). All drawing reuses fixed Graphics objects.
 */
export class SlashFx {
  private readonly slots: Slot[] = [];
  private readonly lastBy = new Map<string, number>();
  private readonly offs: (() => void)[];
  private seq = 0;
  private pruneAt = 0;

  constructor(private readonly scene: Phaser.Scene, net: GameNet) {
    for (let i = 0; i < POOL; i++) {
      this.slots.push({ g: null, active: false, mode: 'arc', born: 0, life: 1, r: 0, sweep: 0, width: 4, heavy: false, hitX: -1, color: 0xffffff, seq: 0 });
    }
    this.offs = [net.on('damage', (ev) => this.onDamage(ev)), net.on('castFx', (ev) => this.onCast(ev))];
  }

  private inView(x: number, y: number): boolean {
    const v = this.scene.cameras.main.worldView;
    return x > v.x - CULL && x < v.right + CULL && y > v.y - CULL && y < v.bottom + CULL;
  }

  private acquire(): Slot | null {
    let oldest: Slot | null = null;
    for (const s of this.slots) {
      if (!s.active) return s;
      if (!oldest || s.born < oldest.born) oldest = s;
    }
    return oldest; // pool exhausted: recycle the oldest
  }

  private attackerOf(id: string): (AttackerLike & { team: string }) | undefined {
    const snap = frame.snap;
    if (!snap) return undefined;
    for (const h of snap.heroes) if (h.id === id) return { kind: 'hero', defId: heroIdOf(h), x: h.x, y: h.y, radius: h.radius, team: h.team };
    for (const u of snap.units) if (u.id === id) return { kind: u.kind, defId: u.defId, x: u.x, y: u.y, radius: u.radius, team: u.team };
    return undefined;
  }

  private onDamage(ev: DamageEvent): void {
    const a = this.attackerOf(ev.sourceId);
    const plan = basicSlashPlan(ev, a);
    if (!plan || !a) return;
    if (!this.inView(plan.x, plan.y)) return;
    const now = this.scene.time.now;
    const last = this.lastBy.get(ev.sourceId);
    if (last !== undefined && now - last < MIN_GAP_MS) return;
    this.lastBy.set(ev.sourceId, now);
    let color: number;
    if (a.kind === 'hero') color = heroColor({ defId: a.defId });
    else if (a.kind === 'monster' || a.kind === 'boss') color = monsterLook(a.defId, a.kind).accent;
    else color = teamColor(a.team as 'blue' | 'red' | 'neutral');
    const s = this.acquire();
    if (!s) return;
    this.start(s, 'arc', BASIC_MS, plan.radius, plan.sweep, plan.width, plan.heavy, color);
    s.hitX = Math.hypot(ev.x - plan.x, ev.y - plan.y);
    this.place(s, plan.x, plan.y - 10, plan.angle);
  }

  private onCast(ev: CastFxEvent): void {
    const snap = frame.snap;
    if (!snap) return;
    const caster = snap.heroes.find((h) => h.id === ev.casterId);
    if (!caster) return; // not visible: no FX in the fog
    const plan = skillSlashPlan(ev, skillRefById(ev.skillId)?.skill, casterIsMelee(ev.casterId, snap.heroes));
    if (!plan || !this.inView(plan.x, plan.y)) return;
    const theme = themeFor(ev.fx, ev.skillId, heroColor({ defId: heroIdOf(caster) }));
    const s = this.acquire();
    if (!s) return;
    if (plan.type === 'arc') {
      this.start(s, 'arc', SKILL_MS, plan.radius, plan.sweep, 10, true, theme.main);
      this.place(s, plan.x, plan.y - 12, plan.angle);
    } else if (plan.type === 'spin') {
      this.start(s, 'spin', SKILL_MS + 80, plan.radius, Math.PI * 2, 10, true, theme.main);
      this.place(s, plan.x, plan.y - 12, 0);
    } else {
      const len = Math.hypot(plan.toX - plan.x, plan.toY - plan.y);
      this.start(s, 'lunge', SKILL_MS, len, 0, 8, true, theme.main);
      this.place(s, plan.x, plan.y - 12, Math.atan2(plan.toY - plan.y, plan.toX - plan.x));
    }
  }

  private start(s: Slot, mode: Mode, life: number, r: number, sweep: number, width: number, heavy: boolean, color: number): void {
    s.active = true;
    s.mode = mode;
    s.born = this.scene.time.now;
    s.life = life;
    s.r = r;
    s.sweep = sweep;
    s.width = width;
    s.heavy = heavy;
    s.hitX = -1;
    s.color = color;
    s.seq = ++this.seq;
  }

  private place(s: Slot, x: number, y: number, rot: number): void {
    if (!s.g) s.g = this.scene.add.graphics().setDepth(DEPTH_OVERLAY - 5);
    s.g.setPosition(x, y).setRotation(rot).setVisible(true).setAlpha(1);
    this.draw(s, 0);
  }

  /** Redraws one slot at progress k (0..1). Local frame: pivot at origin, swing direction = +x. */
  private draw(s: Slot, k: number): void {
    const g = s.g;
    if (!g) return;
    g.clear();
    const fade = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5;
    if (s.mode === 'lunge') {
      const head = Math.min(1, k / 0.55) * s.r;
      const tail = Math.max(0, (k - 0.2) / 0.8) * s.r;
      for (let i = -1; i <= 1; i++) {
        const oy = i * s.width * 1.6;
        const t0 = tail + Math.abs(i) * 8;
        if (head <= t0) continue;
        g.lineStyle(s.width * (i === 0 ? 1.4 : 0.7), s.color, 0.55 * fade).lineBetween(t0, oy, head, oy);
        g.lineStyle(i === 0 ? 3 : 2, 0xffffff, 0.9 * fade).lineBetween(t0, oy, head, oy);
      }
      // Arrow-like crescent at the head.
      g.lineStyle(s.width * 0.8, s.color, 0.8 * fade).beginPath().arc(head - s.width * 2.5, 0, s.width * 4, -1.1, 1.1, false).strokePath();
      g.lineStyle(2, 0xffffff, fade).beginPath().arc(head - s.width * 2.5, 0, s.width * 4, -1.1, 1.1, false).strokePath();
      return;
    }
    // arc / spin: a head sweeping across the range with a fading tail behind it.
    const e = Math.min(1, k / 0.6);
    const eased = 1 - (1 - e) * (1 - e);
    const a0 = -s.sweep / 2;
    const headA = a0 + s.sweep * eased;
    const tailA = Math.max(a0, headA - s.sweep * 0.7);
    if (headA - tailA > 0.02) {
      const w = s.width;
      g.lineStyle(w * 2.2, s.color, 0.32 * fade).beginPath().arc(0, 0, s.r, tailA, headA, false).strokePath();
      g.lineStyle(w * 1.2, s.color, 0.75 * fade).beginPath().arc(0, 0, s.r, tailA + (headA - tailA) * 0.3, headA, false).strokePath();
      // White edge flash on the leading part.
      g.lineStyle(Math.max(2, w * 0.45), 0xffffff, 0.95 * fade).beginPath().arc(0, 0, s.r + 1, tailA + (headA - tailA) * 0.55, headA, false).strokePath();
      if (s.heavy) g.lineStyle(w * 0.6, s.color, 0.5 * fade).beginPath().arc(0, 0, s.r * 0.78, tailA + (headA - tailA) * 0.4, headA, false).strokePath();
    }
    // Impact spark at the target once the swing reaches it.
    if (s.hitX >= 0 && k > 0.3 && k < 0.9) {
      const sk = (k - 0.3) / 0.6;
      const al = 1 - sk;
      const r0 = 4 + sk * 6;
      const r1 = 10 + sk * 12;
      g.lineStyle(2, 0xffffff, al);
      for (let i = 0; i < 6; i++) {
        const a = i * 1.0472 + 0.4;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        g.lineBetween(s.hitX + ca * r0, sa * r0, s.hitX + ca * r1, sa * r1);
      }
      g.fillStyle(s.color, 0.6 * al).fillCircle(s.hitX, 0, 5 * (1 - sk) + 1);
    }
  }

  /** Per frame: advance and retire active slashes. */
  sync(): void {
    const now = this.scene.time.now;
    for (const s of this.slots) {
      if (!s.active) continue;
      const k = (now - s.born) / s.life;
      if (k >= 1) {
        s.active = false;
        s.g?.clear().setVisible(false);
        continue;
      }
      this.draw(s, k);
    }
    if (now > this.pruneAt) {
      this.pruneAt = now + 5000;
      for (const [id, t] of this.lastBy) if (now - t > 2000) this.lastBy.delete(id);
    }
  }

  destroy(): void {
    for (const o of this.offs) o();
    for (const s of this.slots) s.g?.destroy();
    this.slots.length = 0;
    this.lastBy.clear();
  }
}
