import Phaser from 'phaser';
import { HEROES } from '@rift/shared';
import type { EntityView, HeroView } from '../net';
import { heroIdOf, attackingAtOf, castingUntilOf, channelUntilOf } from './frameState';
import { teamColor, NEUTRAL_COLOR, css, shade } from './colors';
import { defOf, heroColor } from './heroInfo';
import { monsterLook } from './monsterInfo';
import { structureBox } from './structureRenderer';
import { aimState } from './frameState';
import { envScale, envTexture } from './envArt';
import { ENV_SCALE, unitArt, type UnitArt } from './envFiles';
import { HeroRig, rigFor } from './heroRig';
import { RIGS, servantLean, swingAt } from './rigPose';
import { PAD, bodyTexture, minionTexture, skeletonTexture, faceTexture, lockTexture, ringTexture, whiteKey } from './bake';
import { DEPTH_GROUND, DEPTH_OVERLAY, tallDepth } from './depth';
import type { MapView } from './mapRenderer';
import { diffVisible } from './fxLogic';
import { smokePuff } from './smoke';
import { recallCompleted, recallProgress } from './recallLogic';
import { RecallFx } from './recallFx';
import { StatusFx, drawStatusIcon } from './statusFx';
import type { StatusLook } from './skillLogic';

const LUNGE_MS = 220;
const FLASH_MS = 160;
const MINION_LUNGE_MS = 160;
const GHOST_MS = 320;
const LAST_HIT_COLOR = 0xfde047;
const STEALTH_ALPHA = 0.4;

/** Per-frame context the sprites need from the local player. */
export interface SyncCtx {
  myTeam: string | null;
  localId: string;
  /** Rough local basic-attack damage for the last-hit hint (0 = no hint). Display only. */
  lastHitDmg?: number;
}

function isHero(e: EntityView): e is HeroView {
  return e.kind === 'hero';
}

function heroLabel(h: HeroView): string {
  return `${h.isBot ? '[BOT] ' : ''}${h.name}`;
}

/** Towers and nexus are drawn by StructureLayer, not by EntityLayer. */
export function isStatic(e: EntityView): boolean {
  return e.kind === 'tower' || e.kind === 'nexus';
}

function radiusOf(e: EntityView): number {
  if (e.radius !== undefined && e.radius > 0) return e.radius;
  switch (e.kind) {
    case 'hero': return 16;
    case 'minion': return 9;
    case 'summon': return 10;
    case 'monster': return 13;
    case 'boss':
    case 'herald': return 30;
    case 'tower': return 22;
    case 'nexus': return 38;
  }
}

export interface BodyBox { x0: number; y0: number; x1: number; y1: number; height: number }

/** Click/occlusion area of a standing body in world px (feet at e.x, e.y). */
export function bodyBox(e: EntityView): BodyBox {
  if (e.kind === 'tower' || e.kind === 'nexus') {
    const b = structureBox(e);
    return { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, height: b.y1 - b.y0 };
  }
  const rig = isHero(e) ? RIGS[heroIdOf(e)] : undefined;
  const art = isHero(e) ? null : unitArt(e);
  const r = radiusOf(e);
  const h = rig ? rig.height * rig.scale : art ? art.h * art.scale : r * 2;
  const half = rig ? (rig.width * rig.scale) / 2 : art ? art.w * art.scale * 0.42 : r * 0.95;
  return { x0: e.x - half, x1: e.x + half, y0: e.y - h, y1: e.y + r * 0.35, height: h };
}

function paintBody(g: Phaser.GameObjects.Graphics, w: number, h: number, fill: number, alpha: number, outline: boolean): void {
  const rad = Math.min(w / 2, h / 3);
  g.fillStyle(fill, alpha);
  g.fillRoundedRect(-w / 2, -h, w, h, rad);
  if (outline) {
    g.lineStyle(2, 0x000000, 0.85);
    g.strokeRoundedRect(-w / 2, -h, w, h, rad);
  }
}

const summonWindup = (defId: string): number =>
  Object.values(HEROES).flatMap((h) => h.summons ?? []).find((s) => s.id === defId)?.basicAttack.windupMs ?? 250;

interface GhostInfo { bodyKey: string; bodyOrigY: number; scale: number; flip: boolean; x: number; y: number }

/** Drawn units have no windup in the snapshot: time from the start of the blow to its hit. */
const MINION_WINDUP_MS = 200;
const MONSTER_WINDUP_MS = 300;

