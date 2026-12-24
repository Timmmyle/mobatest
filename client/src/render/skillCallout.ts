import Phaser from 'phaser';
import type { CastFxEvent } from '@rift/shared';
import type { GameNet, HeroView, Snapshot } from '../net';
import { css, shade } from './colors';
import { DEPTH_FLOAT, DEPTH_GROUND, DEPTH_OVERLAY } from './depth';
import { themeFor, themeOfSkill } from './fxTheme';
import { fxColors } from './skillFx';
import { heroIdOf } from './frameState';
import { heroColor } from './heroInfo';
import { statusTracker } from './statusTracker';
import {
  allyBuffRadius, buffFamily, buffsOf, calloutText, channelPreview, delayedMarkMs, newCasts, Recent, skillOfHero, skillRefById,
  type ChannelPreview,
} from './skillLogic';

const DEDUP_MS = 2500;
const FALLBACK_DELAY_MS = 140;
const LABEL_LIFE_MS = 1100;
/** Vertical step between stacked popups of one caster (several skills used in a row). */
const LABEL_STEP_PX = 20;
const ENEMY_RED = 0xef4444;

interface Fx {
  objs: Phaser.GameObjects.GameObject[];
  born: number;
  life: number;
  tick(k: number): void;
}

interface Mark {
  targetId: string;
  endsAt: number;
  total: number;
  color: number;
  text: Phaser.GameObjects.Text;
  shown: string;
}

/**
 * "Which skill was just used" layer. Every cast (castFx event, or a cooldown that just started for casts with no
 * event: self buffs, zones) gets a skill-name popup with its number over the caster, a pulse at the feet and an
 * outline flash on the body. Also draws the wind-up telegraph of casters, the charge / firing preview of channels
 * and the countdown on delayed marks. Display only.
 */
export class SkillCallouts {
  private readonly recent = new Recent();
  private readonly prevCd = new Map<string, number[]>();
  private readonly pending: { heroId: string; slot: number; at: number }[] = [];
  private readonly fx: Fx[] = [];
  private readonly marks: Mark[] = [];
  private readonly channels = new Map<string, string>();
  /** Live popups per caster: a new one takes the lowest free lane so quick combos never overlap. */
  private readonly labelLanes = new Map<string, { lane: number; until: number }[]>();
  private readonly tele: Phaser.GameObjects.Graphics;
  private readonly off: () => void;
  private snap: Snapshot | null = null;

  constructor(private readonly scene: Phaser.Scene, net: GameNet) {
    this.tele = scene.add.graphics().setDepth(DEPTH_GROUND + 0.45);
    this.off = net.on('castFx', (ev) => this.onFx(ev));
  }

  private heroById(id: string): HeroView | undefined {
    return this.snap?.heroes.find((h) => h.id === id);
  }

  private onFx(ev: CastFxEvent): void {
    const now = this.scene.time.now;
    if (ev.kind === 'zoneTrigger') return;
    if (ev.kind === 'channel') this.channels.set(ev.casterId, ev.skillId);
    if (ev.slot === 0) {
      // Passive proc: only the ones that carry their own event (scatter volley).
      if (!ev.skillId.endsWith('_p') || this.recent.hit(`${ev.casterId}:p`, now, 900)) return;
      this.recent.mark(`${ev.casterId}:p`, now);
      this.popup(ev.casterId, 0, ev.skillId, ev.from.x, ev.from.y);
      return;
    }
    this.cast(ev.casterId, ev.slot, ev.skillId, ev.from.x, ev.from.y);
    if (ev.kind === 'target' && ev.to && delayedMarkMs(skillRefById(ev.skillId)?.skill) > 0) this.addMark(ev);
  }

