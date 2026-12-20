import type { HeroDef } from '../types';

/** Mor'Ghul: necromancer, hard mage (soul drain, skeletons, curse that raises the dead). Numbers per GAME_DESIGN §6. */
export const morghul: HeroDef = {
  id: 'morghul',
  name: "Mor'Ghul",
  title: 'Chiêu hồn sư',
  world: 'abyss',
  heroClass: 'mage',
  difficulty: 'hard',
  spriteSize: 32,
  collisionRadius: 20,
  basicAttack: { type: 'ranged', projectileSpeed: 1300, windupMs: 300 },
  passive: {
    id: 'morghul_p',
    name: 'Gặt hồn',
    description: 'Khi lính địch chết trong bán kính 500px, hồi 2% máu tối đa.',
    hooks: [
      {
        on: 'onUnitDeathNearby',
        radius: 500,
        unitFilter: { team: 'enemy', kinds: ['minion'] },
        effects: [{ type: 'heal', to: 'caster', amount: { casterMaxHpPct: 0.02 } }],
      },
    ],
  },
  summons: [
    {
      id: 'morghul_skeleton',
      name: 'Xương binh',
      stats: { maxHp: 260, ad: 32, ap: 0, armor: 12, mr: 0, attackSpeed: 0.9, attackRange: 110, moveSpeed: 310, cdr: 0, lifesteal: 0 },
      collisionRadius: 16,
      basicAttack: { type: 'melee', windupMs: 250 },
      ai: 'attackNearest',
    },
  ],
  skills: [
    {
      id: 'morghul_1',
      slot: 1,
      name: 'Hút hồn',
      description: 'Rút linh hồn một kẻ địch (550px), gây sát thương phép và hồi máu bằng 50% sát thương gây ra.',
      maxRank: 4,
      cooldownMs: [6500, 6000, 5500, 5000],
      targeting: 'unit',
      castRange: 550,
      castTimeMs: 150,
      indicator: { shape: 'unit', range: 550 },
      actions: [
        {
          kind: 'target',
          filter: { team: 'enemy' },
          fx: 'soulDrain',
          effects: [
            { type: 'damage', damageType: 'magic', amount: { base: [65, 100, 135, 170], apRatio: 0.7 } },
            { type: 'heal', to: 'caster', amount: { lastDamagePct: 0.5 } },
          ],
        },
      ],
    },
    {
      id: 'morghul_2',
      slot: 2,
      name: 'Gọi xương binh',
      description: 'Triệu hồi 2 xương binh chiến đấu cho bạn trong 10 giây; xương trồi lên gây sát thương phép nhẹ quanh Mor\'Ghul.',
      maxRank: 4,
      cooldownMs: [16000, 15000, 14000, 13000],
      targeting: 'self',
      castRange: 0,
      indicator: { shape: 'self', radius: 200 },
      actions: [
        {
          kind: 'circle',
          radius: 200,
          at: 'caster',
          filter: { team: 'enemy' },
          fx: 'boneBurst',
          onHit: [{ type: 'damage', damageType: 'magic', amount: { base: [30, 55, 80, 105], apRatio: 0.4 } }],
        },
        {
          kind: 'self',
          effects: [{ type: 'summon', summonId: 'morghul_skeleton', count: 2, durationMs: 10000, at: 'caster' }],
        },
      ],
    },
    {
      id: 'morghul_3',
      slot: 3,
      name: 'Lời nguyền',
      description: 'Phủ lời nguyền bán kính 350px trong 5 giây, gây sát thương phép liên tục; kẻ địch chết trong vùng hóa thành xương binh phe bạn (10 giây).',
      maxRank: 2,
      cooldownMs: [85000, 68000],
      targeting: 'point',
      castRange: 700,
      indicator: { shape: 'circle', radius: 350, range: 700 },
      actions: [
        {
          kind: 'zone',
          shape: { type: 'circle', radius: 350 },
          at: 'point',
          durationMs: 5000,
          tickMs: 500,
          fx: 'soulCurse',
          groups: [
            {
              filter: { team: 'enemy' },
              onTick: [{ type: 'damage', damageType: 'magic', amount: { base: [32, 50], apRatio: 0.12 } }],
            },
          ],
          onUnitDeath: {
            filter: { team: 'enemy', kinds: ['hero', 'minion', 'monster'] },
            effects: [{ type: 'summon', summonId: 'morghul_skeleton', count: 1, durationMs: 10000, at: 'target' }],
          },
        },
      ],
    },
  ],
};
