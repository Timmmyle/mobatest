import type { HeroDef } from '../types';

/** Rex: mercenary gunner, easy marksman. Numbers per GAME_DESIGN §6. */
export const rex: HeroDef = {
  id: 'rex',
  name: 'Rex',
  title: 'Lính đánh thuê',
  world: 'machine',
  heroClass: 'marksman',
  difficulty: 'easy',
  spriteSize: 32,
  collisionRadius: 20,
  basicAttack: { type: 'ranged', projectileSpeed: 1800, windupMs: 250 },
  passive: {
    id: 'rex_p',
    name: 'Nạp đạn chùm',
    description: 'Sau mỗi 5 phát bắn, phát thứ 6 là loạt đạn chùm hình nón 450px, gây 100% sát thương công lên mọi kẻ địch trúng.',
    hooks: [
      {
        on: 'onBasicAttack',
        everyNth: 6,
        replaceAttack: [
          {
            kind: 'cone',
            radius: 450,
            angleDeg: 40,
            filter: { team: 'enemy' },
            fx: 'scatterShot',
            onHit: [{ type: 'damage', damageType: 'physical', isBasicAttack: true, amount: { adRatio: 1 } }],
          },
        ],
      },
    ],
  },
  skills: [
    {
      id: 'rex_1',
      slot: 1,
      name: 'Bắn chùm',
      description: 'Bắn loạt đạn hình nón 450px (góc 50°), gây sát thương vật lý lên mọi kẻ địch trúng.',
      maxRank: 4,
      cooldownMs: [6000, 5500, 5000, 5000],
      targeting: 'direction',
      castRange: 450,
      castTimeMs: 100,
      indicator: { shape: 'cone', radius: 450, angleDeg: 50 },
      actions: [
        {
          kind: 'cone',
          radius: 450,
          angleDeg: 50,
          filter: { team: 'enemy' },
          fx: 'scatterShot',
          onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [40, 75, 110, 140], adRatio: 1 } }],
        },
      ],
    },
    {
      id: 'rex_2',
      slot: 2,
      name: 'Lựu đạn',
      description: 'Ném lựu đạn 700px, nổ khi chạm địch hoặc hết tầm (bán kính 180px): gây sát thương vật lý và đẩy lùi kẻ địch 150px.',
      maxRank: 4,
      cooldownMs: [13000, 12000, 11000, 10000],
      targeting: 'direction',
      castRange: 700,
      castTimeMs: 100,
      indicator: { shape: 'line', length: 700, width: 50 },
      actions: [
        {
          kind: 'projectile',
          speed: 1200,
          range: 700,
          radius: 25,
          filter: { team: 'enemy' },
          fx: 'grenade',
          onHit: [],
          explode: {
            radius: 180,
            filter: { team: 'enemy' },
            onHit: [
              { type: 'damage', damageType: 'physical', amount: { base: [30, 55, 85, 115], adRatio: 0.6 } },
              { type: 'status', status: 'knockback', distance: 150, origin: 'center', durationMs: 0, fx: 'knockback' },
            ],
          },
        },
      ],
    },
    {
      id: 'rex_3',
      slot: 3,
      name: 'Đạn siêu thanh',
      description: 'Đứng yên ngắm 1 giây (bị khống chế sẽ gián đoạn), rồi bắn một viên đạn bay xuyên tường tới hết bản đồ, gây sát thương vật lý rất lớn lên mọi kẻ địch trên đường.',
      maxRank: 2,
      cooldownMs: [85000, 68000],
      targeting: 'direction',
      castRange: 5500,
      indicator: { shape: 'line', length: 5500, width: 80 },
      actions: [
        {
          kind: 'channel',
          durationMs: 1000,
          rootSelf: true,
          interruptedBy: ['cc'],
          aim: 'live',
          onComplete: [
            {
              kind: 'projectile',
              speed: 3200,
              // longer than the map diagonal; the shot ends at the map edge
              range: 5500,
              radius: 40,
              pierce: true,
              stopAtWalls: false,
              filter: { team: 'enemy' },
              fx: 'sonicBullet',
              onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [190, 325], adRatio: 1.6 } }],
            },
          ],
        },
      ],
    },
  ],
};
