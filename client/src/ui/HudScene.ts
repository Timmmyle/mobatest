import Phaser from 'phaser';
import type { DeathEvent } from '@rift/shared';
import type { GameNet } from '../net';
import { frame } from '../render/frameState';
import { css, TEAM_COLOR } from '../render/colors';

const FEED_MAX = 5;
const FEED_LIFE_MS = 6000;
const KIND_LABEL: Record<string, string> = {
  minion: 'Lính', monster: 'Quái', boss: 'Boss', herald: 'Sứ giả', tower: 'Trụ', nexus: 'Nhà chính', summon: 'Triệu hồi', hero: 'Tướng',
};

interface FeedLine { text: Phaser.GameObjects.Text; born: number }

/** HUD in its own scene (fixed camera): FPS/ping, death screen with respawn countdown, kill feed. */
export class HudScene extends Phaser.Scene {
  private text!: Phaser.GameObjects.Text;
  private net!: GameNet;
  private grey!: Phaser.GameObjects.Rectangle;
  private deadTitle!: Phaser.GameObjects.Text;
  private deadCount!: Phaser.GameObjects.Text;
  private readonly feed: FeedLine[] = [];
  private readonly names = new Map<string, { name: string; team: 'blue' | 'red' }>();

  constructor() {
    super('Hud');
  }

  create(): void {
    this.net = this.registry.get('net') as GameNet;
    const style = { fontFamily: 'monospace', fontSize: '14px', color: '#e5e7eb', stroke: '#000000', strokeThickness: 3 };
    this.text = this.add.text(8, 8, '', style).setScrollFactor(0).setDepth(10);

    this.grey = this.add.rectangle(0, 0, 10, 10, 0x6b7280, 0.55).setOrigin(0, 0).setDepth(1).setVisible(false);
    this.deadTitle = this.add
      .text(0, 0, 'BẠN ĐÃ BỊ HẠ GỤC', { ...style, fontSize: '36px', color: '#fca5a5', strokeThickness: 6 })
      .setOrigin(0.5)
      .setDepth(2)
      .setVisible(false);
    this.deadCount = this.add
      .text(0, 0, '', { ...style, fontSize: '24px', strokeThickness: 5 })
      .setOrigin(0.5)
      .setDepth(2)
      .setVisible(false);

    const off = this.net.on('death', (ev) => this.onDeath(ev));
    this.events.once('shutdown', off);
  }

  private labelOf(id: string | undefined): { label: string; team: 'blue' | 'red' | null } {
    if (!id) return { label: '?', team: null };
    const h = this.names.get(id);
    if (h) return { label: h.name, team: h.team };
    const u = frame.snap?.units.find((x) => x.id === id);
    if (u) return { label: KIND_LABEL[u.kind] ?? u.kind, team: u.team === 'neutral' ? null : u.team };
    return { label: '?', team: null };
  }

  private onDeath(ev: DeathEvent): void {
    if (ev.unitKind !== 'hero') return;
    const victim = this.labelOf(ev.unitId);
    const killer = this.labelOf(ev.killerId);
    const localId = frame.snap?.local?.id;
    const mine = ev.unitId === localId || ev.killerId === localId;
    const line = this.add
      .text(0, 0, `${killer.label}  x  ${victim.label}`, {
        fontFamily: 'monospace', fontSize: '15px', color: killer.team ? css(TEAM_COLOR[killer.team]) : '#e5e7eb',
        stroke: '#000000', strokeThickness: 4,
        backgroundColor: mine ? '#78350f' : undefined,
        padding: { x: 6, y: 2 },
      })
      .setOrigin(1, 0)
      .setDepth(3);
    this.feed.push({ text: line, born: this.time.now });
    while (this.feed.length > FEED_MAX) this.feed.shift()?.text.destroy();
  }

  override update(): void {
    const snap = frame.snap;
    const w = this.scale.width;
    const h = this.scale.height;
    const fps = Math.round(this.game.loop.actualFps);
    this.text.setText(`FPS ${fps}  Ping ${Math.round(this.net.pingMs)} ms`);

    if (snap) for (const hero of snap.heroes) this.names.set(hero.id, { name: hero.name, team: hero.team as 'blue' | 'red' });

    const local = snap?.local;
    const dead = !!local?.dead;
    this.grey.setVisible(dead).setSize(w, h);
    this.deadTitle.setVisible(dead).setPosition(w / 2, h / 2 - 30);
    this.deadCount.setVisible(dead).setPosition(w / 2, h / 2 + 20);
    if (dead && local && snap) {
      const sec = Math.max(0, Math.ceil((local.respawnAt - snap.timeMs) / 1000));
      this.deadCount.setText(`Hồi sinh sau ${sec}s`);
    }

    const now = this.time.now;
    for (let i = this.feed.length - 1; i >= 0; i--) {
      const f = this.feed[i]!;
      if (now - f.born > FEED_LIFE_MS) {
        f.text.destroy();
        this.feed.splice(i, 1);
      }
    }
    this.feed.forEach((f, i) => {
      f.text.setPosition(w - 10, 36 + i * 24);
      const age = now - f.born;
      f.text.setAlpha(age > FEED_LIFE_MS - 1000 ? (FEED_LIFE_MS - age) / 1000 : 1);
    });
  }
}
