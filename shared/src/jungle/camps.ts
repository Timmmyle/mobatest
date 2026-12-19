import type { JungleCampDef, MonsterDef } from '../types/jungle';
import type { Stats } from '../types/stats';
import {
  BLUE_BUFF_CDR,
  BOSS_FIRST_SPAWN_MS,
  BOSS_RESPAWN_MS,
  BUFF_CAMP_RESPAWN_MS,
  BUFF_DURATION_MS,
  CAMP_RESPAWN_MS,
  HERALD_DURATION_MS,
  RED_BUFF_SLOW,
} from '../constants';

/** Monster stats: all monsters are melee, no AP/cdr/lifesteal. attackSpeed in attacks/s, px, px/s. */
const mstats = (s: Pick<Stats, 'maxHp' | 'ad' | 'armor' | 'mr' | 'attackSpeed' | 'attackRange' | 'moveSpeed'>): Stats => ({
  ...s,
  ap: 0,
  cdr: 0,
  lifesteal: 0,
});

const melee = { type: 'melee', windupMs: 300 } as const;

// ── Normal camp: 1 big + 2 small (XP 50+30+30 = 110, inside JUNGLE_XP_RANGE) ─────
// Tuned so a level-1 fighter (~560 HP, ~38 dps) loses roughly 45-50% HP clearing it.
const THU_DA_LON: MonsterDef = {
  id: 'mon_thu_da_lon',
  name: 'Thú Đá Vỡ Trận',
  stats: mstats({ maxHp: 420, ad: 12, armor: 10, mr: 10, attackSpeed: 0.8, attackRange: 110, moveSpeed: 300 }),
  collisionRadius: 30,
  spriteSize: 32,
  basicAttack: melee,
  xp: 50,
  gold: 45,
};

const THU_DA_NHO: MonsterDef = {
  id: 'mon_thu_da_nho',
  name: 'Mảnh Thú Đá',
  stats: mstats({ maxHp: 220, ad: 9, armor: 10, mr: 10, attackSpeed: 0.9, attackRange: 100, moveSpeed: 320 }),
  collisionRadius: 20,
  spriteSize: 16,
  basicAttack: melee,
  xp: 30,
  gold: 25,
};

// ── Red buff: burn + slow on basic attacks ────────────────────────────────────
const QUY_NHAM_THACH: MonsterDef = {
  id: 'mon_quy_nham_thach',
  name: 'Quỷ Nham Thạch',
  stats: mstats({ maxHp: 1000, ad: 28, armor: 15, mr: 15, attackSpeed: 0.8, attackRange: 125, moveSpeed: 300 }),
  collisionRadius: 40,
  spriteSize: 48,
  basicAttack: melee,
  xp: 120,
  gold: 100,
};

// ── Blue buff ────────────────────────────────────────────────────────────────
const LINH_THACH_LAM: MonsterDef = {
  id: 'mon_linh_thach_lam',
  name: 'Linh Thạch Lam',
  stats: mstats({ maxHp: 900, ad: 24, armor: 15, mr: 25, attackSpeed: 0.8, attackRange: 125, moveSpeed: 300 }),
  collisionRadius: 40,
  spriteSize: 48,
  basicAttack: melee,
  xp: 120,
  gold: 100,
};

// ── Boss: needs the whole team. XP goes to the whole team via BOSS_XP_TEAM (engine), `xp` here is 0. ──
const BOSS_VET_NUT: MonsterDef = {
  id: 'mon_boss_vet_nut',
  name: 'Ma Long Vết Nứt',
  stats: mstats({ maxHp: 8000, ad: 120, armor: 30, mr: 30, attackSpeed: 0.6, attackRange: 200, moveSpeed: 280 }),
  collisionRadius: 70,
  spriteSize: 96,
  basicAttack: { type: 'melee', windupMs: 500 },
  xp: 0,
  gold: 0,
};

export const JUNGLE_CAMPS: Readonly<Record<string, JungleCampDef>> = {
  normal: {
    id: 'normal',
    kind: 'normal',
    name: 'Bầy Thú Đá',
    monsters: [THU_DA_LON, THU_DA_NHO, THU_DA_NHO],
    firstSpawnMs: 30_000,
    respawnMs: CAMP_RESPAWN_MS,
  },
  redBuff: {
    id: 'redBuff',
    kind: 'redBuff',
    name: 'Quỷ Nham Thạch',
    monsters: [QUY_NHAM_THACH],
    firstSpawnMs: 30_000,
    respawnMs: BUFF_CAMP_RESPAWN_MS,
    reward: {
      type: 'buff',
      buffId: 'red',
      durationMs: BUFF_DURATION_MS,
      passive: {
        id: 'buff_red',
        name: 'Huyết Hỏa',
        description: `Đòn đánh thường thiêu đốt kẻ địch và làm chậm ${Math.round(RED_BUFF_SLOW * 100)}%.`,
        hooks: [
          {
            on: 'onBasicHit',
            effects: [
              {
                type: 'dot',
                key: 'buff_red_burn',
                damageType: 'magic',
                tickMs: 500,
                durationMs: 3000,
                amountPerTick: { base: 6 },
              },
              { type: 'status', status: 'slow', durationMs: 1500, power: RED_BUFF_SLOW },
            ],
          },
        ],
      },
    },
  },
  blueBuff: {
    id: 'blueBuff',
    kind: 'blueBuff',
    name: 'Linh Thạch Lam',
    monsters: [LINH_THACH_LAM],
    firstSpawnMs: 30_000,
    respawnMs: BUFF_CAMP_RESPAWN_MS,
    reward: {
      type: 'buff',
      buffId: 'blue',
      durationMs: BUFF_DURATION_MS,
      passive: {
        id: 'buff_blue',
        name: 'Tâm Lam',
        description: `Giảm ${Math.round(BLUE_BUFF_CDR * 100)}% hồi chiêu.`,
        statMods: [{ stat: 'cdr', mode: 'flat', value: BLUE_BUFF_CDR }],
      },
    },
  },
  boss: {
    id: 'boss',
    kind: 'boss',
    name: 'Ma Long Vết Nứt',
    monsters: [BOSS_VET_NUT],
    firstSpawnMs: BOSS_FIRST_SPAWN_MS,
    respawnMs: BOSS_RESPAWN_MS,
    reward: {
      type: 'herald',
      durationMs: HERALD_DURATION_MS,
      heraldStats: mstats({ maxHp: 3500, ad: 110, armor: 40, mr: 40, attackSpeed: 0.7, attackRange: 160, moveSpeed: 260 }),
    },
  },
};
