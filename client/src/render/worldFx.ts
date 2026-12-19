import Phaser from 'phaser';
import type { GoldEvent, LevelUpEvent } from '@rift/shared';
import type { Snapshot } from '../net';
import { DEPTH_FLOAT, DEPTH_GROUND } from './depth';

const GOLD_LIFE_MS = 1100;
const LEVEL_LIFE_MS = 1100;

interface GoldFloat { t: Phaser.GameObjects.Text; born: number }
interface LevelRing { heroId: string; born: number }

/** World-space feedback for progression: rising "+gold" text over the local hero, expanding ring on level up. */
export class WorldFx {
  private readonly gold: GoldFloat[] = [];
  private readonly goldFree: Phaser.GameObjects.Text[] = [];
  private readonly rings: LevelRing[] = [];
  private readonly g: Phaser.GameObjects.Graphics;

  constructor(private readonly scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(DEPTH_GROUND + 0.6);
  }

  onGold(ev: GoldEvent): void {
    if (ev.amount <= 0 || ev.reason === 'passive') return;
    const t = this.goldFree.pop() ?? this.scene.add.text(0, 0, '', {});
    t.setStyle({ fontFamily: 'monospace', fontSize: '18px', color: '#fde047', fontStyle: 'bold', stroke: '#422006', strokeThickness: 4 });
    t.setText(`+${Math.round(ev.amount)}`).setOrigin(0.5).setDepth(DEPTH_FLOAT).setVisible(true).setAlpha(1);
    this.gold.push({ t, born: this.scene.time.now });
  }

  onLevelUp(ev: LevelUpEvent): void {
    this.rings.push({ heroId: ev.heroId, born: this.scene.time.now });
  }

  update(snap: Snapshot): void {
    const now = this.scene.time.now;
    const local = snap.local;
    // Gold text stacks above the hero's head and drifts up.
    for (let i = this.gold.length - 1; i >= 0; i--) {
      const f = this.gold[i]!;
      const k = (now - f.born) / GOLD_LIFE_MS;
      if (k >= 1 || !local) {
        f.t.setVisible(false);
        this.goldFree.push(f.t);
        this.gold.splice(i, 1);
        continue;
      }
      f.t.setPosition(Math.round(local.x + 26), Math.round(local.y - 50 - 40 * (1 - (1 - k) * (1 - k))));
      f.t.setAlpha(k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
    }
    const g = this.g;
    g.clear();
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]!;
      const k = (now - r.born) / LEVEL_LIFE_MS;
      const hero = snap.heroes.find((h) => h.id === r.heroId);
      if (k >= 1 || !hero) {
        this.rings.splice(i, 1);
        continue;
      }
      const e = 1 - (1 - k) * (1 - k);
      const a = 1 - k;
      g.lineStyle(4, 0xfde047, a).strokeEllipse(hero.x, hero.y, 40 + 150 * e, 20 + 75 * e);
      g.lineStyle(2, 0xffffff, a * 0.8).strokeEllipse(hero.x, hero.y, 20 + 90 * e, 10 + 45 * e);
      g.fillStyle(0xfde047, a * 0.25).fillEllipse(hero.x, hero.y, 40 + 150 * e, 20 + 75 * e);
    }
  }
}
