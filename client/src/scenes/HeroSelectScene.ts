import Phaser from 'phaser';
import { HEROES, type HeroDef, type JoinOptions, type Team } from '@rift/shared';
import { audio } from '../audio';
import { WORLD_COLOR, TEAM_COLOR, css } from '../render/colors';
import { heroColor } from '../render/heroInfo';
import { cooldownAt } from '../ui/skillText';
import { Backdrop } from '../ui/backdrop';
import { loadProfile, saveProfile, type TeamPref } from '../ui/profile';
import {
  CLASS_LABEL, CLASS_TRAIT_TEXT, DIFFICULTY_LABEL, WORLD_LABEL, heroStatLines, isPlayable, resolveSelection, rosterByClass, type RosterEntry,
} from '../ui/roster';
import { FONT, label, makeButton, PAL } from '../ui/widgets';
import { useUiCamera, viewSize } from '../render/display';
import type { PlayMode } from './MenuScene';

const MARGIN = 24;
const TEAM_OPTIONS: { pref: TeamPref; text: string }[] = [
  { pref: 'blue', text: 'Xanh' },
  { pref: 'red', text: 'Đỏ' },
  { pref: 'auto', text: 'Tự động' },
];

const MODE_TEXT: Record<PlayMode, string> = {
  bots: 'Chơi với bot (bot lấp chỗ trống)',
  online: 'Chơi online (phòng chung, không bot)',
  room: 'Chơi cùng bạn (phòng riêng, có thể thêm bot)',
  practice: 'Huấn luyện 1 đấu 1 (đồ miễn phí, chọn cấp trong trận)',
};

/** Join options of a custom room: join the friend's room by code, or create a new one (lobby). */
function roomJoin(code: string | undefined): JoinOptions & { roomCode?: string } {
  return code ? { roomCode: code } : { lobby: true };
}

/** Hero select: 15-hero grid by class (only heroes with a HeroDef are selectable), detail panel, team pick, start. */
export class HeroSelectScene extends Phaser.Scene {
  private backdrop!: Backdrop;
  private root: Phaser.GameObjects.Container | null = null;
  private mode: PlayMode = 'bots';
  private selected = '';
  private team: TeamPref = 'auto';

  constructor() {
    super('HeroSelect');
  }

  create(): void {
    useUiCamera(this);
    audio.install();
    audio.playMusic('menu');
    this.mode = (this.registry.get('playMode') as PlayMode | undefined) ?? 'bots';
    const prof = loadProfile();
    this.team = prof.team;
    this.selected = resolveSelection(prof.heroId, HEROES);
    this.backdrop = new Backdrop(this);
    this.build();
    const onResize = (): void => this.build();
    this.scale.on('resize', onResize);
    const kb = this.input.keyboard!;
    kb.on('keydown-ENTER', () => this.start());
    kb.on('keydown-ESC', () => this.back());
    kb.on('keydown-LEFT', () => this.moveSel(-1, 0));
    kb.on('keydown-RIGHT', () => this.moveSel(1, 0));
    kb.on('keydown-UP', () => this.moveSel(0, -1));
    kb.on('keydown-DOWN', () => this.moveSel(0, 1));
    this.events.once('shutdown', () => {
      this.scale.off('resize', onResize);
      this.backdrop.destroy();
      this.root = null;
    });
  }

  private moveSel(dc: number, dr: number): void {
    const cols = rosterByClass();
    let c = cols.findIndex((g) => g.heroes.some((x) => x.id === this.selected));
    if (c < 0) c = 0;
    let r = Math.max(0, cols[c]!.heroes.findIndex((x) => x.id === this.selected));
    c = (c + dc + cols.length) % cols.length;
    r = Math.min(2, Math.max(0, r + dr));
    this.select(cols[c]!.heroes[r]!.id);
  }

  private select(id: string): void {
    if (id === this.selected) return;
    this.selected = id;
    audio.play('uiHover');
    this.rebuild();
  }

  /** Rebuild after the current input event finishes (never destroy a button inside its own click handler). */
  private rebuild(): void {
    this.time.delayedCall(0, () => { if (this.root) this.build(); });
  }

  private back(): void {
    audio.play('uiBack');
    this.scene.start('Menu');
  }