/** Sprite parts are baked canvas textures (see bake.ts) so 100 entities cost images, not per-frame path drawing. */
class EntitySprite {
  readonly ring: Phaser.GameObjects.Image;
  readonly lockMark: Phaser.GameObjects.Image;
  readonly body: Phaser.GameObjects.Container;
  readonly overlay: Phaser.GameObjects.Container;
  private readonly flashI: Phaser.GameObjects.Image;
  private readonly lockBox: Phaser.GameObjects.Image;
  private readonly face: Phaser.GameObjects.Image;
  private readonly barBg: Phaser.GameObjects.Image;
  private readonly barFill: Phaser.GameObjects.Image;
  private readonly barShield: Phaser.GameObjects.Image;
  private silhouette: Phaser.GameObjects.Graphics | null = null;
  private nameText: Phaser.GameObjects.Text | null = null;
  private nameShown = '';
  private discText: Phaser.GameObjects.Text | null = null;
  /** Hero is channelling a recall (for the burst when it completes). */
  recalling = false;
  private statusG: Phaser.GameObjects.Graphics | null = null;
  private readonly fx: StatusFx;
  private legend: readonly StatusLook[] = [];
  private statusDrawn = false;
  private readonly castBg: Phaser.GameObjects.Image | null = null;
  private readonly castFill: Phaser.GameObjects.Image | null = null;
  private castUntil = 0;
  private castTotal = 1;
  private readonly r: number;
  private readonly w: number;
  private readonly h: number;
  private readonly barW: number;
  private lastX = NaN;
  private lastY = NaN;
  private phase = 0;
  private fall = 0;
  private flashAt = -1e9;
  private lockShown = false;
  private lastInvuln: boolean | undefined = undefined;
  private readonly barColor: number;
  private readonly isMinion: boolean;
  private readonly barH: number;
  private lastHit = false;
  /** Hero drawn from separate pictures; null = placeholder body. */
  private readonly rig: HeroRig | null = null;
  /** Drawn unit of the environment art: a front and a back picture, both looking right. */
  private readonly unit: UnitArt | null = null;
  private unitBack = false;
  private readonly bodyScale: number = 1;
  /** Servant, minion or monster drawn as one picture (looks right). */
  private readonly drawnBody: Phaser.GameObjects.Image | null = null;
  private drawnFlip = false;
  private readonly windupMs: number = 0;
  private bodyKey: string;
  private readonly bodyOrigY: number;
  x = 0;
  y = 0;
  seen = true;

