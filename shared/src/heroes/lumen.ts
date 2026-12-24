import type { HeroDef } from '../types';

/** Lumen: holy gunner, hard marksman (support-ish buffs, huge channelled beam). Numbers per GAME_DESIGN §6. */
export const lumen: HeroDef = {
  id: 'lumen',
  name: 'Lumen',
  title: 'Xạ thủ thánh quang',
  world: 'light',
  heroClass: 'marksman',
  difficulty: 'hard',
  spriteSize: 32,
  collisionRadius: 20,
  // shorter reach than the other marksmen (550 -> 480): long beams and team buffs make up for it
  statOverrides: { attackRange: -70 },
  basicAttack: { type: 'ranged', projectileSpeed: 1600, windupMs: 250 },
  passive: {
    id: 'lumen_p',
    name: 'Ánh sáng chữa lành',
    description: 'Mỗi đòn đánh thường trúng hồi 2% máu tối đa cho đồng minh gần nhất trong 500px.',
    hooks: [
      {
        on: 'onBasicHit',
        effects: [{ type: 'heal', to: { nearestAlly: { radius: 500, excludeSelf: true } }, amount: { targetMaxHpPct: 0.02 } }],
      },
    ],
  },
  skills: [
    {
      id: 'lumen_1',
      slot: 1,
      name: 'Tia sáng',
      description: 'Bắn tia sáng dài 900px xuyên qua mọi kẻ địch trên đường, gây sát thương vật lý.',
      maxRank: 4,
      cooldownMs: [6000, 5500, 5000, 5000],
      targeting: 'direction',
      castRange: 900,
      castTimeMs: 100,
      indicator: { shape: 'line', length: 900, width: 50 },
      actions: [
        {
          kind: 'line',
          length: 900,
          width: 50,
          filter: { team: 'enemy' },
          fx: 'lightBeam',
          onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [40, 70, 105, 140], adRatio: 1.1 } }],
        },
      ],
    },
    {
      id: 'lumen_2',
      slot: 2,
      name: 'Ấn thánh',
      description: 'Ban ấn thánh cho bản thân và đồng minh trong 500px: +30% tốc độ đánh trong 4 giây.',
      maxRank: 4,
      cooldownMs: [16000, 15000, 14000, 13000],
      targeting: 'self',
      castRange: 0,
      indicator: { shape: 'self', radius: 500 },
      actions: [
        {
          kind: 'circle',
          radius: 500,
          at: 'caster',
          filter: { team: 'ally', includeSelf: true, kinds: ['hero'] },
          fx: 'holySeal',
          onHit: [{ type: 'buff', key: 'lumen_2', durationMs: 4000, mods: [{ stat: 'attackSpeed', mode: 'pct', value: 0.3 }] }],
        },
      ],
    },
    {
      id: 'lumen_3',
      slot: 3,
      name: 'Phán quyết',
      description: 'Đứng yên tụ sức 1.5 giây (bị khống chế sẽ gián đoạn), rồi bắn tia sáng dài 4000px gây sát thương vật lý rất lớn lên mọi kẻ địch trên đường.',
      maxRank: 2,
      cooldownMs: [90000, 72000],
      targeting: 'direction',
      castRange: 4000,
      indicator: { shape: 'line', length: 4000, width: 90 },
      actions: [
        {
          kind: 'channel',
          durationMs: 1500,
          rootSelf: true,
          interruptedBy: ['cc'],
          aim: 'live',
          onComplete: [
            {
              kind: 'line',
              length: 4000,
              width: 90,
              filter: { team: 'enemy' },
              fx: 'judgmentBeam',
              onHit: [{ type: 'damage', damageType: 'physical', amount: { base: [220, 375], adRatio: 1.75 } }],
            },
          ],
        },
      ],
    },
  ],
};
