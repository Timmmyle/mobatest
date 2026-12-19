/*
 * Fixture hero defs for the next hero batch (GAME_DESIGN §6): Thiết Ngưu, Ragna, Vesk, Nguyệt Cơ, Rex and the
 * reworked Gorrum passive. NOT game content (numbers are examples): they prove each mechanic can be declared
 * with data only (heroMechanics.test.ts, bots/heroBotMechanics.test.ts) and are templates for the content agent.
 */
import type { HeroDef, MarkEffect, PassiveHook } from '@rift/shared';
import { heroDef, skill } from './skillKit';

export const THIETNGUU: HeroDef = heroDef('thietnguu', {
  heroClass: 'tank',
  passive: { auras: [{ radius: 500, filter: { team: 'ally' }, mods: [{ stat: 'armor', mode: 'flat', value: 10 }] }] },
  skills: {
    1: skill(
      1,
      [
        { kind: 'self', effects: [{ type: 'shield', amount: { base: 100 }, durationMs: 3000 }] },
        { kind: 'circle', radius: 250, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'status', status: 'taunt', durationMs: 1000 }] },
      ],
      { targeting: 'self', castRange: 0, cooldownMs: 0 },
    ),
    2: skill(
      2,
      [
        {
          kind: 'dash',
          to: 'aim',
          distance: 350,
          speed: 1400,
          filter: { team: 'enemy' },
          onHitAlongPath: [{ type: 'status', status: 'knockback', distance: 200, origin: 'aim', durationMs: 0 }],
        },
      ],
      { castRange: 350, cooldownMs: 0 },
    ),
    3: skill(3, [{ kind: 'circle', radius: 400, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'status', status: 'silence', durationMs: 1500 }] }], {
      targeting: 'self',
      castRange: 0,
    }),
  },
});

export const HUNT: MarkEffect = { type: 'mark', markId: 'ragna_hunt', durationMs: 4000, maxStacks: 5, exclusive: true };
export const RAGNA: HeroDef = heroDef('ragna', {
  passive: {
    hooks: [
      { on: 'onBeforeDamage', source: 'any', damagePerMarkStack: { markId: 'ragna_hunt', pct: 0.08 } },
      { on: 'onBasicHit', effects: [HUNT] },
      { on: 'onSkillHit', effects: [HUNT] },
    ],
  },
  skills: {
    3: skill(
      3,
      [
        {
          kind: 'projectile',
          speed: 1600,
          range: 900,
          radius: 25,
          filter: { team: 'enemy' },
          onHit: [{ type: 'damage', damageType: 'physical', amount: { base: 100 } }],
          onEnd: [{ kind: 'dash', to: 'point', speed: 1800 }],
        },
      ],
      { castRange: 900, cooldownMs: 0 },
    ),
  },
});

export const VESK: HeroDef = heroDef('vesk', {
  passive: {
    hooks: [{ on: 'onTick', intervalMs: 1000, condition: { casterInBush: true }, effects: [{ type: 'heal', amount: { casterMaxHpPct: 0.01 } }] }],
  },
  skills: {
    1: skill(1, [{ kind: 'cone', radius: 250, angleDeg: 90, filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'true', amount: { base: 5000 } }] }], {
      cooldownMs: 0,
    }),
    2: skill(2, [{ kind: 'blink', to: 'aim', distance: 400 }], {
      castRange: 400,
      cooldownMs: 12000,
      hooks: [{ on: 'onKill', condition: { targetKinds: ['hero'] }, effects: [{ type: 'cooldown', slots: [2], reset: true }] }],
    }),
    3: skill(
      3,
      [
        {
          kind: 'zone',
          shape: { type: 'circle', radius: 500 },
          at: 'caster',
          durationMs: 6000,
          groups: [
            { filter: { team: 'enemy', kinds: ['hero'] }, whileInside: [{ type: 'status', status: 'nearsight', power: 150, durationMs: 0 }] },
            { filter: { team: 'self' }, whileInside: [{ type: 'buff', key: 'vesk_3', durationMs: 0, mods: [{ stat: 'moveSpeed', mode: 'pct', value: 0.3 }] }] },
          ],
        },
      ],
      { targeting: 'self', castRange: 0 },
    ),
  },
});

