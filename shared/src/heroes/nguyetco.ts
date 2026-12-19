import type { HeroDef, MarkEffect } from '../types';

/** Dấu băng: mỗi lần chiêu trúng = 1 tầng; 3 tầng → đóng băng 1 giây. Đặt trong onHit/onEnter từng chiêu. */
const FROST: MarkEffect = {
  type: 'mark',
  markId: 'frost',
  durationMs: 4000,
  maxStacks: 3,
  atMaxStacks: { consume: true, effects: [{ type: 'status', status: 'stun', durationMs: 1000, fx: 'freeze' }] },
};

/** Nguyệt Cơ: frost mage, easy (stack slows, then freeze). Numbers per GAME_DESIGN §6. */
export const nguyetco: HeroDef = {
  id: 'nguyetco',
  name: 'Nguyệt Cơ',
  title: 'Băng pháp sư',
  world: 'east',
  heroClass: 'mage',
  difficulty: 'easy',
  spriteSize: 32,
  collisionRadius: 20,
  basicAttack: { type: 'ranged', projectileSpeed: 1300, windupMs: 300 },
  passive: {
    id: 'nguyetco_p',
    name: 'Giá lạnh',
    description: 'Mỗi chiêu trúng kẻ địch cộng một tầng dấu băng (4 giây); đủ 3 tầng sẽ đóng băng mục tiêu 1 giây.',
  },
  skills: [
    {
      id: 'nguyetco_1',
      slot: 1,
      name: 'Băng tiễn',
      description: 'Bắn băng tiễn 800px, gây sát thương phép và làm chậm 25% mục tiêu đầu tiên trúng trong 1.5 giây.',
      maxRank: 4,
      cooldownMs: [6500, 6000, 5500, 5000],
      targeting: 'direction',
      castRange: 800,
      castTimeMs: 150,
      indicator: { shape: 'line', length: 800, width: 60 },
      actions: [
        {
          kind: 'projectile',
          speed: 1500,
          range: 800,
          radius: 30,
          filter: { team: 'enemy' },
          fx: 'iceArrow',
          onHit: [
            { type: 'damage', damageType: 'magic', amount: { base: [65, 100, 135, 170], apRatio: 0.7 } },
            { type: 'status', status: 'slow', power: 0.25, durationMs: 1500, fx: 'slow' },
            FROST,
          ],
        },
      ],
    },
    {
      id: 'nguyetco_2',
      slot: 2,
      name: 'Vòng băng',
      description: 'Chỉ định một vùng bán kính 200px; sau 1 giây băng nổ ra, gây sát thương phép và đóng băng kẻ địch trong 1 giây.',
      maxRank: 4,
      cooldownMs: [14000, 13000, 12000, 11000],
      targeting: 'point',
      castRange: 750,
      indicator: { shape: 'circle', radius: 200, range: 750 },
      actions: [
        { kind: 'delay', ms: 1000, telegraph: { radius: 200, at: 'point' } },
        {
          kind: 'circle',
          radius: 200,
          at: 'point',
          filter: { team: 'enemy' },
          fx: 'iceRing',
          onHit: [
            { type: 'damage', damageType: 'magic', amount: { base: [50, 85, 120, 155], apRatio: 0.5 } },
            { type: 'status', status: 'stun', durationMs: 1000, fx: 'freeze' },
            FROST,
          ],
        },
      ],
    },
    {
      id: 'nguyetco_3',
      slot: 3,
      name: 'Bão tuyết',
      description: 'Gọi bão tuyết bán kính 450px trong 4 giây: kẻ địch trong bão bị chậm 40%, chịu sát thương phép liên tục và nhận dấu băng khi bước vào.',
      maxRank: 2,
      cooldownMs: [85000, 68000],
      targeting: 'point',
      castRange: 800,
      indicator: { shape: 'circle', radius: 450, range: 800 },
      actions: [
        {
          kind: 'zone',
          shape: { type: 'circle', radius: 450 },
          at: 'point',
          durationMs: 4000,
          tickMs: 500,
          fx: 'blizzard',
          groups: [
            {
              filter: { team: 'enemy' },
              onEnter: [FROST],
              onTick: [{ type: 'damage', damageType: 'magic', amount: { base: [22, 35], apRatio: 0.18 } }],
              whileInside: [{ type: 'status', status: 'slow', power: 0.4, durationMs: 0, fx: 'slow' }],
            },
          ],
        },
      ],
    },
  ],
};
