import Phaser from 'phaser';
import { viewSize } from '../render/display';
import { ITEMS, ITEM_SLOTS, getItem, type MapDef } from '@rift/shared';
import type { GameNet, HeroView } from '../net';
import { audio } from '../audio';
import { uiState } from '../input/castSettings';
import { frame } from '../render/frameState';
import { defOf } from '../render/heroInfo';
import { PAL, FONT, makeButton, type ButtonHandle } from './widgets';
import { SHOP_SHORT_TEXT, buyBlock, inShopZone, itemStatLines, parseIcon, sellValue, suitsClass } from './shopLogic';

const PW = 800;
const ROW_W = 380;
const ROW_H = 68;
const COLS = 2;
const HEAD_H = 56;
const INV_H = 130;
/** Width of one owned-item cell: all ITEM_SLOTS fit inside the panel. */
const INV_CELL = Math.floor((PW - 28) / ITEM_SLOTS);

interface Row {
  id: string;
  cost: number;
  btn: ButtonHandle;
  shown: string;
}

interface SlotUi {
  box: Phaser.GameObjects.Rectangle;
  letter: Phaser.GameObjects.Text;
  name: Phaser.GameObjects.Text;
  btn: ButtonHandle;
  shown: string;
}

function itemIcon(scene: Phaser.Scene, x: number, y: number, size: number, itemId: string): { box: Phaser.GameObjects.Rectangle; letter: Phaser.GameObjects.Text } {
  const item = getItem(itemId);
  const ic = item ? parseIcon(item) : { letter: '', color: 0x1f2937 };
  const box = scene.add.rectangle(x, y, size, size, ic.color).setStrokeStyle(2, 0x000000);
  const letter = scene.add
    .text(x, y, ic.letter, { fontFamily: FONT, fontSize: `${Math.round(size * 0.55)}px`, color: '#111827', fontStyle: 'bold' })
    .setOrigin(0.5);
  return { box, letter };
}

/**
 * Shop panel (P): all items with a Buy button each, and the ITEM_SLOTS owned slots with Sell. The client only sends
 * `buy` / `sell` and greys out buttons by the same rules as the server (shopLogic.buyBlock); the server decides.
 */
export class ShopPanel {
  private root: Phaser.GameObjects.Container | null = null;
  private rows: Row[] = [];
  private slots: SlotUi[] = [];
  private goldText: Phaser.GameObjects.Text | null = null;
  private zoneText: Phaser.GameObjects.Text | null = null;
  private msgText: Phaser.GameObjects.Text | null = null;
  private msgAt = -1e9;
  private lastKey = '';

  constructor(private readonly scene: Phaser.Scene, private readonly net: GameNet, private readonly map: MapDef) {}

  get open(): boolean {
    return this.root !== null;
  }

  toggle(hero: HeroView | null): void {
    if (this.root) this.close();
    else this.show(hero);
  }

  show(hero: HeroView | null): void {
    if (this.root) return;
    audio.play('uiClick');
    const s = this.scene;
    const items = Object.values(ITEMS);
    const rowsPerCol = Math.ceil(items.length / COLS);
    const ph = HEAD_H + rowsPerCol * ROW_H + INV_H + 20;
    const c = s.add.container(0, 0).setDepth(25);
    const panel = s.add.rectangle(0, 0, PW, ph, PAL.panel).setStrokeStyle(3, PAL.border);
    const top = -ph / 2;
    const left = -PW / 2;
    const title = s.add.text(left + 20, top + 18, 'Cửa hàng', { fontFamily: FONT, fontSize: '22px', color: '#fde047', stroke: '#000000', strokeThickness: 3 }).setOrigin(0, 0.5);
    this.goldText = s.add.text(left + 160, top + 18, '', { fontFamily: FONT, fontSize: '18px', color: '#fde047', stroke: '#000000', strokeThickness: 3 }).setOrigin(0, 0.5);
    this.zoneText = s.add.text(left + 330, top + 18, '', { fontFamily: FONT, fontSize: '13px', color: PAL.dim }).setOrigin(0, 0.5);
    const closeBtn = makeButton(s, PW / 2 - 70, top + 20, 110, 28, 'Đóng (P)', () => this.close(), { size: 14 });
    c.add([panel, title, this.goldText, this.zoneText, ...closeBtn.objs]);

    this.rows = [];
    const cls = hero ? defOf(hero)?.heroClass : undefined;
    items.forEach((item, i) => {
      const col = Math.floor(i / rowsPerCol);
      const r = i % rowsPerCol;
      const x0 = left + 14 + col * (ROW_W + 12);
      const y0 = top + HEAD_H + r * ROW_H;
      const suits = suitsClass(item.id, cls);
      const bg = s.add.rectangle(x0 + ROW_W / 2, y0 + ROW_H / 2 - 2, ROW_W, ROW_H - 4, suits ? 0x1b2a3a : PAL.bg).setStrokeStyle(2, suits ? 0x38bdf8 : PAL.border);
      const ic = itemIcon(s, x0 + 28, y0 + ROW_H / 2 - 2, 40, item.id);
      const name = s.add.text(x0 + 56, y0 + 6, `${item.name}${suits ? '  [hợp hệ]' : ''}`, { fontFamily: FONT, fontSize: '13px', color: suits ? '#7dd3fc' : '#f3f4f6', fontStyle: 'bold' });
      const cost = s.add.text(x0 + ROW_W - 44, y0 + ROW_H - 16, `${item.cost} vàng`, { fontFamily: FONT, fontSize: '12px', color: '#fde047' }).setOrigin(0.5);
      const stats = s.add.text(x0 + 56, y0 + 23, itemStatLines(item).join('  '), { fontFamily: FONT, fontSize: '11px', color: '#86efac' });
      const passiveText = item.passive ? item.passive.description : '';
      const passive = s.add.text(x0 + 56, y0 + 37, passiveText, { fontFamily: FONT, fontSize: '10px', color: '#c4b5fd', wordWrap: { width: ROW_W - 150 }, lineSpacing: 1 });
      passive.setY(y0 + 38);
      const btn = makeButton(s, x0 + ROW_W - 44, y0 + 22, 76, 28, 'Mua', () => this.net.buy(item.id), { size: 13, primary: true });
      c.add([bg, ic.box, ic.letter, name, cost, stats, passive, ...btn.objs]);
      this.rows.push({ id: item.id, cost: item.cost, btn, shown: '' });
    });

    // Owned items.
    const invTop = top + HEAD_H + rowsPerCol * ROW_H + 8;
    c.add(s.add.text(left + 20, invTop + 4, 'Đồ của bạn', { fontFamily: FONT, fontSize: '15px', color: PAL.text }).setOrigin(0, 0.5));
    this.slots = [];
    for (let i = 0; i < ITEM_SLOTS; i++) {
      const sx = left + 14 + i * INV_CELL + 22;
      const sy = invTop + 52;
      const ic = itemIcon(s, sx, sy, 40, '');
      const name = s.add.text(sx + 28, sy + 2, '(trống)', { fontFamily: FONT, fontSize: '12px', color: PAL.dim, wordWrap: { width: INV_CELL - 54 } }).setOrigin(0, 0.5);
      const btn = makeButton(s, sx - 22 + (INV_CELL - 10) / 2, sy + 38, INV_CELL - 10, 26, 'Bán', () => this.net.sell(i), { size: 12 });
      c.add([ic.box, ic.letter, name, ...btn.objs]);
      this.slots.push({ box: ic.box, letter: ic.letter, name, btn, shown: '\u0000' });
    }
    this.msgText = s.add.text(0, ph / 2 - 12, '', { fontFamily: FONT, fontSize: '14px', color: '#fca5a5', stroke: '#000000', strokeThickness: 3 }).setOrigin(0.5);
    c.add(this.msgText);

    this.root = c;
    this.lastKey = '';
    this.layout();
    uiState.shopOpen = true;
  }