  constructor(private readonly scene: Phaser.Scene, e: EntityView) {
    const r = (this.r = radiusOf(e));
    const hero = isHero(e);
    const rigDef = hero ? rigFor(scene, heroIdOf(e)) : null;
    const art = hero ? null : unitArt(e);
    this.unit = art && envTexture(scene, art.front) && envTexture(scene, art.back) ? art : null;
    const w = (this.w = rigDef ? rigDef.width * rigDef.scale * 0.9 : this.unit ? this.unit.w * this.unit.scale * 0.8 : r * 1.8);
    const h = (this.h = rigDef ? rigDef.height * rigDef.scale : this.unit ? this.unit.h * this.unit.scale : r * 2);
    const team = teamColor(e.team);
    const minion = (this.isMinion = e.kind === 'minion');
    this.barW = minion ? 28 : Math.max(30, r * 2.25);
    this.barH = minion ? 4 : 5;
    this.barColor = team;
    this.x = e.x;
    this.y = e.y;
    this.fx = new StatusFx(scene);

    // Ground layer: shadow + team ring (flat ellipse, 0.5 aspect) and the lock mark.
    this.ring = scene.add.image(e.x, e.y, ringTexture(scene, minion && this.unit ? r * 1.25 : r, team).key).setDepth(DEPTH_GROUND + 0.2);
    this.lockMark = scene.add.image(e.x, e.y, lockTexture(scene, r)).setDepth(DEPTH_GROUND + 0.3).setVisible(false);

    // Standing body.
    const mon = e.kind === 'monster' || e.kind === 'boss' ? monsterLook(e.defId, e.kind) : null;
    const herald = e.kind === 'herald';
    const fill = hero ? heroColor(e) : mon ? mon.fill : herald ? shade(team, 0.8) : e.team === 'neutral' ? NEUTRAL_COLOR : team;
    const emblemId = hero ? heroIdOf(e) : '';
    const ch = herald ? 'S' : mon ? mon.letter : (hero ? (defOf(e)?.name ?? (e as HeroView).name ?? e.defId) : e.kind).charAt(0).toUpperCase();
    // Monsters get an accent stripe instead of a team stripe; the herald a golden one.
    const stripe = herald ? 0xfde047 : mon ? mon.accent : team;
    const anchorY = (t: { h: number }) => (t.h - PAD) / t.h;
    const bt = minion
      ? minionTexture(scene, w, h, fill, team, e.defId === 'ranged' ? 'ranged' : 'melee')
      : e.kind === 'summon' && e.defId.includes('skeleton')
        ? skeletonTexture(scene, w, h, team)
        : bodyTexture(scene, w, h, fill, stripe, ch, 'normal', emblemId);
    this.bodyKey = bt.key;
    this.bodyOrigY = anchorY(bt);
    const bodyI = scene.add.image(0, 0, bt.key).setOrigin(0.5, anchorY(bt));
    const ft = bodyTexture(scene, w, h, fill, stripe, ch, 'flash');
    this.flashI = scene.add.image(0, 0, ft.key).setOrigin(0.5, anchorY(ft)).setAlpha(0);
    if (bt.drawn) {
      this.drawnBody = bodyI;
      this.windupMs = summonWindup(e.defId);
      this.flashI.setTexture(bt.key).setOrigin(0.5, anchorY(bt)).setTintFill(0xffffff);
    }
    if (this.unit) {
      this.drawnBody = bodyI;
      this.windupMs = minion ? MINION_WINDUP_MS : MONSTER_WINDUP_MS;
      this.bodyScale = envScale * (this.unit.scale / ENV_SCALE);
      this.bodyKey = envTexture(scene, this.unit.front) ?? bt.key;
      this.bodyOrigY = this.unit.originY;
      for (const img of [bodyI, this.flashI]) img.setTexture(this.bodyKey).setOrigin(0.5, this.bodyOrigY).setScale(this.bodyScale);
      this.flashI.setTintFill(0xffffff);
    }
    const lt = bodyTexture(scene, w, h, fill, stripe, ch, 'lock');
    this.lockBox = scene.add.image(0, 0, lt.key).setOrigin(0.5, anchorY(lt)).setVisible(false);
    this.face = scene.add.image(0, -h * 0.72, faceTexture(scene));
    this.body = scene.add.container(e.x, e.y, [bodyI, this.flashI, this.face, this.lockBox]);

    if (rigDef) {
      this.rig = new HeroRig(scene, heroIdOf(e), rigDef);
      this.windupMs = defOf(e)?.basicAttack.windupMs ?? 0;
      for (const o of [bodyI, this.flashI, this.face, this.lockBox]) o.setVisible(false);
      this.body.add(this.rig.root);
    }

    // Overlay: hp bar and name follow the body height.
    const white = whiteKey(scene);
    const by = minion ? -h - 7 : bt.drawn ? PAD * 2 - bt.h - 8 : -h - 10;
    this.barBg = scene.add.image(-this.barW / 2 - 1, by - 1, white).setOrigin(0, 0).setTint(0x000000).setAlpha(0.75);
    this.barBg.setDisplaySize(this.barW + 2, this.barH + 2);
    this.barFill = scene.add.image(-this.barW / 2, by, white).setOrigin(0, 0).setTint(team);
    this.barShield = scene.add.image(-this.barW / 2, by - 3, white).setOrigin(0, 0).setTint(0xe5e7eb).setVisible(false);
    const items: Phaser.GameObjects.GameObject[] = [this.barBg, this.barFill, this.barShield];
    if (mon && mon.cls !== 'normal') {
      items.push(
        scene.add
          .text(0, -h - 20, mon.name, {
            fontFamily: 'monospace', fontSize: mon.cls === 'boss' ? '14px' : '11px', color: css(mon.accent), stroke: '#000000', strokeThickness: 3,
          })
          .setOrigin(0.5),
      );
    }
    if (herald) {
      items.push(scene.add.text(0, -h - 20, 'Sứ Giả', { fontFamily: 'monospace', fontSize: '12px', color: css(0xfde047), stroke: '#000000', strokeThickness: 3 }).setOrigin(0.5));
    }
    if (hero) {
      this.nameShown = heroLabel(e as HeroView);
      this.nameText = scene.add
        .text(0, -h - 20, this.nameShown, { fontFamily: 'monospace', fontSize: '12px', color: '#ffffff', stroke: '#000000', strokeThickness: 3 })
        .setOrigin(0.5);
      this.discText = scene.add
        .text(0, -h - 20, '(!)', { fontFamily: 'monospace', fontSize: '12px', color: '#f87171', stroke: '#000000', strokeThickness: 3, fontStyle: 'bold' })
        .setOrigin(0, 0.5)
        .setVisible(false);
      items.push(this.nameText, this.discText);
    }
    if (hero) {
      // Cast / channel bar just above the body, under the hp bar.
      this.castBg = scene.add.image(-this.barW / 2 - 1, -h - 5, white).setOrigin(0, 0).setTint(0x000000).setAlpha(0.7).setVisible(false);
      this.castBg.setDisplaySize(this.barW + 2, 5);
      this.castFill = scene.add.image(-this.barW / 2, -h - 4, white).setOrigin(0, 0).setVisible(false);
      items.push(this.castBg, this.castFill);
    }
    this.statusG = scene.add.graphics();
    items.push(this.statusG);
    this.overlay = scene.add.container(e.x, e.y, items).setDepth(DEPTH_OVERLAY);

    if (hero && (e as HeroView).isLocal) {
      this.silhouette = scene.add.graphics().setDepth(DEPTH_OVERLAY - 1).setVisible(false);
      paintBody(this.silhouette, w, h, team, 0.35, false);
      this.silhouette.lineStyle(2, 0xffffff, 0.95);
      this.silhouette.strokeRoundedRect(-w / 2, -h, w, h, Math.min(w / 2, h / 3));
      this.silhouette.lineStyle(2, team, 1);
      this.silhouette.strokeRoundedRect(-w / 2 - 2, -h - 2, w + 4, h + 4, Math.min(w / 2, h / 3) + 2);
    }
  }

