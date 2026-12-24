import { FOUNTAIN_RADIUS, ITEM_CLASSES, ITEM_SLOTS, SELL_REFUND_RATIO, SHOP_RADIUS, getItem, type HeroClass, type ItemDef, type MapDef, type ShopFailReason, type Team } from '@rift/shared';

export interface BuyCtx {
  gold: number;
  /** HeroView.items: '' = empty slot. */
  items: readonly string[];
  /** Inside the shop zone (see inShopZone). */
  inShop: boolean;
  dead: boolean;
  /** Practice room: any place, no price. */
  free?: boolean;
}

/** Vietnamese text for a refused buy / sell (ShopEvent.reason). */
export const SHOP_FAIL_TEXT: Readonly<Record<ShopFailReason, string>> = {
  unknownItem: 'Món đồ không tồn tại',
  gold: 'Không đủ vàng',
  slots: 'Hết ô đồ (bán bớt một món)',
  range: 'Phải ở gần nhà chính hoặc suối để mua',
  duplicate: 'Đã có món này (nội tại không cộng dồn)',
  emptySlot: 'Ô đồ trống',
};

/** Short label for a greyed-out Buy button. */
export const SHOP_SHORT_TEXT: Readonly<Record<ShopFailReason, string>> = {
  unknownItem: 'Lỗi',
  gold: 'Thiếu vàng',
  slots: 'Đầy ô',
  range: 'Xa nhà',
  duplicate: 'Đã có',
  emptySlot: 'Trống',
};

export function shopFailText(reason: ShopFailReason | undefined): string {
  return reason ? (SHOP_FAIL_TEXT[reason] ?? reason) : 'Giao dịch thất bại';
}

/** Number of filled item slots. */
export function usedSlots(items: readonly string[]): number {
  let n = 0;
  for (let i = 0; i < ITEM_SLOTS; i++) if (items[i]) n++;
  return n;
}

/**
 * Why the Buy button should be greyed out, or null when buying looks possible. Mirrors the server rules
 * (range, duplicate passive, slots, gold) for display only; the server validates for real.
 */
export function buyBlock(itemId: string, ctx: BuyCtx): ShopFailReason | null {
  const item = getItem(itemId);
  if (!item) return 'unknownItem';
  if (!ctx.inShop && !ctx.dead && !ctx.free) return 'range';
  if (item.passive && ctx.items.includes(itemId)) return 'duplicate';
  if (usedSlots(ctx.items) >= ITEM_SLOTS) return 'slots';
  if (ctx.gold < item.cost && !ctx.free) return 'gold';
  return null;
}

/** True inside SHOP_RADIUS of the own nexus or inside the own fountain. */
export function inShopZone(x: number, y: number, map: MapDef, team: Team): boolean {
  const b = map.bases[team];
  return Math.hypot(x - b.nexus.x, y - b.nexus.y) <= SHOP_RADIUS || Math.hypot(x - b.fountain.x, y - b.fountain.y) <= FOUNTAIN_RADIUS;
}

/** Gold refunded when selling an item. */
export function sellValue(itemId: string): number {
  const item = getItem(itemId);
  return item ? Math.floor(item.cost * SELL_REFUND_RATIO) : 0;
}

/** True when the item is recommended for the hero class (ITEM_CLASSES). */
export function suitsClass(itemId: string, heroClass: HeroClass | undefined): boolean {
  return !!heroClass && (ITEM_CLASSES[itemId]?.includes(heroClass) ?? false);
}

/** Icon hint "L:#rrggbb" -> letter and 0xRRGGBB (fallback: first letter of the name, grey). */
export function parseIcon(item: Pick<ItemDef, 'icon' | 'name'>): { letter: string; color: number } {
  const m = /^(.):#([0-9a-fA-F]{6})$/.exec(item.icon ?? '');
  if (m) return { letter: m[1]!.toUpperCase(), color: parseInt(m[2]!, 16) };
  return { letter: item.name.charAt(0).toUpperCase() || '?', color: 0x9ca3af };
}

const STAT_LABEL: readonly [keyof ItemDef['stats'], string, 'int' | 'pct'][] = [
  ['maxHp', 'Máu', 'int'],
  ['ad', 'Sát thương', 'int'],
  ['ap', 'Phép', 'int'],
  ['armor', 'Giáp', 'int'],
  ['mr', 'Kháng phép', 'int'],
  ['attackSpeed', 'Tốc đánh', 'pct'],
  ['moveSpeed', 'Tốc chạy', 'int'],
  ['cdr', 'Hồi chiêu', 'pct'],
  ['lifesteal', 'Hút máu', 'pct'],
  ['hpRegen', 'Hồi máu/giây', 'int'],
];

/** "+35 Sát thương" style lines for the item's flat stats. */
export function itemStatLines(item: Pick<ItemDef, 'stats'>): string[] {
  const out: string[] = [];
  for (const [key, label, kind] of STAT_LABEL) {
    const v = item.stats[key];
    if (!v) continue;
    out.push(kind === 'pct' ? `+${Math.round(v * 100)}% ${label}` : `+${Math.round(v)} ${label}`);
  }
  return out;
}
