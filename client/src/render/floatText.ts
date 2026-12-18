import Phaser from 'phaser';
import type { DamageEvent } from '@rift/shared';
import { DEPTH_FLOAT } from './depth';

const LIFE_MS = 800;
const RISE_PX = 46;

interface Live { t: Phaser.GameObjects.Text; born: number; x: number; y: number; dx: number }

/** Floating damage numbers drawn in world space, pooled. Colors: physical white/orange, magic purple, true pink. */
export class DamageNumbers {
  private readonly live: Live[] = [];
  private readonly free: Phaser.GameObjects.Text[] = [];

  constructor(private readonly scene: Phaser.Scene) {}

  spawn(ev: DamageEvent): void {
    const amount = Math.round(ev.amount);
    if (amount <= 0) return;
    const crit = (ev as { crit?: boolean }).crit === true;
    let color = '#ffffff';
    if (ev.damageType === 'magic') color = '#c084fc';
    else if (ev.damageType === 'true') color = '#fb7185';
    else if (ev.source !== 'basic') color = '#fdba74';
    const t = this.free.pop() ?? this.scene.add.text(0, 0, '', {});
    t.setStyle({
      fontFamily: 'monospace',
      fontSize: crit ? '26px' : ev.source === 'basic' ? '16px' : '19px',
      color,
      fontStyle: 'bold',
      stroke: '#000000',
      strokeThickness: crit ? 5 : 4,
    });
    t.setText(crit ? `${amount}!` : String(amount)).setOrigin(0.5).setDepth(DEPTH_FLOAT).setVisible(true).setAlpha(1);
    const dx = (Math.random() - 0.5) * 24;
    this.live.push({ t, born: this.scene.time.now, x: ev.x + dx * 0.3, y: ev.y - 34, dx });
  }

  update(): void {
    const now = this.scene.time.now;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i]!;
      const k = (now - l.born) / LIFE_MS;
      if (k >= 1) {
        l.t.setVisible(false);
        this.free.push(l.t);
        this.live.splice(i, 1);
        continue;
      }
      const ease = 1 - (1 - k) * (1 - k);
      l.t.setPosition(Math.round(l.x + l.dx * ease * 0.5), Math.round(l.y - RISE_PX * ease));
      l.t.setAlpha(k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
      l.t.setScale(k < 0.15 ? 1 + (0.15 - k) * 3 : 1);
    }
  }
}