  get isMinionSprite(): boolean {
    return this.isMinion;
  }

  /** Plain copy of what a death ghost needs (the sprite itself gets destroyed). */
  ghostInfo(): GhostInfo {
    return { bodyKey: this.bodyKey, bodyOrigY: this.bodyOrigY, scale: this.bodyScale, flip: this.drawnFlip, x: this.x, y: this.y };
  }

  flash(now: number): void {
    this.flashAt = now;
  }

  cast(slot: 1 | 2 | 3, now: number, travelMs: number, channel: boolean): void {
    this.rig?.cast(slot, now, travelMs, channel);
  }

  /** True when the unit must not be drawn at all (enemy in stealth). */
  update(e: EntityView, timeMs: number, now: number, locked: boolean, view: MapView, ctx: SyncCtx): void {
    const x = Math.round(e.x);
    const y = Math.round(e.y);
    this.x = x;
    this.y = y;
    const dead = e.dead;

    // Walk bob: advance a phase while the position changes.
    if (!Number.isNaN(this.lastX)) {
      const moved = Math.hypot(e.x - this.lastX, e.y - this.lastY);
      if (moved > 0.3) this.phase += 0.35;
      else this.phase = 0;
    }
    this.lastX = e.x;
    this.lastY = e.y;
    const bob = this.unit?.floats && !dead ? 5 + Math.sin(now / 420) * 4 : this.phase > 0 && !this.rig ? Math.abs(Math.sin(this.phase)) * 3 : 0;
    const sf = this.fx.update({ e, x, y, timeMs, now, r: this.r, w: this.w, h: this.h, dead, moving: this.phase > 0 });
    this.legend = sf.looks;
    const lift = Math.round(sf.lift);

    // Attack lunge toward facing.
    let ox = 0;
    let oy = 0;
    const since = timeMs - attackingAtOf(e);
    const lungeMs = this.isMinion ? MINION_LUNGE_MS : LUNGE_MS;
    if (this.rig) {
      const aimed = aimState.slot !== 0 && e.id === ctx.localId;
      this.rig.update({
        x: e.x, y: e.y, facing: e.facing, dead, timeMs, now, attackingAt: attackingAtOf(e), windupMs: this.windupMs,
        casting: castingUntilOf(e) > timeMs,
        channelling: channelUntilOf(e) > timeMs,
        slot: aimed ? aimState.slot : castingUntilOf(e) > timeMs && isHero(e) ? (e.castingSlot ?? 0) : 0,
        aim: aimed ? Math.atan2(aimState.y - e.y, aimState.x - e.x) : null,
      });
      this.rig.setHit(now - this.flashAt);
      ox = Math.cos(e.facing) * this.rig.strike * 9;
      oy = Math.sin(e.facing) * this.rig.strike * 6;
    } else if (this.drawnBody) {
      const swing = dead ? 0 : swingAt(since, this.windupMs);
      if (Math.abs(Math.cos(e.facing)) > 0.05) this.drawnFlip = Math.cos(e.facing) < 0;
      if (this.unit) this.showView(this.unit, Math.sin(e.facing));
      // Big bodies lean less, or their heads would fly about.
      const calm = this.unit && !this.isMinion ? 0.4 : 1;
      const lean = servantLean(this.phase, swing) * calm * (this.drawnFlip ? -1 : 1);
      for (const img of [this.drawnBody, this.flashI]) img.setFlipX(this.drawnFlip).setRotation(lean);
      ox = Math.cos(e.facing) * Math.max(-0.3, swing) * 11;
      oy = Math.sin(e.facing) * Math.max(-0.3, swing) * 8;
    } else if (!dead && since >= 0 && since < lungeMs) {
      const k = Math.sin((Math.PI * since) / lungeMs) * (this.isMinion ? 5 : 9);
      ox = Math.cos(e.facing) * k;
      oy = Math.sin(e.facing) * k * 0.7;
    }

    this.ring.setPosition(x, y);
    this.lockMark.setPosition(x, y);
    this.body.setPosition(Math.round(x + ox), Math.round(y + oy - bob - lift));
    this.body.setDepth(tallDepth(y));
    this.overlay.setPosition(x, y - lift);
    const stealthed = !dead && e.statuses.some((st) => st.type === 'stealth' && st.endsAt > timeMs);
    const hideAll = stealthed && e.id !== ctx.localId && e.team !== ctx.myTeam;
    const stealthA = stealthed ? STEALTH_ALPHA : 1;
    this.overlay.setVisible(!dead && !hideAll);
    this.body.setVisible(!hideAll);
    this.ring.setVisible(!hideAll);

    // Death: fall sideways and fade.
    const targetFall = dead ? (Math.cos(e.facing) >= 0 ? -1 : 1) * (Math.PI / 2) : 0;
    this.fall += (targetFall - this.fall) * 0.25;
    this.body.setRotation(this.fall);

    const inBush = !dead && view.inBush(e.x, e.y);
    this.body.setAlpha((dead ? 0.35 : inBush ? 0.5 : 1) * stealthA * (sf.ghost ? 0.55 : 1));
    this.ring.setAlpha((dead ? 0 : inBush ? 0.5 : 1) * stealthA * (0.4 + 0.6 * sf.shadow)).setScale(sf.shadow);

    // Face dots shift toward facing and hide when looking away (north).
    this.face.setX(Math.round(Math.cos(e.facing) * this.r * 0.4));
    this.face.setVisible(!this.rig && !this.drawnBody && Math.sin(e.facing) > -0.5);

    this.flashI.setAlpha(Math.max(0, 1 - (now - this.flashAt) / FLASH_MS) * 0.8);

    if (locked !== this.lockShown) {
      this.lockShown = locked;
      this.lockMark.setVisible(locked);
      this.lockBox.setVisible(locked && !this.rig && !this.drawnBody);
    }

    if (this.silhouette) {
      const hidden = !dead && view.isOccluded(e.x, e.y, this.h);
      this.silhouette.setVisible(hidden);
      if (hidden) this.silhouette.setPosition(x, y);
    }

    if (this.nameText && isHero(e)) {
      const lab = heroLabel(e);
      if (lab !== this.nameShown) {
        this.nameShown = lab;
        this.nameText.setText(lab);
      }
      const off = !e.connected && !e.isBot;
      this.discText?.setVisible(off);
      if (off) this.discText?.setX(Math.round(this.nameText.width / 2 + 3));
    }
    this.updateCastBar(e, timeMs);
    this.updateStatuses(e, timeMs, now, dead);

    const frac = e.maxHp > 0 ? Phaser.Math.Clamp(e.hp / e.maxHp, 0, 1) : 0;
    if (e.invulnerable !== this.lastInvuln) {
      this.lastInvuln = e.invulnerable;
      this.barFill.setTint(e.invulnerable ? 0x6b7280 : this.barColor);
    }
    this.barFill.setDisplaySize(Math.max(0.001, Math.round(this.barW * frac)), this.barH);
    if (this.isMinion) {
      // Last-hit hint: bright bar frame when an enemy minion is within one basic attack of dying.
      const dmg = ctx.lastHitDmg ?? 0;
      const lh = !dead && e.team !== ctx.myTeam && dmg > 0 && e.hp > 0 && e.hp <= dmg;
      if (lh !== this.lastHit) {
        this.lastHit = lh;
        this.barBg.setTint(lh ? LAST_HIT_COLOR : 0x000000).setAlpha(lh ? 1 : 0.75);
      }
    }
    this.barFill.setVisible(frac > 0);
    const sh = e.shield > 0 && e.maxHp > 0;
    this.barShield.setVisible(sh);
    if (sh) this.barShield.setDisplaySize(Math.round(this.barW * Math.min(1, e.shield / e.maxHp)), 2);
  }

