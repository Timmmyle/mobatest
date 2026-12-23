import Phaser from 'phaser';
import { getItem, ITEM_SLOTS, TEAM_SIZE, type Team } from '@rift/shared';
import type { Snapshot } from '../net';
import { TEAM_COLOR, css } from '../render/colors';
import { defOf, heroColor } from '../render/heroInfo';
import { FONT } from './widgets';
import { parseIcon } from './shopLogic';
import { matchRanks, rowsKey, scoreRow, splitTeams, type ScoreRow } from './scoreboardLogic';

const W = 890;
const ROW_H = 32;
const HEAD_H = 28;
const TEAM_H = 30;
const PAD = 14;
const ICON = 26;
const MAX_ROWS = TEAM_SIZE;

/** Column x offsets from the panel's left edge. */
const COL = { rank: 22, icon: 66, hero: 88, name: 184, level: 412, kda: 454, score: 544, cs: 612, items: 664, gold: 834 };

interface RowUi {
  rank: Phaser.GameObjects.Text;
  score: Phaser.GameObjects.Text;
  hero: Phaser.GameObjects.Text;
  name: Phaser.GameObjects.Text;
  level: Phaser.GameObjects.Text;
  kda: Phaser.GameObjects.Text;
  cs: Phaser.GameObjects.Text;
  letters: Phaser.GameObjects.Text[];
  gold: Phaser.GameObjects.Text;
}

/** Hold-Tab scoreboard: two teams, built from Snapshot.roster (hidden enemies included). */
export class Scoreboard {
  private readonly root: Phaser.GameObjects.Container;
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly teamTitle: Record<Team, Phaser.GameObjects.Text>;
  private readonly ui: Record<Team, RowUi[]>;
  private shown = false;
  private lastKey = '';
  private checkAt = 0;
  private readonly panelH = PAD * 2 + HEAD_H + 2 * (TEAM_H + MAX_ROWS * ROW_H) + 8;

  constructor(private readonly scene: Phaser.Scene) {
    this.g = scene.add.graphics();
    const objs: Phaser.GameObjects.GameObject[] = [this.g];
    const mkText = (x: number, y: number, size = 13, color = '#e5e7eb', origin: [number, number] = [0, 0.5]): Phaser.GameObjects.Text => {
      const t = scene.add.text(x, y, '', { fontFamily: FONT, fontSize: `${size}px`, color, stroke: '#000000', strokeThickness: 3 }).setOrigin(origin[0], origin[1]);
      objs.push(t);
      return t;
    };
    const headY = PAD + HEAD_H / 2;
    for (const [label, x] of [['Hạng', COL.rank], ['Tướng', COL.hero], ['Người chơi', COL.name], ['Cấp', COL.level], ['K/D/A', COL.kda], ['Điểm', COL.score], ['CS', COL.cs], ['Đồ', COL.items], ['Vàng', COL.gold]] as const) {
      mkText(x, headY, 12, '#9ca3af').setText(label);
    }
    this.teamTitle = { blue: mkText(PAD, 0, 14, css(TEAM_COLOR.blue)), red: mkText(PAD, 0, 14, css(TEAM_COLOR.red)) };
    const mkRows = (): RowUi[] =>
      Array.from({ length: MAX_ROWS }, () => ({
        rank: mkText(COL.rank + 8, 0, 14, '#fde047'),
        score: mkText(COL.score, 0, 14, '#fde047'),
        hero: mkText(COL.hero, 0),
        name: mkText(COL.name, 0),
        level: mkText(COL.level, 0),
        kda: mkText(COL.kda, 0),
        cs: mkText(COL.cs, 0),
        letters: Array.from({ length: ITEM_SLOTS }, () => mkText(0, 0, 14, '#111827', [0.5, 0.5])),
        gold: mkText(COL.gold, 0, 13, '#fde047'),
      }));
    this.ui = { blue: mkRows(), red: mkRows() };
    this.root = scene.add.container(0, 0, objs).setDepth(24).setVisible(false);
  }

  show(on: boolean): void {
    this.shown = on;
    this.root.setVisible(on);
    if (on) this.lastKey = '';
  }

  get visible(): boolean {
    return this.shown;
  }

  destroy(): void {
    this.root.destroy();
  }

