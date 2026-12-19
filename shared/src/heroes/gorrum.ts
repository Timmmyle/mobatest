import type { HeroDef, PassiveHook } from '../types';

const PASSIVE_SHIELD = { type: 'shield', to: 'caster', key: 'gorrum_p', durationMs: 3000, amount: { casterMaxHpPct: 0.1 } } as const;

/** One internal cooldown shared by both triggers (cooldownGroup) so the shield never stacks. */
const PASSIVE_HOOKS: readonly PassiveHook[] = [
  {
    on: 'onDamaged',
    cooldownMs: 8000,
    cooldownGroup: 'gorrum_p',
    condition: { anyOf: [{ targetKinds: ['hero'] }, { casterHpBelowPct: 0.4 }] },
    effects: [PASSIVE_SHIELD],
  },
  {
    on: 'onTick',
    intervalMs: 500,
    cooldownMs: 8000,
    cooldownGroup: 'gorrum_p',
    condition: { casterStationaryMs: 2000 },
    effects: [PASSIVE_SHIELD],
  },
];

/** Gorrum: stone golem, easy tank (reworked: sturdier and more forgiving). Numbers per GAME_DESIGN §6. */
export const gorrum: HeroDef = {
  id: 'gorrum',
  name: 'Gorrum',
  title: 'Golem đá',
  world: 'wild',
  heroClass: 'tank',
  difficulty: 'easy',
  spriteSize: 40,
  collisionRadius: 28,
  // Extra durability on top of the tank base: the "easy tank" survives mistakes.
  statOverrides: { maxHp: 120, armor: 8, mr: 6, hpRegen: 0.5 },
  growthOverrides: { maxHp: 15, armor: 1 },
  basicAttack: { type: 'melee', windupMs: 300 },
  passive: {
    id: 'gorrum_p',
    name: 'Da đá',
    description:
      'Khi bị tướng địch đánh hoặc khi máu dưới 40%, nhận khiên 10% máu tối đa trong 3 giây; đứng yên 2 giây cũng hóa đá nhận khiên này (hồi lại sau 8 giây).',
    hooks: PASSIVE_HOOKS,
  },
  skills: [
    {
      id: 'gorrum_1',
      slot: 1,
      name: 'Ném đá',
      description: 'Ném tảng đá lớn bay nhanh 700px, gây sát thương vật lý và làm choáng mục tiêu đầu tiên trúng trong 0.75 giây.',
      maxRank: 4,
      cooldownMs: [7000, 6500, 6000, 5500],
      targeting: 'direction',
      castRange: 700,
      castTimeMs: 150,
      indicator: { shape: 'line', length: 700, width: 130 },
      actions: [
        {
          kind: 'projectile',
          speed: 1800,
          range: 700,
          radius: 65,
          filter: { team: 'enemy' },
          fx: 'rockThrow',
          onHit: [
            { type: 'damage', damageType: 'physical', amount: { base: [60, 100, 140, 180], adRatio: 0.6 } },
            { type: 'status', status: 'stun', durationMs: 750, fx: 'stun' },
          ],
        },
      ],
    },
    {
      id: 'gorrum_2',
      slot: 2,
      name: 'Hóa đá',
      description:
        'Hóa đá trong 3 giây: nhận khiên lớn, tăng 15% tốc độ chạy trong 2 giây và làm chậm 30% kẻ địch trong 300px trong 1.75 giây.',
      maxRank: 4,
      cooldownMs: [14000, 13000, 12000, 11000],
      targeting: 'self',
      castRange: 0,
      indicator: { shape: 'self', radius: 300 },
      actions: [
        {
          kind: 'self',
          effects: [
            { type: 'shield', key: 'gorrum_2', durationMs: 3000, amount: { base: [120, 180, 240, 300], casterMaxHpPct: 0.1 } },
            { type: 'buff', key: 'gorrum_2', durationMs: 2000, mods: [{ stat: 'moveSpeed', mode: 'pct', value: 0.15 }] },
          ],
        },
        {
          kind: 'circle',
          radius: 300,
          at: 'caster',
          filter: { team: 'enemy' },
          fx: 'stoneSkin',
          onHit: [{ type: 'status', status: 'slow', power: 0.3, durationMs: 1750, fx: 'slow' }],
        },
      ],
    },
    {
      id: 'gorrum_3',
      slot: 3,
      name: 'Động đất',
      description: 'Dậm xuống đất, gây sát thương vật lý và làm choáng mọi kẻ địch trong bán kính 375px trong 1.25 giây.',
      maxRank: 2,
      cooldownMs: [80000, 64000],
      targeting: 'self',
      castRange: 0,
      castTimeMs: 150,
      indicator: { shape: 'self', radius: 375 },
      actions: [
        {
          kind: 'circle',
          radius: 375,
          at: 'caster',
          filter: { team: 'enemy' },
          fx: 'earthquake',
          onHit: [
            { type: 'damage', damageType: 'physical', amount: { base: [140, 220], adRatio: 0.7 } },
            { type: 'status', status: 'stun', durationMs: 1250, fx: 'stun' },
          ],
        },
      ],
    },
  ],
};