  /** Front or back picture; the small dead zone keeps it from flickering when the unit looks straight sideways. */
  private showView(unit: UnitArt, up: number): void {
    const back = this.unitBack ? up < -0.15 : up < -0.4;
    if (back === this.unitBack) return;
    this.unitBack = back;
    this.bodyKey = envTexture(this.scene, back ? unit.back : unit.front) ?? this.bodyKey;
    this.drawnBody?.setTexture(this.bodyKey);
    this.flashI.setTexture(this.bodyKey);
  }

  private updateCastBar(e: EntityView, timeMs: number): void {
    if (!this.castBg || !this.castFill) return;
    const channel = channelUntilOf(e);
    const cast = castingUntilOf(e);
    const rp = isHero(e) && !e.dead ? recallProgress(e.recallStartAt, e.recallEndsAt, timeMs) : -1;
    this.recalling = rp >= 0;
    if (rp >= 0 && channel <= timeMs && cast <= timeMs) {
      this.castBg.setVisible(true);
      this.castFill.setVisible(true).setTint(0xbfdbfe);
      this.castFill.setDisplaySize(Math.max(1, Math.round(this.barW * rp)), 3);
      this.castUntil = 0;
      return;
    }
    const until = channel > timeMs ? channel : cast > timeMs ? cast : 0;
    if (until === 0 || e.dead) {
      this.castBg.setVisible(false);
      this.castFill.setVisible(false);
      this.castUntil = 0;
      return;
    }
    if (until !== this.castUntil) {
      this.castUntil = until;
      this.castTotal = Math.max(1, until - timeMs);
    }
    const isChannel = channel > timeMs;
    const left = Phaser.Math.Clamp((until - timeMs) / this.castTotal, 0, 1);
    const f = isChannel ? left : 1 - left;
    this.castBg.setVisible(true);
    this.castFill.setVisible(true).setTint(isChannel ? 0x22d3ee : 0xfacc15);
    this.castFill.setDisplaySize(Math.max(1, Math.round(this.barW * f)), 3);
  }

