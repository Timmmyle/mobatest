import Phaser from 'phaser';
import type { EntityView, HeroView } from '../net';
import { attackingAtOf } from './frameState';
import { heroWorld, teamColor, WORLD_COLOR, NEUTRAL_COLOR } from './colors';
import { PAD, bodyTexture, faceTexture, lockTexture, ringTexture, whiteKey } from './bake';
import { DEPTH_GROUND, DEPTH_OVERLAY, tallDepth } from './depth';
import type { MapView } from './mapRenderer';

const LUNGE_MS = 220;
const FLASH_MS = 160;

function isHero(e: EntityView): e is HeroView {
  return e.kind === 'hero';
}

/** Towers and nexus are drawn statically from map data (structures.ts) until M5. */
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
  const r = radiusOf(e);
  const h = r * 2;
  return { x0: e.x - r * 0.95, x1: e.x + r * 0.95, y0: e.y - h, y1: e.y + r * 0.35, height: h };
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
  seen = true;

  constructor(private readonly scene: Phaser.Scene, e: EntityView) {
    const r = (this.r = radiusOf(e));
    const hero = isHero(e);
    const w = (this.w = r * 1.8);
    const h = (this.h = r * 2);
    const team = teamColor(e.team);
    this.barW = Math.max(30, w * 1.25);

    // Ground layer: shadow + team ring (flat ellipse, 0.5 aspect) and the lock mark.
    this.ring = scene.add.image(e.x, e.y, ringTexture(scene, r, team).key).setDepth(DEPTH_GROUND + 0.2);
    this.lockMark = scene.add.image(e.x, e.y, lockTexture(scene, r)).setDepth(DEPTH_GROUND + 0.3).setVisible(false);

    // Standing body.
    const fill = hero ? WORLD_COLOR[heroWorld(e.defId)] : e.team === 'neutral' ? NEUTRAL_COLOR : team;
    const ch = (hero ? e.defId : e.kind).charAt(0).toUpperCase();
    const anchorY = (t: { h: number }) => (t.h - PAD) / t.h;
    const bt = bodyTexture(scene, w, h, fill, team, ch, 'normal');
    const bodyI = scene.add.image(0, 0, bt.key).setOrigin(0.5, anchorY(bt));
    const ft = bodyTexture(scene, w, h, fill, team, ch, 'flash');
    this.flashI = scene.add.image(0, 0, ft.key).setOrigin(0.5, anchorY(ft)).setAlpha(0);
    const lt = bodyTexture(scene, w, h, fill, team, ch, 'lock');
    this.lockBox = scene.add.image(0, 0, lt.key).setOrigin(0.5, anchorY(lt)).setVisible(false);
    this.face = scene.add.image(0, -h * 0.72, faceTexture(scene));
    this.body = scene.add.container(e.x, e.y, [bodyI, this.flashI, this.face, this.lockBox]);

    // Overlay: hp bar and name follow the body height.
    const white = whiteKey(scene);
    const by = -h - 10;
    this.barBg = scene.add.image(-this.barW / 2 - 1, by - 1, white).setOrigin(0, 0).setTint(0x000000).setAlpha(0.75);
    this.barBg.setDisplaySize(this.barW + 2, 7);
    this.barFill = scene.add.image(-this.barW / 2, by, white).setOrigin(0, 0).setTint(team);
    this.barShield = scene.add.image(-this.barW / 2, by - 3, white).setOrigin(0, 0).setTint(0xe5e7eb).setVisible(false);
    const items: Phaser.GameObjects.GameObject[] = [this.barBg, this.barFill, this.barShield];
    if (hero) {
      items.push(
        scene.add
          .text(0, -h - 20, (e as HeroView).name, { fontFamily: 'monospace', fontSize: '12px', color: '#ffffff', stroke: '#000000', strokeThickness: 3 })
          .setOrigin(0.5),
      );
    }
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

  flash(now: number): void {
    this.flashAt = now;
  }

  update(e: EntityView, timeMs: number, now: number, locked: boolean, view: MapView): void {
    const x = Math.round(e.x);
    const y = Math.round(e.y);
    const dead = e.dead;

    // Walk bob: advance a phase while the position changes.
    if (!Number.isNaN(this.lastX)) {
      const moved = Math.hypot(e.x - this.lastX, e.y - this.lastY);
      if (moved > 0.3) this.phase += 0.35;
      else this.phase = 0;
    }
    this.lastX = e.x;
    this.lastY = e.y;
    const bob = this.phase > 0 ? Math.abs(Math.sin(this.phase)) * 3 : 0;

    // Attack lunge toward facing.
    let ox = 0;
    let oy = 0;
    const since = timeMs - attackingAtOf(e);
    if (!dead && since >= 0 && since < LUNGE_MS) {
      const k = Math.sin((Math.PI * since) / LUNGE_MS) * 9;
      ox = Math.cos(e.facing) * k;
      oy = Math.sin(e.facing) * k * 0.7;
    }

    this.ring.setPosition(x, y);
    this.lockMark.setPosition(x, y);
    this.body.setPosition(Math.round(x + ox), Math.round(y + oy - bob));
    this.body.setDepth(tallDepth(y));
    this.overlay.setPosition(x, y);
    this.overlay.setVisible(!dead);

    // Death: fall sideways and fade.
    const targetFall = dead ? (Math.cos(e.facing) >= 0 ? -1 : 1) * (Math.PI / 2) : 0;
    this.fall += (targetFall - this.fall) * 0.25;
    this.body.setRotation(this.fall);

    const inBush = !dead && view.inBush(e.x, e.y);
    this.body.setAlpha(dead ? 0.35 : inBush ? 0.5 : 1);
    this.ring.setAlpha(dead ? 0 : inBush ? 0.5 : 1);

    // Face dots shift toward facing and hide when looking away (north).
    this.face.setX(Math.round(Math.cos(e.facing) * this.r * 0.4));
    this.face.setVisible(Math.sin(e.facing) > -0.5);

    this.flashI.setAlpha(Math.max(0, 1 - (now - this.flashAt) / FLASH_MS) * 0.8);

    if (locked !== this.lockShown) {
      this.lockShown = locked;
      this.lockMark.setVisible(locked);
      this.lockBox.setVisible(locked);
    }

    if (this.silhouette) {
      const hidden = !dead && view.isOccluded(e.x, e.y, this.h);
      this.silhouette.setVisible(hidden);
      if (hidden) this.silhouette.setPosition(x, y);
    }

    const frac = e.maxHp > 0 ? Phaser.Math.Clamp(e.hp / e.maxHp, 0, 1) : 0;
    this.barFill.setDisplaySize(Math.max(0.001, Math.round(this.barW * frac)), 5);
    this.barFill.setVisible(frac > 0);
    const sh = e.shield > 0 && e.maxHp > 0;
    this.barShield.setVisible(sh);
    if (sh) this.barShield.setDisplaySize(Math.round(this.barW * Math.min(1, e.shield / e.maxHp)), 2);
  }

  destroy(): void {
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

  constructor(private readonly scene: Phaser.Scene, private readonly view: MapView) {}

  /** `lockedId`: target locked by the local hero (red mark). */
  sync(entities: Iterable<EntityView>, timeMs: number, lockedId: string): void {
    const now = this.scene.time.now;
    for (const s of this.sprites.values()) s.seen = false;
    for (const e of entities) {
      if (isStatic(e)) continue;
      let s = this.sprites.get(e.id);
      if (!s) {
        s = new EntitySprite(this.scene, e);
        this.sprites.set(e.id, s);
      }
      s.seen = true;
      s.update(e, timeMs, now, e.id === lockedId && lockedId !== '', this.view);
    }
    for (const [id, s] of this.sprites) {
      if (!s.seen) {
        s.destroy();
        this.sprites.delete(id);
      }
    }
  }

  /** Red flash on a unit that was hit. */
  flash(id: string): void {
    this.sprites.get(id)?.flash(this.scene.time.now);
  }

  get count(): number {
    return this.sprites.size;
  }
}