  update(snap: Snapshot | null, w: number, h: number): void {
    if (!this.shown) return;
    this.root.setPosition(Math.round((w - W) / 2), Math.round(Math.max(10, (h - this.panelH) / 2 - 40)));
    const now = this.scene.time.now;
    if (now < this.checkAt) return;
    this.checkAt = now + 150;
    const roster = snap?.roster ?? [];
    const myTeam: Team = snap?.local?.team === 'red' ? 'red' : 'blue';
    const goldOf = new Map<string, number>();
    for (const hv of snap?.heroes ?? []) goldOf.set(hv.id, hv.gold);
    const split = splitTeams(roster);
    const ranks = matchRanks(roster);
    const order: Team[] = myTeam === 'blue' ? ['blue', 'red'] : ['red', 'blue'];
    const rowsByTeam = new Map<Team, ScoreRow[]>();
    for (const t of order) rowsByTeam.set(t, split[t].slice(0, MAX_ROWS).map((e) => scoreRow(e, goldOf.get(e.id), ranks.get(e.id))));
    const key = order.map((t) => rowsKey(rowsByTeam.get(t)!)).join('#') + `|${myTeam}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.redraw(order, rowsByTeam, myTeam);
  }

  private redraw(order: Team[], rowsByTeam: Map<Team, ScoreRow[]>, myTeam: Team): void {
    const g = this.g;
    g.clear();
    g.fillStyle(0x0b0f1a, 0.92).fillRect(0, 0, W, this.panelH);
    g.lineStyle(3, 0x3a4766, 1).strokeRect(0, 0, W, this.panelH);
    let y = PAD + HEAD_H;
    for (const t of order) {
      const rows = rowsByTeam.get(t)!;
      g.fillStyle(TEAM_COLOR[t], 0.35).fillRect(PAD, y, W - PAD * 2, TEAM_H - 4);
      this.teamTitle[t].setPosition(PAD + 8, y + (TEAM_H - 4) / 2).setText(t === myTeam ? (t === 'blue' ? 'ĐỘI XANH (bạn)' : 'ĐỘI ĐỎ (bạn)') : t === 'blue' ? 'ĐỘI XANH' : 'ĐỘI ĐỎ');
      y += TEAM_H;
      for (let i = 0; i < MAX_ROWS; i++) {
        const ui = this.ui[t][i]!;
        const r = rows[i];
        const cy = y + ROW_H / 2;
        const all = [ui.rank, ui.score, ui.hero, ui.name, ui.level, ui.kda, ui.cs, ui.gold, ...ui.letters];
        for (const o of all) o.setVisible(!!r);
        if (!r) {
          y += ROW_H;
          continue;
        }
        const alpha = r.dead ? 0.5 : 1;
        if (r.isLocal) g.fillStyle(0xfde047, 0.15).fillRect(PAD, y, W - PAD * 2, ROW_H - 2);
        const def = defOf({ defId: r.heroId });
        const hc = heroColor({ defId: r.heroId });
        g.fillStyle(hc, alpha).fillRect(COL.icon - ICON / 2, cy - ICON / 2, ICON, ICON);
        g.lineStyle(2, TEAM_COLOR[t], 1).strokeRect(COL.icon - ICON / 2, cy - ICON / 2, ICON, ICON);
        ui.rank.setPosition(COL.rank + 8, cy).setText(r.rank).setAlpha(alpha);
        ui.score.setPosition(COL.score, cy).setText(r.score).setAlpha(alpha);
        ui.hero.setPosition(COL.hero, cy).setText(def?.name ?? r.heroId).setAlpha(alpha);
        ui.name.setPosition(COL.name, cy).setText(r.name).setAlpha(alpha);
        ui.level.setPosition(COL.level, cy).setText(r.level).setAlpha(alpha);
        ui.kda.setPosition(COL.kda, cy).setText(r.kda).setAlpha(alpha);
        ui.cs.setPosition(COL.cs, cy).setText(r.cs).setAlpha(alpha);
        ui.gold.setPosition(COL.gold, cy).setText(r.gold);
        for (let k = 0; k < ITEM_SLOTS; k++) {
          const ix = COL.items + k * (ICON + 6) + ICON / 2;
          const item = getItem(r.items[k] ?? '');
          const ic = item ? parseIcon(item) : null;
          g.fillStyle(ic ? ic.color : 0x1f2937, ic ? alpha : 0.8).fillRect(ix - ICON / 2, cy - ICON / 2, ICON, ICON);
          g.lineStyle(2, 0x000000, 1).strokeRect(ix - ICON / 2, cy - ICON / 2, ICON, ICON);
          ui.letters[k]!.setPosition(ix, cy).setText(ic?.letter ?? '');
        }
        y += ROW_H;
      }
    }
  }
}