/** Put the frost mark in every skill's onHit: each skill hit = one stack, 3 stacks → freeze 1 s. */
export const FROST: MarkEffect = {
  type: 'mark',
  markId: 'frost',
  durationMs: 4000,
  maxStacks: 3,
  atMaxStacks: { consume: true, effects: [{ type: 'status', status: 'stun', durationMs: 1000, fx: 'freeze' }] },
};
export const NGUYETCO: HeroDef = heroDef('nguyetco', {
  heroClass: 'mage',
  skills: {
    1: skill(
      1,
      [
        {
          kind: 'projectile',
          speed: 1500,
          range: 800,
          radius: 20,
          filter: { team: 'enemy' },
          onHit: [{ type: 'damage', damageType: 'magic', amount: { base: 10 } }, { type: 'status', status: 'slow', power: 0.25, durationMs: 1500 }, FROST],
        },
      ],
      { cooldownMs: 0 },
    ),
    2: skill(
      2,
      [
        { kind: 'delay', ms: 1000, telegraph: { radius: 200, at: 'point' } },
        { kind: 'circle', radius: 200, at: 'point', filter: { team: 'enemy' }, onHit: [{ type: 'status', status: 'stun', durationMs: 1000, fx: 'freeze' }] },
      ],
      { targeting: 'point', castRange: 800, cooldownMs: 0 },
    ),
    3: skill(
      3,
      [
        {
          kind: 'zone',
          shape: { type: 'circle', radius: 450 },
          at: 'point',
          durationMs: 4000,
          tickMs: 500,
          groups: [
            {
              filter: { team: 'enemy' },
              onEnter: [FROST],
              onTick: [{ type: 'damage', damageType: 'magic', amount: { base: 20 } }],
              whileInside: [{ type: 'status', status: 'slow', power: 0.4, durationMs: 0 }],
            },
          ],
        },
      ],
      { targeting: 'point', castRange: 800, cooldownMs: 0 },
    ),
  },
});

export const REX: HeroDef = heroDef('rex', {
  heroClass: 'marksman',
  ranged: true,
  passive: {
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
            onHit: [{ type: 'damage', damageType: 'physical', isBasicAttack: true, amount: { adRatio: 1 } }],
          },
        ],
      },
    ],
  },
  skills: {
    1: skill(1, [{ kind: 'cone', radius: 450, angleDeg: 50, filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'physical', amount: { base: 50 } }] }], {
      cooldownMs: 0,
    }),
    2: skill(
      2,
      [
        {
          kind: 'projectile',
          speed: 1200,
          range: 700,
          radius: 20,
          filter: { team: 'enemy' },
          onHit: [],
          explode: { radius: 180, filter: { team: 'enemy' }, onHit: [{ type: 'status', status: 'knockback', distance: 150, origin: 'center', durationMs: 0 }] },
        },
      ],
      { cooldownMs: 0 },
    ),
    3: skill(
      3,
      [
        {
          kind: 'channel',
          durationMs: 3000,
          rootSelf: true,
          interruptedBy: ['cc'],
          aim: 'live',
          attackSpeedTicks: 4,
          onTick: [
            {
              kind: 'projectile',
              speed: 2000,
              range: 550,
              radius: 10,
              filter: { team: 'enemy' },
              onHit: [{ type: 'damage', damageType: 'physical', amount: { adRatio: 0.6 } }],
            },
          ],
        },
      ],
      { castRange: 550, cooldownMs: 0 },
    ),
  },
});

export const GORRUM_P: PassiveHook = {
  on: 'onDamaged',
  cooldownMs: 8000,
  condition: { anyOf: [{ targetKinds: ['hero'] }, { casterHpBelowPct: 0.4 }] },
  effects: [{ type: 'shield', to: 'caster', key: 'gorrum_p', durationMs: 3000, amount: { casterMaxHpPct: 0.1 } }],
};