  /** Status icons above the head plus a blue outline while shielded. Redrawn only while something is shown. */
  private updateStatuses(e: EntityView, timeMs: number, now: number, dead: boolean): void {
    const g = this.statusG;
    if (!g) return;
    const active = dead ? [] : this.legend;
    const shielded = !dead && e.shield > 0;
    const stone = false; // Gorrum's Hóa đá is now an enemy-slow ring (skillFx), not a self status
    const stealthGlow = !dead && e.statuses.some((st) => st.type === 'stealth' && st.endsAt > timeMs);
    const recalling = !dead && this.recalling;
    let hasRed = false;
    let hasBlue = false;
    if (!dead && e.buffs) {
      for (const b of e.buffs) {
        if (b.endsAt <= timeMs) continue;
        if (b.id === 'red') hasRed = true;
        else if (b.id === 'blue') hasBlue = true;
      }
    }
    if (active.length === 0 && !shielded && !stone && !stealthGlow && !recalling && !hasRed && !hasBlue) {
      if (this.statusDrawn) {
        g.clear();
        this.statusDrawn = false;
      }
      return;
    }
    this.statusDrawn = true;
    g.clear();
    if (shielded) {
      const rad = Math.min(this.w / 2, this.h / 3);
      const sp = 0.75 + Math.sin(now / 160) * 0.2;
      g.fillStyle(0x60a5fa, 0.12 * sp).fillRoundedRect(-this.w / 2 - 3, -this.h - 3, this.w + 6, this.h + 6, rad + 2);
      g.lineStyle(3, 0x60a5fa, sp);
      g.strokeRoundedRect(-this.w / 2 - 3, -this.h - 3, this.w + 6, this.h + 6, rad + 2);
      g.lineStyle(1, 0xffffff, 0.7 * sp).strokeRoundedRect(-this.w / 2 - 6, -this.h - 6, this.w + 12, this.h + 12, rad + 4);
      const gl = ((now / 700) % 1) * (this.w + 6);
      g.fillStyle(0xffffff, 0.8).fillRect(-this.w / 2 - 3 + gl, -this.h - 4, 4, 3);
    }
    if (stone) {
      // Rock shell: chunky grey plates around the body.
      const w = this.w;
      const h = this.h;
      g.fillStyle(0x78716c, 0.45).fillRoundedRect(-w / 2 - 5, -h - 5, w + 10, h + 8, 6);
      g.lineStyle(3, 0x44403c, 1).strokeRoundedRect(-w / 2 - 5, -h - 5, w + 10, h + 8, 6);
      g.lineStyle(2, 0xa8a29e, 0.9);
      g.lineBetween(-w / 2 - 5, -h * 0.65, -w / 4, -h * 0.55).lineBetween(w / 2 + 5, -h * 0.35, w / 4, -h * 0.45).lineBetween(-w / 6, -h - 5, 0, -h * 0.8);
    }
    if (stealthGlow) {
      // Own / allied stealth: soft violet rim (the body itself is drawn at low alpha).
      const rad = Math.min(this.w / 2, this.h / 3);
      g.lineStyle(3, 0xa78bfa, 0.55 + Math.sin(now / 250) * 0.15);
      g.strokeRoundedRect(-this.w / 2 - 2, -this.h - 2, this.w + 4, this.h + 4, rad + 1);
    }
    if (recalling) {
      // Recall: light column and rings rising around the feet.
      const k = (now % 900) / 900;
      g.fillStyle(0xbfdbfe, 0.22).fillRect(-this.r * 0.9, -this.h - 30, this.r * 1.8, this.h + 30);
      g.fillStyle(0xffffff, 0.2).fillRect(-this.r * 0.35, -this.h - 30, this.r * 0.7, this.h + 30);
      g.lineStyle(3, 0x93c5fd, 0.9 - k * 0.7).strokeEllipse(0, -k * this.h, this.r * (2.4 - k * 0.8), this.r * (1.1 - k * 0.3));
      g.lineStyle(2, 0xffffff, 0.7).strokeEllipse(0, 0, this.r * 2.2, this.r * 1.0);
    }
    // Jungle buffs: pulsing foot aura + colored dots right of the hp bar.
    const pulse = 0.5 + Math.sin(now / 200) * 0.2;
    const buffs: number[] = [];
    if (hasRed) buffs.push(0xf97316);
    if (hasBlue) buffs.push(0x38bdf8);
    buffs.forEach((col, i) => {
      g.lineStyle(2, col, pulse).strokeEllipse(0, 0, this.r * (3 + i * 0.5), this.r * (1.5 + i * 0.25));
      const dx = this.barW / 2 + 8 + i * 11;
      g.fillStyle(col, 1).fillCircle(dx, -this.h - 7, 4);
      g.lineStyle(1, 0x000000, 0.9).strokeCircle(dx, -this.h - 7, 4);
    });
    const iconY = -this.h - (isHero(e) ? 36 : this.isMinion ? 18 : 22);
    const gap = 18;
    active.forEach((t, i) => {
      const cx = (i - (active.length - 1) / 2) * gap;
      drawStatusIcon(g, t, cx, iconY, now);
    });
  }

