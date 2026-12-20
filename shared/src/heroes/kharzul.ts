import type { HeroDef } from '../types';

/** Kharzul: demon blade, hard fighter (low HP = fast attacks, life steal, undying). Numbers per GAME_DESIGN §6. */
export const kharzul: HeroDef = {
  id: 'kharzul',
  name: 'Kharzul',
  title: 'Kiếm quỷ',
  world: 'abyss',
  heroClass: 'fighter',
  difficulty: 'hard',
  spriteSize: 32,
  collisionRadius: 22,
  basicAttack: { type: 'melee', windupMs: 250 },
  passive: {
    id: 'kharzul_p',
    name: 'Khát máu',
    description: 'Càng ít máu đánh càng nhanh: tốc độ đánh tăng tới +60% khi gần hết máu.',
    statMods: [{ stat: 'attackSpeed', mode: 'pct', value: 0.6, scaleBy: 'missingHpPct' }],
  },
  skills: [
    {
      id: 'kharzul_1',
      slot: 1,
      name: 'Chém hút máu',
      description: 'Chém hình nón 90° trong 230px, gây sát thương vật lý lên mọi kẻ địch trúng và hồi máu bằng 40% sát thương gây ra.',
      maxRank: 4,
      cooldownMs: [7000, 6500, 6000, 5500],
      targeting: 'direction',
      castRange: 230,
      castTimeMs: 150,
      indicator: { shape: 'cone', radius: 230, angleDeg: 90 },
      actions: [
        {
          kind: 'cone',
          radius: 230,
          angleDeg: 90,
          filter: { team: 'enemy' },
          fx: 'bloodSlash',
          onHit: [
            { type: 'damage', damageType: 'physical', amount: { base: [65, 100, 135, 170], adRatio: 0.75 } },
            { type: 'heal', to: 'caster', amount: { lastDamagePct: 0.4 } },
          ],
        },
      ],
    },
    {
      id: 'kharzul_2',
      slot: 2,
      name: 'Tiếng gầm',
      description: 'Gầm vang trong bán kính 350px, gây sát thương vật lý nhẹ và hồi máu theo số kẻ địch trong tầm.',
      maxRank: 4,
      cooldownMs: [14000, 13000, 12000, 11000],
      targeting: 'self',
      castRange: 0,
      indicator: { shape: 'self', radius: 350 },
      actions: [
        {
          kind: 'circle',
          radius: 350,
          at: 'caster',
          filter: { team: 'enemy' },
          fx: 'demonRoar',
          onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [30, 50, 70, 90], adRatio: 0.4 } }],
          onCaster: [{ type: 'heal', to: 'caster', amount: { perHit: [50, 70, 90, 110] } }],
        },
      ],
    },
    {
      id: 'kharzul_3',
      slot: 3,
      name: 'Bất tử',
      description: 'Trong 3 giây máu không thể xuống dưới 1, đồng thời tăng 30% tốc độ đánh và hút máu 15%.',
      maxRank: 2,
      cooldownMs: [90000, 72000],
      targeting: 'self',
      castRange: 0,
      indicator: { shape: 'self' },
      actions: [
        {
          kind: 'self',
          effects: [
            { type: 'status', status: 'undying', durationMs: 3000, fx: 'undying' },
            {
              type: 'buff',
              key: 'kharzul_3',
              durationMs: 3000,
              mods: [
                { stat: 'attackSpeed', mode: 'pct', value: 0.3 },
                { stat: 'lifesteal', mode: 'flat', value: 0.15 },
              ],
            },
          ],
        },
      ],
    },
  ],
};