  /** One cast of skill `slot` by `casterId` (deduplicated: castFx can fire several times per cast). */
  private cast(casterId: string, slot: number, skillId: string, x: number, y: number): void {
    const now = this.scene.time.now;
    const key = `${casterId}:${slot}`;
    if (this.recent.hit(key, now, DEDUP_MS)) return;
    this.recent.mark(key, now);
    this.popup(casterId, slot, skillId, x, y);
    const skill = skillRefById(skillId)?.skill;
    if (!skill) return;
    const buffs = buffsOf(skill);
    if (buffs.length === 0) return;
    const caster = this.heroById(casterId);
    const radius = allyBuffRadius(skill);
    const receivers: string[] = [casterId];
    if (radius > 0 && caster && this.snap) {
      for (const h of this.snap.heroes) {
        if (h.id !== casterId && !h.dead && h.team === caster.team && Math.hypot(h.x - caster.x, h.y - caster.y) <= radius) receivers.push(h.id);
      }
    }
    const b = buffs[0]!;
    for (const id of receivers) statusTracker.addBuff(id, skillId, buffFamily(b.stats), b.durationMs);
  }

  private popup(casterId: string, slot: number, skillId: string, x: number, y: number): void {
    const hero = this.heroById(casterId);
    const ref = skillRefById(skillId);
    const heroId = hero ? heroIdOf(hero) : '';
    const name = ref?.skill.name ?? (heroId ? (skillOfHero(heroId, slot)?.name ?? '') : '');
    const passive = slot === 0 ? (heroId ? this.passiveName(heroId) : '') : '';
    const text = slot === 0 ? calloutText(passive, 0) : name ? calloutText(name, slot) : String(slot);
    const base = hero ? heroColor(hero) : 0xffffff;
    const th = themeFor(undefined, skillId, base);
    const enemy = !!hero && hero.team !== this.snap?.local?.team;
    const px = hero?.x ?? x;
    const py = hero?.y ?? y;
    const h = (hero?.radius ?? 16) * 2;
    const t = this.scene.add
      .text(0, 0, text, { fontFamily: 'monospace', fontSize: '15px', fontStyle: 'bold', color: css(shade(th.main, 1.25)), stroke: enemy ? '#450a0a' : '#000000', strokeThickness: 5 })
      .setOrigin(0.5)
      .setDepth(DEPTH_FLOAT - 10);
    const born = this.scene.time.now;
    const lanes = (this.labelLanes.get(casterId) ?? []).filter((l) => l.until > born);
    let lane = 0;
    while (lanes.some((l) => l.lane === lane)) lane++;
    lanes.push({ lane, until: born + LABEL_LIFE_MS });
    this.labelLanes.set(casterId, lanes);
    const bx = Math.round(px);
    const by = py - h - 46 - lane * LABEL_STEP_PX;
    this.fx.push({
      objs: [t], born, life: LABEL_LIFE_MS,
      tick: (k) => {
        const e = 1 - (1 - k) * (1 - k);
        t.setPosition(bx, Math.round(by - 8 * e)).setAlpha(k < 0.65 ? 1 : 1 - (k - 0.65) / 0.35).setScale(k < 0.12 ? 1.5 - k * 4 : 1);
      },
    });
    // Feet pulse + body outline flash in the skill color.
    const r = hero?.radius ?? 16;
    const g = this.scene.add.graphics().setDepth(DEPTH_OVERLAY - 3).setPosition(bx, Math.round(py));
    const edge = enemy ? ENEMY_RED : th.accent;
    this.fx.push({
      objs: [g], born, life: 380,
      tick: (k) => {
        g.clear();
        g.lineStyle(4 - 2 * k, th.main, 1 - k).strokeEllipse(0, 0, r * (2.4 + 3 * k), r * (1.2 + 1.5 * k));
        g.lineStyle(2, edge, 0.9 * (1 - k)).strokeEllipse(0, 0, r * (1.6 + 1.6 * k), r * (0.8 + 0.8 * k));
        const w = r * 1.8;
        g.lineStyle(3, th.accent, 0.9 * (1 - k)).strokeRoundedRect(-w / 2 - 3 - k * 3, -r * 2 - 3 - k * 3, w + 6 + k * 6, r * 2 + 6 + k * 3, 6);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const d0 = r * (1.3 + k * 1.2);
          g.lineStyle(2, th.accent, 1 - k).lineBetween(Math.cos(a) * d0, Math.sin(a) * d0 * 0.5, Math.cos(a) * (d0 + 8), Math.sin(a) * (d0 + 8) * 0.5);
        }
      },
    });
  }

  private passiveName(heroId: string): string {
    const def = skillRefById(`${heroId}_1`)?.hero;
    return def?.passive.name ?? '';
  }

  private addMark(ev: CastFxEvent): void {
    const skill = skillRefById(ev.skillId)?.skill;
    const total = delayedMarkMs(skill);
    const snap = this.snap;
    if (!snap || !ev.to) return;
    let best: { id: string; d: number } | null = null;
    for (const e of [...snap.heroes, ...snap.units]) {
      const d = Math.hypot(e.x - ev.to.x, e.y - ev.to.y);
      if (!e.dead && d < 60 && (!best || d < best.d)) best = { id: e.id, d };
    }
    if (!best) return;
    const th = themeFor(undefined, ev.skillId, 0xfde047);
    const text = this.scene.add.text(0, 0, '', { fontFamily: 'monospace', fontSize: '14px', fontStyle: 'bold', color: css(th.accent), stroke: '#000000', strokeThickness: 4 }).setOrigin(0.5).setDepth(DEPTH_FLOAT - 20);
    this.marks.push({ targetId: best.id, endsAt: snap.timeMs + total, total, color: th.main, text, shown: '' });
  }

  /** Per frame: cooldown-based cast detection, telegraphs, fx lifetimes. */
  sync(snap: Snapshot): void {
    this.snap = snap;
    const now = this.scene.time.now;
    for (const h of snap.heroes) {
      const casts = newCasts(this.prevCd.get(h.id), h.cooldownEnds, snap.timeMs);
      this.prevCd.set(h.id, h.cooldownEnds.slice());
      for (const slot of casts) this.pending.push({ heroId: h.id, slot, at: now + FALLBACK_DELAY_MS });
    }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]!;
      if (p.at > now) continue;
      this.pending.splice(i, 1);
      const h = this.heroById(p.heroId);
      const skill = h ? skillOfHero(heroIdOf(h), p.slot) : undefined;
      if (h && skill) this.cast(h.id, p.slot, skill.id, h.x, h.y);
    }
    this.drawTelegraphs(snap, now);
    this.drawMarks(snap);
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]!;
      const k = (now - f.born) / f.life;
      if (k >= 1) {
        for (const o of f.objs) o.destroy();
        this.fx.splice(i, 1);
      } else f.tick(k);
    }
  }

  private colorOf(h: HeroView): { main: number; accent: number } {
    const enemy = h.team !== this.snap?.local?.team;
    const c = fxColors(h.id);
    return enemy ? { main: ENEMY_RED, accent: 0xfca5a5 } : { main: c.fill, accent: 0xffffff };
  }

  private channelOf(h: HeroView): { skillId: string; prev: ChannelPreview } | null {
    const id = heroIdOf(h);
    const known = this.channels.get(h.id);
    const tryId = (sid: string): { skillId: string; prev: ChannelPreview } | null => {
      const ref = skillRefById(sid);
      if (!ref) return null;
      const prev = channelPreview(ref.skill);
      return prev.kind === 'none' ? null : { skillId: sid, prev };
    };
    if (known) {
      const r = tryId(known);
      if (r) return r;
    }
    for (let s = 1; s <= 3; s++) {
      const sk = skillOfHero(id, s);
      const r = sk ? tryId(sk.id) : null;
      if (r) return r;
    }
    return null;
  }

  private drawTelegraphs(snap: Snapshot, now: number): void {
    const g = this.tele;
    g.clear();
    for (const h of snap.heroes) {
      if (h.dead) continue;
      const hid = heroIdOf(h);
      // Wind-up of a skill with a cast time: the hit area grows in front of the caster.
      const cu = h.castingUntil ?? 0;
      const slot = h.castingSlot ?? 0;
      if (cu > snap.timeMs && slot > 0) {
        const sk = skillOfHero(hid, slot);
        const total = sk?.castTimeMs ?? 0;
        if (sk && total > 0) {
          const p = Phaser.Math.Clamp(1 - (cu - snap.timeMs) / total, 0, 1);
          const col = this.colorOf(h);
          const ind = sk.indicator;
          g.fillStyle(col.main, 0.14 + 0.12 * p).lineStyle(2, col.accent, 0.8);
          if (ind.shape === 'line') {
            g.save().translateCanvas(h.x, h.y).rotateCanvas(h.facing);
            g.fillRect(0, -ind.width / 2, ind.length * p, ind.width).strokeRect(0, -ind.width / 2, ind.length, ind.width);
            g.restore();
          } else if (ind.shape === 'cone') {
            const half = Phaser.Math.DegToRad(ind.angleDeg) / 2;
            g.beginPath().moveTo(h.x, h.y).arc(h.x, h.y, ind.radius * p, h.facing - half, h.facing + half, false).closePath().fillPath();
            g.beginPath().moveTo(h.x, h.y).arc(h.x, h.y, ind.radius, h.facing - half, h.facing + half, false).closePath().strokePath();
          } else if (ind.shape === 'self' && ind.radius) {
            g.fillCircle(h.x, h.y, ind.radius * p).strokeCircle(h.x, h.y, ind.radius);
          }
        }
      }
      // Channel: charge-up toward a beam, or a firing ring.
      const ch = h.channelUntil ?? 0;
      if (ch > snap.timeMs) {
        const info = this.channelOf(h);
        if (info && info.prev.kind !== 'none') this.drawChannel(g, h, info, ch, snap.timeMs, now);
      }
    }
  }

  private drawChannel(g: Phaser.GameObjects.Graphics, h: HeroView, info: { skillId: string; prev: ChannelPreview }, until: number, timeMs: number, now: number): void {
    const prev = info.prev;
    // Same palette as the shot itself; an enemy's channel stays red as a warning.
    const enemy = h.team !== this.snap?.local?.team;
    const col = (enemy ? null : themeOfSkill(info.skillId)) ?? this.colorOf(h);
    const total = Math.max(300, prev.kind === 'none' ? 1 : prev.durationMs);
    const p = Phaser.Math.Clamp(1 - (until - timeMs) / total, 0, 1);
    const cx = h.x;
    const cy = h.y;
    const dx = Math.cos(h.facing);
    const dy = Math.sin(h.facing);
    if (prev.kind === 'beam') {
      const len = Math.min(prev.length, 3000);
      // Aim lane: thin at first, thickening to the real width as the charge completes.
      const w = Math.max(3, prev.width * p);
      g.save().translateCanvas(cx, cy).rotateCanvas(h.facing);
      g.fillStyle(col.main, 0.1 + 0.2 * p).fillRect(0, -w / 2, len, w);
      g.lineStyle(2, col.accent, 0.35 + 0.5 * p).strokeRect(0, -prev.width / 2, len, prev.width);
      g.lineStyle(2 + 4 * p, col.accent, 0.6 + 0.4 * p).lineBetween(0, 0, len, 0);
      g.restore();
      // Charge orb at the muzzle with particles spiralling in.
      const orb = prev.shot ? 3 + 5 * p : 8 + 26 * p; // a rifle only glows at the muzzle
      const mx = cx + dx * 26;
      const my = cy - 22 + dy * 26;
      g.fillStyle(col.main, 0.35).fillCircle(mx, my, orb * 1.6);
      g.fillStyle(col.accent, 0.95).fillCircle(mx, my, orb);
      g.lineStyle(2, col.main, 1).strokeCircle(mx, my, orb * 1.25);
      for (let i = 0; i < 8; i++) {
        const a = now / 180 + (i / 8) * Math.PI * 2;
        const d = (1 - ((now / 500 + i / 8) % 1)) * (50 + 30 * p);
        g.fillStyle(col.accent, 0.9).fillCircle(mx + Math.cos(a) * d, my + Math.sin(a) * d * 0.7, 2.5);
      }
      // Ground ring that closes in as it completes.
      g.lineStyle(3, col.accent, 0.9).strokeEllipse(cx, cy, 120 * (1 - 0.5 * p), 60 * (1 - 0.5 * p));
    } else {
      // Sustained fire: spinning dashed ring and a muzzle glow in front.
      for (let i = 0; i < 10; i++) {
        const a = now / 140 + (i / 10) * Math.PI * 2;
        g.fillStyle(col.main, 0.9).fillRect(cx + Math.cos(a) * 46 - 2, cy + Math.sin(a) * 23 - 2, 4, 4);
      }
      g.lineStyle(2, col.accent, 0.6).strokeEllipse(cx, cy, 92, 46);
      g.lineStyle(3, col.accent, 0.5).lineBetween(cx + dx * 30, cy - 18 + dy * 30, cx + dx * 120, cy - 18 + dy * 120);
      g.fillStyle(col.accent, 0.5 + 0.4 * Math.sin(now / 40)).fillCircle(cx + dx * 28, cy - 18 + dy * 28, 6);
      g.lineStyle(4, col.main, 0.9).beginPath().arc(cx, cy, 52, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - p), false).strokePath();
    }
  }

  private drawMarks(snap: Snapshot): void {
    const g = this.tele;
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i]!;
      const left = m.endsAt - snap.timeMs;
      const t = [...snap.heroes, ...snap.units].find((e) => e.id === m.targetId);
      if (left <= 0 || !t || t.dead) {
        if (left <= 0 && t) this.burstAt(t.x, t.y, m.color);
        m.text.destroy();
        this.marks.splice(i, 1);
        continue;
      }
      const r = (t.radius ?? 16) * 1.9;
      const p = 1 - left / m.total;
      const y = t.y - (t.radius ?? 16) * 2 - 8;
      // Countdown ring around the target's feet + a sweeping arc, the remaining seconds above its head.
      g.lineStyle(3, m.color, 0.9).strokeEllipse(t.x, t.y, r * 2, r);
      g.lineStyle(5, 0xffffff, 0.95).beginPath().arc(t.x, t.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p, false).strokePath();
      g.fillStyle(m.color, 0.12 + 0.18 * p).fillEllipse(t.x, t.y, r * 2, r);
      const s = (left / 1000).toFixed(1);
      if (s !== m.shown) {
        m.shown = s;
        m.text.setText(s);
      }
      m.text.setPosition(Math.round(t.x), Math.round(y - 30));
    }
  }

  /** Detonation of a delayed mark (the damage itself is the server's). */
  private burstAt(x: number, y: number, color: number): void {
    const g = this.scene.add.graphics().setDepth(DEPTH_OVERLAY - 3).setPosition(Math.round(x), Math.round(y));
    this.fx.push({
      objs: [g], born: this.scene.time.now, life: 420,
      tick: (k) => {
        g.clear();
        g.lineStyle(5 - 3 * k, color, 1 - k).strokeCircle(0, 0, 20 + 70 * k);
        g.fillStyle(0xffffff, 0.8 * (1 - k)).fillCircle(0, -14, 18 * (1 - k));
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          g.lineStyle(3, color, 1 - k).lineBetween(Math.cos(a) * 18, -14 + Math.sin(a) * 18, Math.cos(a) * (28 + 40 * k), -14 + Math.sin(a) * (28 + 40 * k));
        }
      },
    });
  }

  destroy(): void {
    this.off();
    this.tele.destroy();
    for (const f of this.fx) for (const o of f.objs) o.destroy();
    for (const m of this.marks) m.text.destroy();
    this.fx.length = 0;
    this.marks.length = 0;
  }
}