  destroy(): void {
    this.fx.destroy();
    this.ring.destroy();
    this.lockMark.destroy();
    this.body.destroy();
    this.overlay.destroy();
    this.silhouette?.destroy();
  }
}

/** Keeps one placeholder 3/4 sprite per entity id; creates, updates and removes them from each snapshot. */
export class EntityLayer {
  private readonly sprites = new Map<string, EntitySprite>();
  /** Fading copies of minions that just died (they vanish from state immediately). */
  private readonly ghosts: { img: Phaser.GameObjects.Image; born: number; y: number; scale: number }[] = [];
  private readonly ghostFree: Phaser.GameObjects.Image[] = [];
  private readonly deaths = new Set<string>();
  private readonly recent = new Map<string, { info: GhostInfo; at: number }>();
  /** Hero ids drawn last frame, to puff smoke when one disappears/appears (enemy stealth). */
  private heroIds = new Set<string>();
  private readonly heroPos = new Map<string, { x: number; y: number }>();
  private readonly stealthOn = new Set<string>();
  private readonly recallFx: RecallFx;

  constructor(private readonly scene: Phaser.Scene, private readonly view: MapView) {
    this.recallFx = new RecallFx(scene);
  }

  /** `lockedId`: target locked by the local hero (red mark). */
  sync(entities: Iterable<EntityView>, timeMs: number, lockedId: string, ctx: SyncCtx): void {
    const now = this.scene.time.now;
    for (const s of this.sprites.values()) s.seen = false;
    const heroNow = new Set<string>();
    for (const e of entities) {
      if (isStatic(e)) continue;
      if (isHero(e)) {
        heroNow.add(e.id);
        this.heroPos.set(e.id, { x: e.x, y: e.y });
        const st = !e.dead && e.statuses.some((x) => x.type === 'stealth' && x.endsAt > timeMs);
        if (st && !this.stealthOn.has(e.id)) {
          this.stealthOn.add(e.id);
          if (e.team === ctx.myTeam) smokePuff(this.scene, e.x, e.y);
        } else if (!st) this.stealthOn.delete(e.id);
      }
      let s = this.sprites.get(e.id);
      if (!s) {
        s = new EntitySprite(this.scene, e);
        this.sprites.set(e.id, s);
      }
      s.seen = true;
      const wasRecalling = s.recalling;
      const px = s.x;
      const py = s.y;
      s.update(e, timeMs, now, e.id === lockedId && lockedId !== '', this.view, ctx);
      if (isHero(e) && recallCompleted(wasRecalling, s.recalling, Math.hypot(s.x - px, s.y - py))) {
        this.recallFx.burst(px, py);
        this.recallFx.burst(s.x, s.y);
      }
    }
    for (const [id, s] of this.sprites) {
      if (!s.seen) {
        if (s.isMinionSprite) {
          if (this.deaths.delete(id)) this.spawnGhost(s.ghostInfo());
          else this.recent.set(id, { info: s.ghostInfo(), at: now });
        }
        s.destroy();
        this.sprites.delete(id);
      }
    }
    this.updateGhosts(now);
    this.recallFx.update();
    this.heroVisibility(heroNow);
  }

