import Phaser from 'phaser';
import type { EntityView, HeroView } from '../net';
import { heroWorld, teamColor, WORLD_COLOR, NEUTRAL_COLOR } from './colors';

function isHero(e: EntityView): e is HeroView {
  return e.kind === 'hero';
}

function radiusOf(e: EntityView): number {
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

class EntitySprite {
  readonly container: Phaser.GameObjects.Container;
  private readonly body: Phaser.GameObjects.Graphics;
  private readonly bar: Phaser.GameObjects.Graphics;
  private readonly letter: Phaser.GameObjects.Text;
  private readonly nameText: Phaser.GameObjects.Text | null;
  private lastHp = -1;
  private lastMax = -1;
  private lastShield = -1;
  seen = true;

  constructor(scene: Phaser.Scene, e: EntityView) {
    const r = radiusOf(e);
    const hero = isHero(e);
    this.body = scene.add.graphics();
    this.bar = scene.add.graphics();
    const team = teamColor(e.team);
    // Team ring under the feet.
    this.body.lineStyle(3, team, 1);
    this.body.strokeEllipse(0, r * 0.35, r * 2.3, r * 1.5);
    const fill = hero ? WORLD_COLOR[heroWorld(e.defId)] : e.team === 'neutral' ? NEUTRAL_COLOR : team;
    this.body.fillStyle(fill, hero ? 1 : 0.85);
    this.body.lineStyle(2, 0x000000, 0.8);
    if (e.kind === 'tower' || e.kind === 'nexus') {
      this.body.fillRect(-r, -r, r * 2, r * 2);
      this.body.strokeRect(-r, -r, r * 2, r * 2);
    } else {
      this.body.fillCircle(0, 0, r);
      this.body.strokeCircle(0, 0, r);
    }
    const ch = (hero ? e.defId : e.kind).charAt(0).toUpperCase();
    this.letter = scene.add
      .text(0, 0, ch, { fontFamily: 'monospace', fontSize: `${Math.round(r * 1.1)}px`, color: '#111111', fontStyle: 'bold' })
      .setOrigin(0.5);
    this.nameText = hero
      ? scene.add
          .text(0, -r - 22, e.defId === '' ? '' : (e as HeroView).name, {
            fontFamily: 'monospace', fontSize: '12px', color: '#ffffff', stroke: '#000000', strokeThickness: 3,
          })
          .setOrigin(0.5)
      : null;
    const items: Phaser.GameObjects.GameObject[] = [this.body, this.letter, this.bar];
    if (this.nameText) items.push(this.nameText);
    this.container = scene.add.container(e.x, e.y, items).setDepth(10);
    this.barY = -r - 10;
    this.barW = Math.max(28, r * 2.4);
    this.team = team;
  }

  private barY: number;
  private barW: number;
  private team: number;

  update(e: EntityView): void {
    this.container.setPosition(Math.round(e.x), Math.round(e.y));
    this.container.setAlpha(e.dead ? 0.25 : 1);
    if (e.hp !== this.lastHp || e.maxHp !== this.lastMax || e.shield !== this.lastShield) {
      this.lastHp = e.hp; this.lastMax = e.maxHp; this.lastShield = e.shield;
      const w = this.barW;
      const frac = e.maxHp > 0 ? Phaser.Math.Clamp(e.hp / e.maxHp, 0, 1) : 0;
      this.bar.clear();
      this.bar.fillStyle(0x000000, 0.7);
      this.bar.fillRect(-w / 2 - 1, this.barY - 1, w + 2, 7);
      this.bar.fillStyle(this.team, 1);
      this.bar.fillRect(-w / 2, this.barY, Math.round(w * frac), 5);
      if (e.shield > 0 && e.maxHp > 0) {
        this.bar.fillStyle(0xe5e7eb, 0.9);
        this.bar.fillRect(-w / 2, this.barY - 3, Math.round(w * Math.min(1, e.shield / e.maxHp)), 2);
      }
    }
  }

  destroy(): void {
    this.container.destroy();
  }
}

/** Keeps one placeholder sprite per entity id; creates, updates and removes them from each snapshot. */
export class EntityLayer {
  private readonly sprites = new Map<string, EntitySprite>();

  constructor(private readonly scene: Phaser.Scene) {}

  sync(entities: Iterable<EntityView>): void {
    for (const s of this.sprites.values()) s.seen = false;
    for (const e of entities) {
      let s = this.sprites.get(e.id);
      if (!s) {
        s = new EntitySprite(this.scene, e);
        this.sprites.set(e.id, s);
      }
      s.seen = true;
      s.update(e);
    }
    for (const [id, s] of this.sprites) {
      if (!s.seen) {
        s.destroy();
        this.sprites.delete(id);
      }
    }
  }

  get count(): number {
    return this.sprites.size;
  }
}
