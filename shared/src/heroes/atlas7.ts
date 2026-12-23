import type { HeroDef } from '../types';

/** Atlas-7: guardian robot, hard tank (hook, front shield, charge). Numbers per GAME_DESIGN §6. */
export const atlas7: HeroDef = {
  id: 'atlas7',
  name: 'Atlas-7',
  title: 'Robot hộ vệ',
  world: 'machine',
  heroClass: 'tank',
  difficulty: 'hard',
  spriteSize: 40,
  collisionRadius: 28,
  // Sturdy like Gorrum (a tank must survive mistakes), slightly less than the "easy" tank.
  statOverrides: { maxHp: 80, armor: 6, mr: 4, hpRegen: 0.4 },
  growthOverrides: { maxHp: 10 },
  basicAttack: { type: 'melee', windupMs: 300 },
  passive: {
    id: 'atlas7_p',
    name: 'Giật điện',
    description: 'Đòn đánh thường thứ 4 làm choáng mục tiêu 0.5 giây.',
    hooks: [
      {
        on: 'onBasicHit',
        everyNth: 4,
        effects: [{ type: 'status', status: 'stun', durationMs: 500, fx: 'shock' }],
      },
    ],
  },
  skills: [
    {
      id: 'atlas7_1',
      slot: 1,
      name: 'Móc kéo',
      description: 'Phóng móc 650px, gây sát thương vật lý và kéo kẻ địch đầu tiên trúng về phía mình.',
      maxRank: 4,
      cooldownMs: [8000, 7500, 7000, 6500],
      targeting: 'direction',
      castRange: 650,
      castTimeMs: 150,
      indicator: { shape: 'line', length: 650, width: 60 },
      actions: [
        {
          kind: 'projectile',
          speed: 1600,
          range: 650,
          radius: 30,
          filter: { team: 'enemy' },
          fx: 'grappleHook',
          onHit: [
            { type: 'damage', damageType: 'physical', amount: { base: [35, 70, 105, 135], adRatio: 0.75 } },
            { type: 'status', status: 'pull', origin: 'caster', durationMs: 0, fx: 'pull' },
          ],
        },
      ],
    },
    {
      id: 'atlas7_2',
      slot: 2,
      name: 'Lá chắn năng lượng',
      description: 'Dựng tấm chắn năng lượng ngay trước mặt trong 3 giây, đi theo Atlas-7 và chặn mọi đạn của kẻ địch.',
      maxRank: 4,
      cooldownMs: [15000, 14000, 13000, 12000],
      targeting: 'direction',
      castRange: 150,
      indicator: { shape: 'line', length: 150, width: 260 },
      actions: [
        {
          kind: 'zone',
          shape: { type: 'rect', length: 260, width: 36, orientation: 'acrossAim' },
          at: 'caster',
          offset: 110,
          followCaster: true,
          durationMs: 3000,
          blocksProjectiles: 'enemy',
          fx: 'energyShield',
          groups: [],
        },
      ],
    },
    {
      id: 'atlas7_3',
      slot: 3,
      name: 'Ép xung',
      description: 'Lao thẳng 700px, gây sát thương vật lý và hất tung mọi kẻ địch trên đường trong 1 giây.',
      maxRank: 2,
      cooldownMs: [75000, 60000],
      targeting: 'direction',
      castRange: 700,
      indicator: { shape: 'line', length: 700, width: 90 },
      actions: [
        {
          kind: 'dash',
          to: 'aim',
          distance: 700,
          speed: 1800,
          hitRadius: 45,
          filter: { team: 'enemy' },
          onHitAlongPath: [
            { type: 'damage', damageType: 'physical', amount: { base: [100, 175], adRatio: 1.15 } },
            { type: 'status', status: 'airborne', durationMs: 1000, fx: 'knockup' },
          ],
        },
      ],
    },
  ],
};