  /** Enemy heroes drop out of the frame while stealthed: puff smoke at the last / first seen position. */
  private heroVisibility(heroNow: Set<string>): void {
    if (this.heroIds.size > 0) {
      const d = diffVisible(this.heroIds, heroNow);
      for (const id of d.vanished) {
        const p = this.heroPos.get(id);
        if (p) smokePuff(this.scene, p.x, p.y);
        this.stealthOn.delete(id);
      }
      for (const id of d.appeared) {
        const p = this.heroPos.get(id);
        if (p) smokePuff(this.scene, p.x, p.y);
      }
    }
    this.heroIds = heroNow;
  }

  /** Death event of a minion: short vanish effect at its last position (event may come before or after the state drops it). */
  onMinionDeath(id: string): void {
    if (this.sprites.has(id)) {
      this.deaths.add(id);
      return;
    }
    const r = this.recent.get(id);
    if (r) {
      this.recent.delete(id);
      this.spawnGhost(r.info);
    }
  }

  private spawnGhost(i: GhostInfo): void {
    const img = this.ghostFree.pop() ?? this.scene.add.image(0, 0, i.bodyKey);
    img.setTexture(i.bodyKey).setOrigin(0.5, i.bodyOrigY).setPosition(i.x, i.y).setVisible(true).setAlpha(0.9).setScale(i.scale).setFlipX(i.flip).setDepth(tallDepth(i.y));
    this.ghosts.push({ img, born: this.scene.time.now, y: i.y, scale: i.scale });
  }

  private updateGhosts(now: number): void {
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i]!;
      const k = (now - g.born) / GHOST_MS;
      if (k >= 1) {
        g.img.setVisible(false);
        this.ghostFree.push(g.img);
        this.ghosts.splice(i, 1);
        continue;
      }
      g.img.setAlpha(0.9 * (1 - k)).setScale(g.scale * (1 + k * 0.5), g.scale * (1 - k * 0.4)).setY(Math.round(g.y - k * 8));
    }
    for (const [id, r] of this.recent) if (now - r.at > 1500) this.recent.delete(id);
    if (this.deaths.size > 64) this.deaths.clear();
  }

  /** Red flash on a unit that was hit. */
  flash(id: string): void {
    this.sprites.get(id)?.flash(this.scene.time.now);
  }

  /** A hero's skill went off (castFx). `travelMs`: duration of a dash or leap, else 0. `channel`: start of a channelled skill. */
  onCast(id: string, slot: 1 | 2 | 3, travelMs: number, channel = false): void {
    this.sprites.get(id)?.cast(slot, this.scene.time.now, travelMs, channel);
  }

  get count(): number {
    return this.sprites.size;
  }

  destroy(): void {
    this.recallFx.destroy();
  }
}
