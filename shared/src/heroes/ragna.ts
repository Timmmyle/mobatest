import type { HeroDef, MarkEffect } from '../types';

/** Dấu săn: +8% sát thương mỗi tầng lên đúng mục tiêu đó (tối đa 5 tầng, chỉ 1 mục tiêu một lúc). */
const HUNT: MarkEffect = { type: 'mark', markId: 'ragna_hunt', durationMs: 4000, maxStacks: 5, exclusive: true };

/** Ragna: tribal hunter, specialist fighter (focus one target). Numbers per GAME_DESIGN §6. */
export const ragna: HeroDef = {
  id: 'ragna',
  name: 'Ragna',
  title: 'Thợ săn bộ lạc',
  world: 'wild',
  heroClass: 'fighter',
  difficulty: 'specialist',
  spriteSize: 32,
  collisionRadius: 22,
  basicAttack: { type: 'melee', windupMs: 250 },
  passive: {
    id: 'ragna_p',
    name: 'Dấu săn',
    description: 'Đánh trúng cùng một mục tiêu liên tiếp (đòn thường hoặc chiêu) tăng 8% sát thương lên nó mỗi lần, tối đa 5 lần.',
    hooks: [
      { on: 'onBeforeDamage', source: 'any', damagePerMarkStack: { markId: 'ragna_hunt', pct: 0.08 } },
      { on: 'onBasicHit', effects: [HUNT] },
      { on: 'onSkillHit', effects: [HUNT] },
    ],
  },
  skills: [
    {
      id: 'ragna_1',
      slot: 1,
      name: 'Đâm giáo',
      description: 'Đâm giáo thẳng 450px, gây sát thương vật lý lên mọi kẻ địch trên đường.',
      maxRank: 4,
      cooldownMs: [6000, 5500, 5000, 5000],
      targeting: 'direction',
      castRange: 450,
      castTimeMs: 150,
      indicator: { shape: 'line', length: 450, width: 70 },
      actions: [
        {
          kind: 'line',
          length: 450,
          width: 70,
          filter: { team: 'enemy' },
          fx: 'spearThrust',
          onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [50, 85, 125, 160], adRatio: 1.15 } }],
        },
      ],
    },
    {
      id: 'ragna_2',
      slot: 2,
      name: 'Xoay giáo',
      description: 'Xoay giáo quanh mình (bán kính 250px), gây sát thương vật lý và làm chậm 30% kẻ địch trong 1.5 giây.',
      maxRank: 4,
      cooldownMs: [13000, 12000, 11000, 10000],
      targeting: 'self',
      castRange: 0,
      castTimeMs: 100,
      indicator: { shape: 'self', radius: 250 },
      actions: [
        {
          kind: 'circle',
          radius: 250,
          at: 'caster',
          filter: { team: 'enemy' },
          fx: 'spearSpin',
          onHit: [
            { type: 'damage', damageType: 'physical', amount: { base: [35, 70, 100, 135], adRatio: 0.75 } },
            { type: 'status', status: 'slow', power: 0.3, durationMs: 1500, fx: 'slow' },
          ],
        },
      ],
    },
    {
      id: 'ragna_3',
      slot: 3,
      name: 'Phóng lao',
      description: 'Phóng lao 900px, gây sát thương vật lý lớn lên mục tiêu đầu tiên trúng rồi lao tới chỗ giáo cắm (trượt thì lao tới điểm giáo dừng).',
      maxRank: 2,
      cooldownMs: [80000, 64000],
      targeting: 'direction',
      castRange: 900,
      castTimeMs: 150,
      indicator: { shape: 'line', length: 900, width: 60 },
      actions: [
        {
          kind: 'projectile',
          speed: 1800,
          range: 900,
          radius: 30,
          filter: { team: 'enemy' },
          fx: 'javelin',
          onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [130, 225], adRatio: 1.3 } }],
          onEnd: [{ kind: 'dash', to: 'point', speed: 2000 }],
        },
      ],
    },
  ],
};