  private start(): void {
    if (!isPlayable(this.selected, HEROES)) {
      audio.play('castFail');
      return;
    }
    const prof = saveProfile({ heroId: this.selected, team: this.team });
    const join: JoinOptions = {
      name: prof.name,
      heroId: this.selected,
      ...(this.team === 'auto' ? {} : { team: this.team as Team }),
      ...(this.mode === 'bots' ? { fillBots: true } : {}),
      ...(this.mode === 'practice' ? { practice: true } : {}),
      ...(this.mode === 'room' ? roomJoin(this.registry.get('roomCode') as string | undefined) : {}),
    };
    this.registry.set('join', join);
    this.scene.start('Boot');
  }

  private build(): void {
    this.root?.destroy();
    const { width: w, height: h } = viewSize(this);
    this.backdrop.resize(w, h);
    const root = this.add.container(0, 0);
    this.root = root;

    root.add(label(this, MARGIN, 30, 'CHỌN TƯỚNG', 28, '#fde047', [0, 0.5]));
    root.add(label(this, MARGIN + 250, 32, MODE_TEXT[this.mode], 14, PAL.dim, [0, 0.5]));

    // Grid: 5 class columns x 3 rows.
    const gridW = Math.min(680, Math.floor(w * 0.56));
    const gap = 8;
    const colW = Math.floor((gridW - gap * 4) / 5);
    const gridTop = 64;
    const cardH = Math.max(84, Math.min(112, Math.floor((h - 64 - 40 - 120 - 56) / 3)));
    const groups = rosterByClass();
    groups.forEach((g, ci) => {
      const x = MARGIN + ci * (colW + gap);
      root.add(label(this, x + colW / 2, gridTop + 10, CLASS_LABEL[g.heroClass], 15, '#c4b5fd'));
      g.heroes.forEach((hero, ri) => this.card(root, hero, x, gridTop + 30 + ri * (cardH + gap), colW, cardH));
    });

    // Team picker under the grid.
    const teamY = gridTop + 30 + 3 * (cardH + gap) + 24;
    root.add(label(this, MARGIN, teamY, 'Phe:', 15, PAL.dim, [0, 0.5]));
    const bw = 92;
    TEAM_OPTIONS.forEach((o, i) => {
      const b = makeButton(this, MARGIN + 60 + bw / 2 + i * (bw + 8), teamY, bw, 34, o.text, () => {
        this.team = o.pref;
        saveProfile({ team: o.pref });
        this.rebuild();
      }, { size: 15 });
      const on = this.team === o.pref;
      b.box.setStrokeStyle(on ? 3 : 2, on ? PAL.accent : o.pref === 'auto' ? PAL.border : TEAM_COLOR[o.pref]);
      b.text.setColor(on ? '#fde047' : PAL.text);
      root.add(b.objs);
    });

    // Detail panel on the right.
    const px = MARGIN + gridW + 24;
    const pw = Math.max(300, w - px - MARGIN);
    const ph = h - gridTop - 90;
    const panel = this.add.rectangle(px + pw / 2, gridTop + ph / 2, pw, ph, PAL.panel, 0.92).setStrokeStyle(3, PAL.border);
    root.add(panel);
    this.detail(root, px + 14, gridTop + 12, pw - 28, ph - 20);

    // Bottom bar.
    const back = makeButton(this, MARGIN + 80, h - 36, 160, 44, 'Quay lại', () => this.back(), { size: 18 });
    const go = makeButton(this, w - MARGIN - 110, h - 36, 220, 48, 'Vào trận', () => this.start(), { primary: true, size: 22 });
    go.setEnabled(isPlayable(this.selected, HEROES));
    root.add([...back.objs, ...go.objs]);
    root.add(label(this, w / 2, h - 36, '←↑↓→ chọn  ·  Enter vào trận  ·  Esc quay lại', 12, PAL.dim));
  }

