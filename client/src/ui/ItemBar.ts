import Phaser from 'phaser';
import { ITEM_SLOTS, getItem, type MapDef } from '@rift/shared';
import type { HeroView } from '../net';
import { uiState } from '../input/castSettings';
import { frame } from '../render/frameState';
import { FONT } from './widgets';
import { inShopZone, itemStatLines, parseIcon, sellValue } from './shopLogic';

const SLOT = 38;
const GAP = 6;
/** Half width of the 3 skill slots (58*3 + 10*2) / 2, to sit right next to the SkillBar. */
const SKILL_HALF = 97;

/** Left x of the first item slot for a screen of width `w`. */
function itemBarLeft(w: number): number {
  return Math.round(w / 2) + SKILL_HALF + 16 + 38 + 10; // right of skill slots, past the (left side) passive mirror gap
}

/** Right edge of the item bar, so the minimap can step out of its way. */
export function itemBarRight(w: number): number {
  return itemBarLeft(w) + ITEM_SLOTS * (SLOT + GAP) - GAP + 4;
}

/** Height the item bar (slots + hint text) takes from the bottom of the screen. */
export const ITEM_BAR_HEIGHT = 14 + SLOT + 26;

/** ITEM_SLOTS item slots next to the skill slots, plus a "[P] Cửa hàng" hint that lights up when buying is possible. */
export class ItemBar {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly letters: Phaser.GameObjects.Text[] = [];
  private readonly hint: Phaser.GameObjects.Text;
  private readonly msg: Phaser.GameObjects.Text;
  private readonly tip: Phaser.GameObjects.Text;
  private readonly zones: Phaser.GameObjects.Zone[] = [];
  private hover = -1;
  private msgAt = -1e9;

  constructor(private readonly scene: Phaser.Scene, private readonly map: MapDef, private readonly onOpenShop: () => void) {
    this.g = scene.add.graphics().setDepth(5);
    for (let i = 0; i < ITEM_SLOTS; i++) {
      this.letters.push(scene.add.text(0, 0, '', { fontFamily: FONT, fontSize: '20px', color: '#111827', fontStyle: 'bold' }).setOrigin(0.5).setDepth(6));
      const z = scene.add.zone(0, 0, SLOT, SLOT).setOrigin(0.5).setInteractive({ useHandCursor: true });
      z.on('pointerover', () => { uiState.overUi = true; this.hover = i; });
      z.on('pointerout', () => { uiState.overUi = false; this.hover = -1; });
      z.on('pointerdown', () => this.onOpenShop());
      this.zones.push(z);
    }
    this.hint = scene.add.text(0, 0, '[P] Cửa hàng', { fontFamily: FONT, fontSize: '12px', color: '#9ca3af', stroke: '#000000', strokeThickness: 3 }).setOrigin(0, 1).setDepth(6);
    this.msg = scene.add.text(0, 0, '', { fontFamily: FONT, fontSize: '13px', color: '#fca5a5', stroke: '#000000', strokeThickness: 4 }).setOrigin(0, 1).setDepth(6);
    this.tip = scene.add.text(0, 0, '', { fontFamily: FONT, fontSize: '12px', color: '#f9fafb', backgroundColor: '#0b1220', padding: { x: 6, y: 4 }, wordWrap: { width: 250 } }).setOrigin(0, 1).setDepth(22).setVisible(false);
  }

  destroy(): void {
    uiState.overUi = false;
    this.g.destroy();
    for (const t of [...this.letters, this.hint, this.msg, this.tip]) t.destroy();
    for (const z of this.zones) z.destroy();
  }

  /** Short result text (buy / sell failure or success) next to the bar. */
  message(text: string, ok: boolean): void {
    this.msgAt = this.scene.time.now;
    this.msg.setText(text).setColor(ok ? '#86efac' : '#fca5a5');
  }

  update(me: HeroView | null, w: number, h: number): void {
    const g = this.g;
    g.clear();
    const show = !!me;
    for (const t of [...this.letters, this.hint]) t.setVisible(show);
    for (const z of this.zones) z.input!.enabled = show;
    if (!me) {
      this.msg.setVisible(false);
      this.tip.setVisible(false);
      return;
    }
    const x0 = itemBarLeft(w);
    const cy = h - 14 - SLOT / 2;
    const now = this.scene.time.now;
    const inShop = inShopZone(me.x, me.y, this.map, me.team as 'blue' | 'red');
    const free = !!frame.snap?.practice;
    const canShop = inShop || me.dead || free;
    const pulse = 0.55 + Math.sin(now / 220) * 0.25;

    for (let i = 0; i < ITEM_SLOTS; i++) {
      const cx = x0 + i * (SLOT + GAP) + SLOT / 2;
      const id = me.items[i] ?? '';
      const item = getItem(id);
      const ic = item ? parseIcon(item) : null;
      g.fillStyle(ic ? ic.color : 0x1f2937, ic ? 1 : 0.8).fillRect(cx - SLOT / 2, cy - SLOT / 2, SLOT, SLOT);
      if (ic) g.fillStyle(0xffffff, 0.15).fillRect(cx - SLOT / 2 + 3, cy - SLOT / 2 + 3, SLOT - 6, 6);
      g.lineStyle(2, this.hover === i ? 0xffffff : 0x000000, 1).strokeRect(cx - SLOT / 2, cy - SLOT / 2, SLOT, SLOT);
      this.letters[i]!.setPosition(cx, cy).setText(ic?.letter ?? '');
      this.zones[i]!.setPosition(cx, cy);
    }
    const bx0 = x0 - 2;
    const barW = ITEM_SLOTS * (SLOT + GAP) - GAP + 4;
    if (canShop) g.lineStyle(2, 0x4ade80, pulse).strokeRect(bx0 - 2, cy - SLOT / 2 - 4, barW + 4, SLOT + 8);
    this.hint
      .setPosition(x0, cy - SLOT / 2 - 7)
      .setText(free ? '[P] Đồ miễn phí' : me.dead ? '[P] Cửa hàng (mua mọi nơi)' : inShop ? '[P] Có thể mua!' : '[P] Cửa hàng')
      .setColor(canShop ? '#4ade80' : '#9ca3af');

    const age = now - this.msgAt;
    const showMsg = age >= 0 && age < 2500;
    this.msg.setVisible(showMsg).setPosition(x0, cy - SLOT / 2 - 24).setAlpha(showMsg ? Math.min(1, (2500 - age) / 500) : 0);

    const hid = this.hover >= 0 ? (me.items[this.hover] ?? '') : '';
    const hi = getItem(hid);
    if (hi) {
      const lines = [hi.name, ...itemStatLines(hi)];
      if (hi.passive) lines.push(`${hi.passive.name}: ${hi.passive.description}`);
      if (!free) lines.push(`Bán được ${sellValue(hid)} vàng`);
      this.tip.setVisible(true).setText(lines.join('\n')).setPosition(Math.min(x0, w - 260), cy - SLOT / 2 - 40);
    } else {
      this.tip.setVisible(false);
    }
  }
}
