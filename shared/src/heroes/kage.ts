import type { HeroDef } from '../types';

/** Kage: ninja, hard assassin. Numbers per GAME_DESIGN §6. */
export const kage: HeroDef = {
  id: 'kage',
  name: 'Kage',
  title: 'Ninja bóng đêm',
  world: 'east',
  heroClass: 'assassin',
  difficulty: 'hard',
  spriteSize: 32,
  collisionRadius: 20,
  basicAttack: { type: 'melee', windupMs: 200 },
  passive: {
    id: 'kage_p',
    name: 'Đâm sau lưng',
    description: 'Gây thêm 20% sát thương khi tấn công từ phía sau mục tiêu.',
    hooks: [{ on: 'onBeforeDamage', source: 'any', condition: { fromBehind: true }, damageMult: 1.2 }],
  },
  skills: [
    {
      id: 'kage_1',
      slot: 1,
      name: 'Phi tiêu',
      description: 'Phóng phi tiêu thẳng 700px, gây sát thương vật lý lên mục tiêu đầu tiên trúng.',
      maxRank: 4,
      cooldownMs: [6000, 5500, 5000, 5000],
      targeting: 'direction',
      castRange: 700,
      castTimeMs: 100,
      indicator: { shape: 'line', length: 700, width: 50 },
      actions: [
        {
          kind: 'projectile',
          speed: 1800,
          range: 700,
          radius: 24,
          filter: { team: 'enemy' },
          fx: 'dart',
          onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [45, 85, 120, 160], adRatio: 1.15 } }],
        },
      ],
    },
    {
      id: 'kage_2',
      slot: 2,
      name: 'Ẩn thân',
      description: 'Biến mất khỏi tầm nhìn kẻ địch trong 2 giây và tăng 15% tốc độ chạy. Tấn công hoặc dùng chiêu sẽ lộ diện.',
      maxRank: 4,
      cooldownMs: [16000, 15000, 14000, 13000],
      targeting: 'self',
      castRange: 0,
      indicator: { shape: 'self' },
      actions: [
        {
          kind: 'self',
          effects: [
            { type: 'status', status: 'stealth', durationMs: 2000, fx: 'smoke' },
            {
              type: 'buff',
              key: 'kage_2',
              durationMs: 2000,
              mods: [{ stat: 'moveSpeed', mode: 'pct', value: 0.15 }],
            },
          ],
        },
      ],
    },
    {
      id: 'kage_3',
      slot: 3,
      name: 'Ám sát',
      description:
        'Dịch chuyển ra sau lưng mục tiêu (tầm 600px) và chém, gây sát thương vật lý lớn; nhân đôi nếu mục tiêu dưới 30% máu.',
      maxRank: 2,
      cooldownMs: [75000, 60000],
      targeting: 'unit',
      castRange: 600,
      indicator: { shape: 'unit', range: 600 },
      actions: [
        {
          kind: 'blink',
          to: 'behindTarget',
          distance: 600,
          onArrive: [
            {
              kind: 'target',
              filter: { team: 'enemy' },
              fx: 'assassinate',
              effects: [
                {
                  type: 'damage',
                  damageType: 'physical',
                  amount: { base: [120, 215], adRatio: 1.6 },
                  multiplierIf: [{ condition: { targetHpBelowPct: 0.3 }, multiplier: 2 }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};
