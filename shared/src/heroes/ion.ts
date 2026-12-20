import type { HeroDef } from '../types';

/** Ion: assassin android, easy assassin (pierce blade, hidden traps, overload burst). Numbers per GAME_DESIGN §6. */
export const ion: HeroDef = {
  id: 'ion',
  name: 'Ion',
  title: 'Android sát thủ',
  world: 'machine',
  heroClass: 'assassin',
  difficulty: 'easy',
  spriteSize: 32,
  collisionRadius: 20,
  basicAttack: { type: 'melee', windupMs: 200 },
  passive: {
    id: 'ion_p',
    name: 'Tích điện',
    description: 'Đòn đánh thường gắn dấu điện (4 giây); đủ 3 dấu sẽ phóng điện gây thêm sát thương phép.',
    hooks: [
      {
        on: 'onBasicHit',
        effects: [
          {
            type: 'mark',
            markId: 'ion_charge',
            durationMs: 4000,
            maxStacks: 3,
            atMaxStacks: {
              consume: true,
              effects: [{ type: 'damage', damageType: 'magic', amount: { base: 50, adRatio: 0.5 } }],
            },
          },
        ],
      },
    ],
  },
  skills: [
    {
      id: 'ion_1',
      slot: 1,
      name: 'Lưỡi laser',
      description: 'Phóng lưỡi laser dài 600px xuyên qua mọi kẻ địch trên đường, gây sát thương vật lý.',
      maxRank: 4,
      cooldownMs: [6000, 5500, 5000, 5000],
      targeting: 'direction',
      castRange: 600,
      castTimeMs: 100,
      indicator: { shape: 'line', length: 600, width: 50 },
      actions: [
        {
          kind: 'line',
          length: 600,
          width: 50,
          filter: { team: 'enemy' },
          fx: 'laserBlade',
          onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [65, 100, 135, 170], adRatio: 0.75 } }],
        },
      ],
    },
    {
      id: 'ion_2',
      slot: 2,
      name: 'Bẫy vô hình',
      description: 'Đặt bẫy vô hình (tối đa 2); kẻ địch giẫm phải bị trói 1 giây và nhận sát thương phép.',
      maxRank: 4,
      cooldownMs: [13000, 12000, 11000, 10000],
      targeting: 'point',
      castRange: 600,
      indicator: { shape: 'circle', radius: 60, range: 600 },
      actions: [
        {
          kind: 'zone',
          shape: { type: 'circle', radius: 60 },
          at: 'point',
          durationMs: 40000,
          maxActive: 2,
          hiddenFromEnemies: true,
          trigger: { filter: { team: 'enemy', kinds: ['hero', 'minion', 'monster'] }, consume: true, armMs: 500 },
          fx: 'trapSnare',
          groups: [
            {
              filter: { team: 'enemy' },
              onEnter: [
                { type: 'damage', damageType: 'magic', amount: { base: [40, 70, 100, 130], adRatio: 0.3 } },
                { type: 'status', status: 'root', durationMs: 1000, fx: 'snare' },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'ion_3',
      slot: 3,
      name: 'Quá tải',
      description: 'Đánh dấu một tướng địch (500px) trong 3 giây và tăng 20% tốc chạy; hết giờ nổ thêm 30% tổng sát thương Ion đã gây lên nó.',
      maxRank: 2,
      cooldownMs: [60000, 48000],
      targeting: 'unit',
      castRange: 500,
      indicator: { shape: 'unit', range: 500 },
      actions: [
        {
          kind: 'target',
          filter: { team: 'enemy', kinds: ['hero'] },
          fx: 'overload',
          effects: [
            {
              type: 'mark',
              markId: 'ion_overload',
              durationMs: 3000,
              trackDamage: true,
              onExpire: [{ type: 'damage', damageType: 'magic', amount: { trackedDamagePct: 0.3 } }],
            },
          ],
        },
        {
          kind: 'self',
          effects: [{ type: 'buff', key: 'ion_3', durationMs: 3000, mods: [{ stat: 'moveSpeed', mode: 'pct', value: 0.2 }] }],
        },
      ],
    },
  ],
};