  close(): void {
    if (!this.root) return;
    audio.play('uiBack');
    this.destroy();
  }

  destroy(): void {
    this.root?.destroy();
    this.root = null;
    this.rows = [];
    this.slots = [];
    uiState.shopOpen = false;
  }

  /** Result text of a buy / sell request (also shown when the panel is closed through the item bar). */
  message(text: string, ok: boolean): void {
    if (!this.msgText) return;
    this.msgAt = this.scene.time.now;
    this.msgText.setText(text).setColor(ok ? '#86efac' : '#fca5a5');
  }

  /** Re-center and scale the panel to the screen. */
  private layout(): void {
    if (!this.root) return;
    const { width: w, height: h } = viewSize(this.scene);
    const rowsPerCol = Math.ceil(Object.keys(ITEMS).length / COLS);
    const ph = HEAD_H + rowsPerCol * ROW_H + INV_H + 20;
    const k = Math.min(1, (w - 16) / PW, (h - 16) / ph);
    this.root.setPosition(Math.round(w / 2), Math.round(h / 2)).setScale(k);
  }

  update(hero: HeroView | null): void {
    if (!this.root) return;
    this.layout();
    const now = this.scene.time.now;
    const age = now - this.msgAt;
    this.msgText?.setAlpha(age >= 0 && age < 2500 ? 1 : 0);
    if (!hero) return;
    const inShop = inShopZone(hero.x, hero.y, this.map, hero.team as 'blue' | 'red');
    const free = !!frame.snap?.practice;
    const key = `${Math.floor(hero.gold)}|${hero.items.join(',')}|${inShop ? 1 : 0}|${hero.dead ? 1 : 0}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.goldText?.setText(free ? 'Miễn phí' : `Vàng: ${Math.floor(hero.gold)}`);
    this.zoneText?.setText(free ? 'Huấn luyện: mua ở mọi nơi' : hero.dead ? 'Đang chờ hồi sinh: mua được ở mọi nơi' : inShop ? 'Bạn đang ở khu cửa hàng' : 'Về gần nhà chính / suối để mua (B)');
    const ctx = { gold: hero.gold, items: hero.items, inShop, dead: hero.dead, free };
    for (const r of this.rows) {
      const block = buyBlock(r.id, ctx);
      const text = block ? SHOP_SHORT_TEXT[block] : 'Mua';
      if (text !== r.shown) {
        r.shown = text;
        r.btn.setLabel(text);
      }
      r.btn.setEnabled(block === null);
    }
    for (let i = 0; i < this.slots.length; i++) {
      const sl = this.slots[i]!;
      const id = hero.items[i] ?? '';
      if (id !== sl.shown) {
        sl.shown = id;
        const item = getItem(id);
        const ic = item ? parseIcon(item) : { letter: '', color: 0x1f2937 };
        sl.box.setFillStyle(ic.color);
        sl.letter.setText(ic.letter);
        sl.name.setText(item ? item.name : '(trống)').setColor(item ? '#f3f4f6' : PAL.dim);
        sl.btn.setLabel(!item ? 'Bán' : free ? 'Bỏ ra' : `Bán +${sellValue(id)}`);
      }
      sl.btn.setEnabled(id !== '');
    }
  }
}
