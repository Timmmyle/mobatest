import type { HeroDef } from '../types';

/** Aldric: holy knight, easy fighter. Numbers per GAME_DESIGN §6 + ARCHITECTURE §6.7. */
export const aldric: HeroDef = {
  id: 'aldric',
  name: 'Aldric',
  title: 'Hiệp sĩ thánh',
  world: 'light',
  heroClass: 'fighter',
  difficulty: 'easy',
  spriteSize: 32,
  collisionRadius: 22,
  basicAttack: { type: 'melee', windupMs: 250 },
  passive: {
    id: 'aldric_p',
    name: 'Nhát thứ ba',
    description: 'Đòn đánh thường thứ 3 gây thêm 50% sát thương.',
    hooks: [{ on: 'onBasicAttack', everyNth: 3, damageMult: 1.5 }],
  },
  skills: [
    {
      id: 'aldric_1',
      slot: 1,
      name: 'Chém vòng cung',
      description: 'Chém hình nón 100° trong 250px, gây sát thương vật lý lên mọi kẻ địch trúng.',
      maxRank: 4,
      cooldownMs: [7000, 6500, 6000, 5500],
      targeting: 'direction',
      castRange: 250,
      castTimeMs: 150,
      indicator: { shape: 'cone', radius: 250, angleDeg: 100 },
      actions: [
        {
          kind: 'cone',
          radius: 250,
          angleDeg: 100,
          filter: { team: 'enemy' },
          fx: 'slash',
          onHit: [
            { type: 'damage', damageType: 'physical', amount: { base: [50, 85, 125, 160], adRatio: 1.15 } },
          ],
        },
      ],
    },
    {
      id: 'aldric_2',
      slot: 2,
      name: 'Xung phong',
      description: 'Chĩa kiếm lướt 300px theo hướng con trỏ, gây sát thương vật lý lên mọi kẻ địch trên đường, rồi nhận một khiên nhỏ trong 2 giây.',
      maxRank: 4,
      cooldownMs: [13000, 12000, 11000, 10000],
      targeting: 'direction',
      castRange: 300,
      indicator: { shape: 'line', length: 300, width: 90 },
      actions: [
        {
          kind: 'dash',
          to: 'aim',
          distance: 300,
          speed: 1200,
          hitRadius: 45,
          filter: { team: 'enemy' },
          onHitAlongPath: [
            { type: 'damage', damageType: 'physical', amount: { base: [40, 65, 90, 115], adRatio: 0.6 } },
          ],
        },
        {
          kind: 'self',
          effects: [
            {
              type: 'shield',
              key: 'aldric_2',
              durationMs: 2000,
              amount: { base: [60, 90, 120, 150], casterMaxHpPct: 0.05 },
            },
          ],
        },
      ],
    },
    {
      id: 'aldric_3',
      slot: 3,
      name: 'Phán xét',
      description: 'Nhảy lên mục tiêu (550px), gây sát thương vật lý cộng 25% máu đã mất của mục tiêu.',
      maxRank: 2,
      cooldownMs: [70000, 56000],
      targeting: 'unit',
      castRange: 550,
      indicator: { shape: 'unit', range: 550 },
      actions: [
        {
          kind: 'leapToTarget',
          speed: 1400,
          untargetable: true,
          onLand: [
            {
              type: 'damage',
              damageType: 'physical',
              amount: { base: [115, 210], adRatio: 1.45, targetMissingHpPct: 0.25 },
            },
          ],
        },
      ],
    },
  ],
};
