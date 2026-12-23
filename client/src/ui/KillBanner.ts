import Phaser from 'phaser';
import type { DeathEvent, Team } from '@rift/shared';
import { css, TEAM_COLOR } from '../render/colors';
import { killNotice, noticeMs, type KillNotice } from './killFeed';
import { FONT } from './widgets';

const TOP = 26;
const GAP = 14;

/** "A đã hạ B" at the top centre, with DOUBLE KILL / TRIPLE KILL... under it. One at a time, queued. */
export class KillBanner {
  private readonly root: Phaser.GameObjects.Container;
  private readonly bg: Phaser.GameObjects.Graphics;
  private readonly killer: Phaser.GameObjects.Text;
  private readonly verb: Phaser.GameObjects.Text;
  private readonly victim: Phaser.GameObjects.Text;
  private readonly title: Phaser.GameObjects.Text;
  private readonly queue: KillNotice[] = [];
  private current: KillNotice | null = null;
  private at = 0;

  constructor(private readonly scene: Phaser.Scene) {
    const mk = (size: number, color: string): Phaser.GameObjects.Text =>
      scene.add.text(0, 0, '', { fontFamily: FONT, fontSize: `${size}px`, fontStyle: 'bold', color, stroke: '#000000', strokeThickness: 5 }).setOrigin(0, 0.5);
    this.bg = scene.add.graphics();
    this.killer = mk(24, '#ffffff');
    this.verb = mk(20, '#e5e7eb').setText('đã hạ');
    this.victim = mk(24, '#ffffff');
    this.title = mk(34, '#fde047').setOrigin(0.5);
    this.root = scene.add.container(0, 0, [this.bg, this.killer, this.verb, this.victim, this.title]).setDepth(5).setVisible(false);
  }

  push(ev: DeathEvent, nameOf: (id: string | undefined) => { label: string; team: Team | null }): void {
    this.queue.push(killNotice(ev, nameOf));
  }

  /** Bottom edge of the area in use, so other banners stay below it. */
  get bottom(): number {
    return TOP + 110;
  }

  destroy(): void {
    this.root.destroy();
  }

  update(now: number, w: number): void {
    if (this.current && now - this.at >= noticeMs(this.queue.length, this.current.title !== '')) this.current = null;
    if (!this.current) {
      const next = this.queue.shift();
      if (next) {
        this.current = next;
        this.at = now;
        this.show(next);
      }
    }
    this.root.setVisible(!!this.current);
    if (!this.current) return;
    const age = now - this.at;
    this.root.setPosition(Math.round(w / 2), TOP - Math.round((1 - Math.min(1, age / 140)) * 20)).setAlpha(Math.min(1, age / 140));
    this.title.setScale(1 + (1 - Math.min(1, age / 220)) * 0.6);
  }

  private show(n: KillNotice): void {
    const color = (t: Team | null): string => (t ? css(TEAM_COLOR[t]) : '#e5e7eb');
    this.killer.setText(n.killer).setColor(color(n.killerTeam));
    this.victim.setText(n.victim).setColor(color(n.victimTeam));
    this.title.setText(n.title);
    const total = this.killer.width + GAP + this.verb.width + GAP + this.victim.width;
    let x = Math.round(-total / 2);
    for (const t of [this.killer, this.verb, this.victim]) {
      t.setPosition(x, 20);
      x += Math.round(t.width) + GAP;
    }
    this.title.setPosition(0, 66);
    const bw = Math.round(total + 48);
    const edge = n.killerTeam ? TEAM_COLOR[n.killerTeam] : 0x9ca3af;
    this.bg.clear().fillStyle(0x0b0f1a, 0.85).fillRect(-bw / 2, 0, bw, 40).lineStyle(2, edge, 1).strokeRect(-bw / 2, 0, bw, 40);
  }
}