  private card(root: Phaser.GameObjects.Container, hero: RosterEntry, x: number, y: number, w: number, h: number): void {
    const playable = isPlayable(hero.id, HEROES);
    const sel = hero.id === this.selected;
    const bg = this.add.rectangle(x + w / 2, y + h / 2, w, h, sel ? PAL.panelHi : PAL.panel, 0.92).setStrokeStyle(sel ? 3 : 2, sel ? PAL.accent : PAL.border);
    bg.setInteractive({ useHandCursor: true });
    bg.on('pointerdown', () => {
      audio.play('uiClick');
      this.selected = hero.id;
      this.rebuild();
    });
    bg.on('pointerover', () => { if (!sel) bg.setFillStyle(PAL.panelHi); });
    bg.on('pointerout', () => { if (!sel) bg.setFillStyle(PAL.panel); });
    const cy = y + Math.round(h * 0.34);
    const color = playable ? heroColor({ defId: hero.id }) : WORLD_COLOR[hero.world];
    const disc = this.add.circle(x + w / 2, cy, 22, color).setStrokeStyle(3, 0x000000);
    const initial = label(this, x + w / 2, cy, hero.name.charAt(0).toUpperCase(), 22, '#0b0f1a');
    initial.setStroke('#ffffff', 2);
    const name = label(this, x + w / 2, y + Math.round(h * 0.68), hero.name, 13, playable ? PAL.text : PAL.dim);
    const sub = label(this, x + w / 2, y + Math.round(h * 0.86), playable ? hero.title : 'Sắp ra mắt', 10, playable ? PAL.dim : '#fbbf24');
    sub.setWordWrapWidth(w - 6);
    const parts = [bg, disc, initial, name, sub];
    if (!playable) {
      for (const p of [disc, initial, name]) p.setAlpha(0.4);
      const lock = label(this, x + w - 12, y + 12, 'KHÓA', 9, '#fbbf24');
      parts.push(lock);
    }
    root.add(parts);
  }

  private detail(root: Phaser.GameObjects.Container, x: number, y0: number, w: number, hMax: number): void {
    const entry = rosterByClass().flatMap((g) => g.heroes).find((r) => r.id === this.selected);
    if (!entry) return;
    const def: HeroDef | undefined = HEROES[entry.id];
    // Try the largest font that fits the panel (10 cards worth of long skill texts must not overflow at 1024x768).
    const sizes = def ? [13, 12, 11, 10, 9] : [13];
    for (const fs of sizes) {
      const tmp = this.add.container(0, 0);
      const bottom = this.detailBody(tmp, entry, def, x, y0, w, fs);
      if (bottom - y0 <= hMax || fs === sizes[sizes.length - 1]) {
        root.add(tmp);
        return;
      }
      tmp.destroy();
    }
  }

  /** Fills the detail text into `into` and returns the bottom y. */
  private detailBody(into: Phaser.GameObjects.Container, entry: RosterEntry, def: HeroDef | undefined, x: number, y0: number, w: number, fs: number): number {
    let y = y0;
    const add = (text: string, size: number, color: string, bold = false, gapAfter = 6): void => {
      const t = this.add
        .text(x, y, text, { fontFamily: FONT, fontSize: `${size}px`, color, fontStyle: bold ? 'bold' : 'normal', wordWrap: { width: w }, stroke: '#000000', strokeThickness: 2, lineSpacing: 2 })
        .setOrigin(0, 0);
      into.add(t);
      y += t.height + gapAfter;
    };
    add(entry.name, 26, css(WORLD_COLOR[entry.world]), true, 0);
    add(entry.title, 15, PAL.text);
    add(`Thế giới: ${WORLD_LABEL[entry.world]}   Hệ: ${CLASS_LABEL[entry.heroClass]}${def ? `   ${DIFFICULTY_LABEL[def.difficulty]}` : ''}`, 13, PAL.dim);
    if (!def) {
      add('Sắp ra mắt', 20, '#fbbf24', true, 8);
      add(`Đặc tính hệ: ${CLASS_TRAIT_TEXT[entry.heroClass]}`, 13, '#a7f3d0');
      add(`Tướng này chưa có dữ liệu chiêu thức. Hiện chơi được: ${Object.values(HEROES).map((d) => d.name).join(', ')}.`, 13, PAL.dim);
      return y;
    }
    const gap = fs >= 12 ? 8 : 5;
    add(`Chỉ số gốc (cấp 1): ${heroStatLines(def).join('  ·  ')}`, fs, '#fde68a', false, gap);
    add(`Đặc tính hệ: ${CLASS_TRAIT_TEXT[def.heroClass]}`, fs, '#a7f3d0', false, gap);
    add(`Nội tại - ${def.passive.name}`, fs + 1, '#fcd34d', true, 1);
    add(def.passive.description, fs, PAL.text, false, gap);
    def.skills.forEach((s, i) => {
      add(`${i + 1} - ${s.name}  (hồi ${Math.round(cooldownAt(s, 1) / 100) / 10}s)`, fs + 1, '#93c5fd', true, 1);
      add(s.description, fs, PAL.text, false, gap);
    });
    return y;
  }

  override update(_t: number, dt: number): void {
    this.backdrop.update(dt);
  }
}

