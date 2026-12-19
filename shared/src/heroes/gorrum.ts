import type { HeroDef } from '../types';

/** Gorrum: stone golem, easy tank. Numbers per GAME_DESIGN §6. */
export const gorrum: HeroDef = {
  id: 'gorrum',
  name: 'Gorrum',
  title: 'Golem đá',
  world: 'wild',
  heroClass: 'tank',
  difficulty: 'easy',
  spriteSize: 40,
  collisionRadius: 28,
  basicAttack: { type: 'melee', windupMs: 300 },
  passive: {
    id: 'gorrum_p',
    name: 'Da đá',
    description: 'Đứng yên 2 giây sẽ hóa đá, nhận khiên bằng 8% máu tối đa (hồi lại sau 8 giây).',
    hooks: [
      {
        on: 'onTick',
        intervalMs: 500,
        cooldownMs: 8000,
        condition: { casterStationaryMs: 2000 },
        effects: [
          {
            type: 'shield',
            to: 'caster',
            key: 'gorrum_p',
            durationMs: 6000,
            amount: { casterMaxHpPct: 0.08 },
          },
        ],
      },
    ],
  },
  skills: [
    {
      id: 'gorrum_1',
      slot: 1,
      name: 'Ném đá',
      description: 'Ném tảng đá bay 650px, gây sát thương vật lý và làm choáng mục tiêu đầu tiên trúng trong 0.75 giây.',
      maxRank: 4,
      cooldownMs: [8000, 7500, 7000, 6500],
      targeting: 'direction',
      castRange: 650,
      castTimeMs: 200,
      indicator: { shape: 'line', length: 650, width: 80 },
      actions: [
        {
          kind: 'projectile',
          speed: 1400,
          range: 650,
          radius: 40,
          filter: { team: 'enemy' },
          fx: 'rockThrow',
          onHit: [
            { type: 'damage', damageType: 'physical', amount: { base: [50, 85, 120, 155], adRatio: 0.6 } },
            { type: 'status', status: 'stun', durationMs: 750, fx: 'stun' },
          ],
        },
      ],
    },
    {
      id: 'gorrum_2',
      slot: 2,
      name: 'Hóa đá',
      description: 'Hóa đá trong 3 giây: nhận khiên lớn nhưng bị giảm 30% tốc độ chạy.',
      maxRank: 4,
      cooldownMs: [15000, 14000, 13000, 12000],
      targeting: 'self',
      castRange: 0,
      indicator: { shape: 'self' },
      actions: [
        {
          kind: 'self',
          effects: [
            {
              type: 'shield',
              key: 'gorrum_2',
              durationMs: 3000,
              amount: { base: [100, 160, 220, 280], casterMaxHpPct: 0.08 },
            },
            { type: 'status', status: 'slow', power: 0.3, durationMs: 3000, fx: 'stoneSkin' },
          ],
        },
      ],
    },
    {
      id: 'gorrum_3',
      slot: 3,
      name: 'Động đất',
      description: 'Dậm xuống đất, gây sát thương vật lý và làm choáng mọi kẻ địch trong bán kính 300px trong 1.25 giây.',
      maxRank: 2,
      cooldownMs: [90000, 72000],
      targeting: 'self',
      castRange: 0,
      castTimeMs: 300,
      indicator: { shape: 'self', radius: 300 },
      actions: [
        {
          kind: 'circle',
          radius: 300,
          at: 'caster',
          filter: { team: 'enemy' },
          fx: 'earthquake',
          onHit: [
            { type: 'damage', damageType: 'physical', amount: { base: [120, 200], adRatio: 0.7 } },
            { type: 'status', status: 'stun', durationMs: 1250, fx: 'stun' },
          ],
        },
      ],
    },
  ],
};
