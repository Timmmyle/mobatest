import Phaser from 'phaser';
import type { Team } from '@rift/shared';
import type { RosterEntry } from '../net';
import { css, TEAM_COLOR } from '../render/colors';
import { defOf, heroColor } from '../render/heroInfo';
import { displayName, formatKda, kdaScore, topOf } from './scoreboardLogic';
import { FONT } from './widgets';

const COL_W = 400;
const GAP = 24;
const HEAD_H = 40;
const ROW_H = 58;
const TOP_N = 3;
const MEDAL = [0xfacc15, 0xcbd5e1, 0xd97706] as const;

/** End screen: the three best players of each team by K/D/A score, own team first. */
export class EndRanking {
  private readonly root: Phaser.GameObjects.Container;
  private key = '';

  constructor(private readonly scene: Phaser.Scene) {
    this.root = scene.add.container(0, 0).setDepth(7).setVisible(false);
  }

  static readonly height = HEAD_H + TOP_N * ROW_H;

  hide(): void {
    this.root.setVisible(false);
  }

  destroy(): void {
    this.root.destroy();
  }

  /** `y` = top edge, `w` = screen width. */
  show(roster: readonly RosterEntry[], myTeam: Team, w: number, y: number): void {
    const total = COL_W * 2 + GAP;
    this.root.setVisible(true).setScale(Math.min(1, (w - 16) / total)).setPosition(Math.round(w / 2), Math.round(y));
    const key = roster.map((r) => `${r.id}${r.name}${formatKda(r)}${r.connected}`).join('|') + myTeam;
    if (key === this.key) return;
    this.key = key;
    this.root.removeAll(true);
    const enemy: Team = myTeam === 'blue' ? 'red' : 'blue';
    this.column(topOf(roster, myTeam, TOP_N), myTeam, 'TOP 3 ĐỘI BẠN', -total / 2);
    this.column(topOf(roster, enemy, TOP_N), enemy, 'TOP 3 ĐỘI ĐỊCH', GAP / 2);
  }

  private column(rows: readonly RosterEntry[], team: Team, title: string, x: number): void {
    const g = this.scene.add.graphics();
    this.root.add(g);
    const text = (tx: number, ty: number, s: string, size: number, color = '#e5e7eb', ox = 0): Phaser.GameObjects.Text => {
      const t = this.scene.add
        .text(tx, ty, s, { fontFamily: FONT, fontSize: `${size}px`, fontStyle: 'bold', color, stroke: '#000000', strokeThickness: 3 })
        .setOrigin(ox, 0.5);
      this.root.add(t);
      return t;
    };
    g.fillStyle(0x0b0f1a, 0.92).fillRect(x, 0, COL_W, EndRanking.height);
    g.fillStyle(TEAM_COLOR[team], 0.4).fillRect(x, 0, COL_W, HEAD_H - 4);
    g.lineStyle(3, TEAM_COLOR[team], 1).strokeRect(x, 0, COL_W, EndRanking.height);
    text(x + COL_W / 2, HEAD_H / 2 - 2, title, 18, '#ffffff', 0.5);
    rows.forEach((r, i) => {
      const top = HEAD_H + i * ROW_H;
      const cy = top + ROW_H / 2;
      if (r.isLocal) g.fillStyle(0xfde047, 0.18).fillRect(x + 3, top, COL_W - 6, ROW_H - 3);
      g.fillStyle(MEDAL[i]!, 1).fillCircle(x + 26, cy, 15);
      text(x + 26, cy, String(i + 1), 18, '#ffffff', 0.5);
      g.fillStyle(heroColor({ defId: r.heroId }), 1).fillRect(x + 50, cy - 18, 36, 36);
      g.lineStyle(2, TEAM_COLOR[team], 1).strokeRect(x + 50, cy - 18, 36, 36);
      const hero = defOf({ defId: r.heroId })?.name ?? r.heroId;
      text(x + 68, cy, hero.charAt(0), 20, '#ffffff', 0.5);
      const name = text(x + 98, cy - 10, displayName(r), 16);
      const max = 180;
      if (name.width > max) name.setScale(max / name.width);
      text(x + 98, cy + 12, hero, 13, css(TEAM_COLOR[team]));
      text(x + COL_W - 14, cy - 10, `${kdaScore(r)} điểm`, 18, '#fde047', 1);
      text(x + COL_W - 14, cy + 12, formatKda(r), 14, '#e5e7eb', 1);
    });
  }
}
