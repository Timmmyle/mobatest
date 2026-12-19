import type { HeroDef } from '../types';

/** Vesk: shadow assassin, specialist (bush ambush + blink resets). Numbers per GAME_DESIGN §6. */
export const vesk: HeroDef = {
  id: 'vesk',
  name: 'Vesk',
  title: 'Bóng ma',
  world: 'abyss',
  heroClass: 'assassin',
  difficulty: 'specialist',
  spriteSize: 32,
  collisionRadius: 20,
  basicAttack: { type: 'melee', windupMs: 200 },
  passive: {
    id: 'vesk_p',
    name: 'Ẩn mình',
    description: 'Đứng trong bụi cỏ hồi 1% máu tối đa mỗi giây.',
    hooks: [
      {
        on: 'onTick',
        intervalMs: 1000,
        condition: { casterInBush: true },
        effects: [{ type: 'heal', to: 'caster', amount: { casterMaxHpPct: 0.01 } }],
      },
    ],
  },
  skills: [
    {
      id: 'vesk_1',
      slot: 1,
      name: 'Vuốt bóng tối',
      description: 'Vung vuốt hình nón ngắn 260px (góc 80°), gây sát thương vật lý lên mọi kẻ địch trúng.',
      maxRank: 4,
      cooldownMs: [6000, 5500, 5000, 5000],
      targeting: 'direction',
      castRange: 260,
      castTimeMs: 100,
      indicator: { shape: 'cone', radius: 260, angleDeg: 80 },
      actions: [
        {
          kind: 'cone',
          radius: 260,
          angleDeg: 80,
          filter: { team: 'enemy' },
          fx: 'shadowClaw',
          onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [65, 100, 135, 170], adRatio: 0.75 } }],
        },
      ],
    },
    {
      id: 'vesk_2',
      slot: 2,
      name: 'Dịch chuyển bóng',
      description: 'Dịch chuyển tức thì tới 400px theo hướng con trỏ. Hạ gục một tướng địch sẽ làm mới ngay chiêu này.',
      maxRank: 4,
      cooldownMs: [14000, 13000, 12000, 11000],
      targeting: 'direction',
      castRange: 400,
      indicator: { shape: 'line', length: 400, width: 40 },
      hooks: [
        {
          on: 'onKill',
          condition: { targetKinds: ['hero'] },
          effects: [{ type: 'cooldown', slots: [2], reset: true }],
        },
      ],
      actions: [{ kind: 'blink', to: 'aim', distance: 400 }],
    },
    {
      id: 'vesk_3',
      slot: 3,
      name: 'Màn đêm',
      description: 'Trải màn đêm bán kính 500px trong 6 giây: tướng địch trong vùng chỉ nhìn thấy 150px quanh mình, Vesk chạy nhanh hơn 30%.',
      maxRank: 2,
      cooldownMs: [90000, 72000],
      targeting: 'self',
      castRange: 0,
      castTimeMs: 150,
      indicator: { shape: 'self', radius: 500 },
      actions: [
        {
          kind: 'zone',
          shape: { type: 'circle', radius: 500 },
          at: 'caster',
          durationMs: 6000,
          fx: 'nightfall',
          groups: [
            { filter: { team: 'enemy', kinds: ['hero'] }, whileInside: [{ type: 'status', status: 'nearsight', power: 150, durationMs: 0 }] },
            {
              filter: { team: 'self' },
              whileInside: [{ type: 'buff', key: 'vesk_3', durationMs: 0, mods: [{ stat: 'moveSpeed', mode: 'pct', value: 0.3 }] }],
            },
          ],
        },
      ],
    },
  ],
};
