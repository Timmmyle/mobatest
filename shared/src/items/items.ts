import type { HeroClass, ItemDef } from '../types';

/*
 * 12 shop items. Stats has no crit stat, so there is no crit item.
 * Total cdr from 3 items may exceed MAX_CDR; the engine clamps it.
 * Prices tuned for income: 500 start, +2/s, minions 15-20, hero kill 300.
 */
export const ITEMS: Readonly<Record<string, ItemDef>> = {
  gio_toc_hai: {
    id: 'gio_toc_hai',
    name: 'Giày Gió Vết Nứt',
    description: '+35 tốc chạy.',
    cost: 300,
    stats: { moveSpeed: 35 },
    icon: 'B:#4fc3f7',
  },
  kiem_han_thach: {
    id: 'kiem_han_thach',
    name: 'Kiếm Hắc Thạch',
    description: '+35 sát thương vật lý.',
    cost: 800,
    stats: { ad: 35 },
    icon: 'K:#e57373',
  },
  cung_bao_toc: {
    id: 'cung_bao_toc',
    name: 'Cung Bão Tốc',
    description: '+35 sát thương, +35% tốc đánh. Đòn đánh thường gây thêm 25 sát thương phép.',
    cost: 1800,
    stats: { ad: 35, attackSpeed: 0.35 },
    passive: {
      id: 'cung_bao_toc_p',
      name: 'Mũi tên chớp',
      description: 'Đòn đánh thường gây thêm 25 sát thương phép.',
      hooks: [
        {
          on: 'onBasicHit',
          effects: [{ type: 'damage', damageType: 'magic', amount: { base: 25 } }],
        },
      ],
    },
    icon: 'C:#ffb74d',
  },
  truong_pha_le: {
    id: 'truong_pha_le',
    name: 'Trượng Pha Lê',
    description: '+50 sức mạnh phép thuật.',
    cost: 1100,
    stats: { ap: 50 },
    icon: 'T:#ba68c8',
  },
  nhan_thoi_khac: {
    id: 'nhan_thoi_khac',
    name: 'Nhẫn Thời Khắc',
    description: '+15% giảm hồi chiêu, +150 máu.',
    cost: 1000,
    stats: { cdr: 0.15, maxHp: 150 },
    icon: 'N:#81d4fa',
  },
  tim_da_co: {
    id: 'tim_da_co',
    name: 'Tim Đá Cổ',
    description: '+350 máu tối đa.',
    cost: 800,
    stats: { maxHp: 350 },
    icon: 'H:#a5d6a7',
  },
  giap_da_ham: {
    id: 'giap_da_ham',
    name: 'Giáp Đá Hầm',
    description: '+40 giáp.',
    cost: 850,
    stats: { armor: 40 },
    icon: 'G:#bcaaa4',
  },
  ao_choang_hu_vo: {
    id: 'ao_choang_hu_vo',
    name: 'Áo Choàng Hư Vô',
    description: '+40 kháng phép.',
    cost: 850,
    stats: { mr: 40 },
    icon: 'A:#9fa8da',
  },
  rang_huyet_ma: {
    id: 'rang_huyet_ma',
    name: 'Răng Huyết Ma',
    description: '+30 sát thương, +12% hút máu.',
    cost: 1400,
    stats: { ad: 30, lifesteal: 0.12 },
    icon: 'R:#c62828',
  },
  khien_thanh_tri: {
    id: 'khien_thanh_tri',
    name: 'Khiên Thành Trì',
    description: '+400 máu, +30 giáp. Khi máu dưới 30%, nhận khiên 15% máu tối đa (hồi 60 giây).',
    cost: 2600,
    stats: { maxHp: 400, armor: 30 },
    passive: {
      id: 'khien_thanh_tri_p',
      name: 'Phòng tuyến cuối',
      description: 'Khi máu dưới 30%, nhận khiên bằng 15% máu tối đa trong 3 giây (hồi 60 giây).',
      hooks: [
        {
          on: 'onDamaged',
          condition: { casterHpBelowPct: 0.3 },
          cooldownMs: 60000,
          effects: [
            {
              type: 'shield',
              to: 'caster',
              key: 'khien_thanh_tri',
              durationMs: 3000,
              amount: { casterMaxHpPct: 0.15 },
            },
          ],
        },
      ],
    },
    icon: 'S:#78909c',
  },
  truong_tinh_van: {
    id: 'truong_tinh_van',
    name: 'Trượng Tinh Vân',
    description: '+70 sức mạnh phép, +10% giảm hồi chiêu. Tăng 15% tổng sức mạnh phép.',
    cost: 2800,
    stats: { ap: 70, cdr: 0.1 },
    passive: {
      id: 'truong_tinh_van_p',
      name: 'Tinh tú hội tụ',
      description: 'Tăng 15% tổng sức mạnh phép.',
      statMods: [{ stat: 'ap', mode: 'pct', value: 0.15 }],
    },
    icon: 'V:#7e57c2',
  },
  luoi_hai_bong_dem: {
    id: 'luoi_hai_bong_dem',
    name: 'Lưỡi Hái Bóng Đêm',
    description: '+55 sát thương, +10% giảm hồi chiêu. Đánh từ phía sau gây thêm 20% sát thương.',
    cost: 2400,
    stats: { ad: 55, cdr: 0.1 },
    passive: {
      id: 'luoi_hai_bong_dem_p',
      name: 'Nhát đâm lưng',
      description: 'Sát thương gây ra từ phía sau mục tiêu tăng 20%.',
      hooks: [{ on: 'onBeforeDamage', condition: { fromBehind: true }, damageMult: 1.2 }],
    },
    icon: 'L:#455a64',
  },
};

/** Which classes each item suits (UI hint / bot shopping). Not part of ItemDef. */
export const ITEM_CLASSES: Readonly<Record<string, readonly HeroClass[]>> = {
  gio_toc_hai: ['tank', 'fighter', 'assassin', 'mage', 'marksman'],
  kiem_han_thach: ['fighter', 'assassin', 'marksman'],
  cung_bao_toc: ['marksman', 'fighter'],
  truong_pha_le: ['mage'],
  nhan_thoi_khac: ['mage', 'assassin', 'tank'],
  tim_da_co: ['tank', 'fighter'],
  giap_da_ham: ['tank', 'fighter'],
  ao_choang_hu_vo: ['tank', 'fighter', 'marksman'],
  rang_huyet_ma: ['fighter', 'marksman', 'assassin'],
  khien_thanh_tri: ['tank', 'fighter'],
  truong_tinh_van: ['mage'],
  luoi_hai_bong_dem: ['assassin', 'fighter'],
};

export function getItem(id: string): ItemDef | undefined {
  return ITEMS[id];
}
