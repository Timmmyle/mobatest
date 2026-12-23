import type { HeroDef } from '../types';

/** Thiết Ngưu: Shaolin-style monk tank, specialist (taunt + displacement + silence). Numbers per GAME_DESIGN §6. */
export const thietnguu: HeroDef = {
  id: 'thietnguu',
  name: 'Thiết Ngưu',
  title: 'Võ tăng',
  world: 'east',
  heroClass: 'tank',
  difficulty: 'specialist',
  spriteSize: 40,
  collisionRadius: 28,
  basicAttack: { type: 'melee', windupMs: 300 },
  passive: {
    id: 'thietnguu_p',
    name: 'Thiết bố sam',
    description: 'Đồng minh trong 500px nhận thêm 10 giáp.',
    auras: [{ radius: 500, filter: { team: 'ally' }, mods: [{ stat: 'armor', mode: 'flat', value: 10 }] }],
  },
  skills: [
    {
      id: 'thietnguu_1',
      slot: 1,
      name: 'Kim chung tráo',
      description: 'Nhận khiên trong 3 giây và khiêu khích mọi kẻ địch trong 250px, buộc chúng đánh Thiết Ngưu trong 1 giây.',
      maxRank: 4,
      cooldownMs: [8000, 7500, 7000, 6500],
      targeting: 'self',
      castRange: 0,
      castTimeMs: 100,
      indicator: { shape: 'self', radius: 250 },
      actions: [
        {
          kind: 'self',
          effects: [
            { type: 'shield', key: 'thietnguu_1', durationMs: 3000, amount: { base: [80, 120, 160, 200], casterMaxHpPct: 0.05 } },
          ],
        },
        {
          kind: 'circle',
          radius: 250,
          at: 'caster',
          filter: { team: 'enemy' },
          fx: 'goldenBell',
          onHit: [{ type: 'status', status: 'taunt', durationMs: 1000, fx: 'taunt' }],
        },
      ],
    },
    {
      id: 'thietnguu_2',
      slot: 2,
      name: 'Húc sơn',
      description: 'Húc tới 350px theo hướng con trỏ, gây sát thương vật lý và đẩy lùi kẻ địch trên đường đi 200px.',
      maxRank: 4,
      cooldownMs: [14000, 13000, 12000, 11000],
      targeting: 'direction',
      castRange: 350,
      indicator: { shape: 'line', length: 350, width: 90 },
      actions: [
        {
          kind: 'dash',
          to: 'aim',
          distance: 350,
          speed: 1400,
          hitRadius: 45,
          filter: { team: 'enemy' },
          onHitAlongPath: [
            { type: 'damage', damageType: 'physical', amount: { base: [45, 85, 125, 160], adRatio: 0.85 } },
            { type: 'status', status: 'knockback', distance: 200, origin: 'aim', durationMs: 0, fx: 'knockback' },
          ],
        },
      ],
    },
    {
      id: 'thietnguu_3',
      slot: 3,
      name: 'Sư tử hống',
      description: 'Gầm vang, gây sát thương vật lý và câm lặng mọi kẻ địch trong 400px trong 1.5 giây.',
      maxRank: 2,
      cooldownMs: [85000, 68000],
      targeting: 'self',
      castRange: 0,
      castTimeMs: 200,
      indicator: { shape: 'self', radius: 400 },
      actions: [
        {
          kind: 'circle',
          radius: 400,
          at: 'caster',
          filter: { team: 'enemy' },
          fx: 'lionRoar',
          onHit: [
            { type: 'damage', damageType: 'physical', amount: { base: [85, 140], adRatio: 0.75 } },
            { type: 'status', status: 'silence', durationMs: 1500, fx: 'silence' },
          ],
        },
      ],
    },
  ],
};
