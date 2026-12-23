import type { HeroDef } from '../types';

/** Pyra: fire mage, specialist. Numbers per GAME_DESIGN §6. */
export const pyra: HeroDef = {
  id: 'pyra',
  name: 'Pyra',
  title: 'Hỏa pháp sư',
  world: 'light',
  heroClass: 'mage',
  difficulty: 'specialist',
  spriteSize: 32,
  collisionRadius: 20,
  basicAttack: { type: 'ranged', projectileSpeed: 1300, windupMs: 300 },
  passive: {
    id: 'pyra_p',
    name: 'Thiêu đốt',
    description: 'Chiêu thức của Pyra thiêu đốt mục tiêu, mất 2% máu tối đa mỗi giây trong 3 giây.',
    hooks: [
      {
        on: 'onSkillHit',
        effects: [
          {
            type: 'dot',
            key: 'pyra_burn',
            damageType: 'magic',
            tickMs: 1000,
            durationMs: 3000,
            amountPerTick: { targetMaxHpPct: 0.02 },
          },
        ],
      },
    ],
  },
  skills: [
    {
      id: 'pyra_1',
      slot: 1,
      name: 'Cầu lửa',
      description: 'Phóng cầu lửa bay 800px, nổ khi trúng địch đầu tiên (bán kính 120px) gây sát thương phép.',
      maxRank: 4,
      cooldownMs: [7000, 6500, 6000, 5500],
      targeting: 'direction',
      castRange: 800,
      castTimeMs: 200,
      indicator: { shape: 'line', length: 800, width: 60 },
      actions: [
        {
          kind: 'projectile',
          speed: 1400,
          range: 800,
          radius: 30,
          filter: { team: 'enemy' },
          fx: 'fireball',
          onHit: [],
          explode: {
            radius: 120,
            filter: { team: 'enemy' },
            onHit: [
              { type: 'damage', damageType: 'magic', amount: { base: [70, 110, 150, 190], apRatio: 1.05 } },
            ],
          },
        },
      ],
    },
    {
      id: 'pyra_2',
      slot: 2,
      name: 'Tường lửa',
      description: 'Dựng tường lửa dài 400px trong 4 giây, gây sát thương phép liên tục và làm chậm 25% kẻ đứng trong đó.',
      maxRank: 4,
      cooldownMs: [14000, 13000, 12000, 11000],
      targeting: 'point',
      castRange: 600,
      indicator: { shape: 'circle', radius: 200, range: 600 },
      actions: [
        {
          kind: 'zone',
          shape: { type: 'rect', length: 400, width: 60, orientation: 'acrossAim' },
          at: 'point',
          durationMs: 4000,
          tickMs: 500,
          fx: 'firewall',
          groups: [
            {
              filter: { team: 'enemy' },
              onTick: [
                { type: 'damage', damageType: 'magic', amount: { base: [15, 22, 29, 36], apRatio: 0.15 } },
              ],
              whileInside: [{ type: 'status', status: 'slow', power: 0.25, durationMs: 500 }],
            },
          ],
        },
      ],
    },
    {
      id: 'pyra_3',
      slot: 3,
      name: 'Thiên thạch',
      description: 'Chỉ định một vùng; sau 1 giây thiên thạch rơi xuống (bán kính 250px), gây sát thương phép rất lớn.',
      maxRank: 2,
      cooldownMs: [90000, 72000],
      targeting: 'point',
      castRange: 900,
      indicator: { shape: 'circle', radius: 250, range: 900 },
      actions: [
        { kind: 'delay', ms: 1000, telegraph: { radius: 250, at: 'point' } },
        {
          kind: 'circle',
          radius: 250,
          at: 'point',
          filter: { team: 'enemy' },
          fx: 'meteor',
          onHit: [
            { type: 'damage', damageType: 'magic', amount: { base: [300, 450], apRatio: 1.4 } },
          ],
        },
      ],
    },
  ],
};
