/*
 * System 3 – stats. Recomputes every living unit's stats from its base stats each tick:
 *   stat = (base + Σflat) × (1 + Σpct)        flat/pct from buffs (× stacks), passive statMods,
 *                                             auras received, class traits, items (ItemDef.stats
 *                                             flat – attackSpeed as % of base –, item passive
 *                                             statMods / auras)
 *   moveSpeed × (1 − strongest slow)          slows never add up (ARCHITECTURE §6.6)
 *   cdr ≤ MAX_CDR
 *   hpRegen (HP/s, optional: units without it never regenerate; applied by the economy system)
 * Heroes' base stats come from heroStatsAtLevel (class + HeroDef overrides + marksman trait).
 * Assigning a new object to `unit.stats` from outside (tests / dev tools) replaces the base stats.
 * When maxHp changes, current HP keeps its missing amount when growing and is clamped when shrinking.
 */
import { CLASS_TRAITS, MAX_CDR, type StatKey, type Stats } from '@rift/shared';
import type { SimUnit } from '../types';
import { checkCondition, isHero, matchesFilter } from '../units';
import type { World } from '../World';
import { itemPassives, ownedItems } from './shop';

const KEYS: readonly StatKey[] = ['maxHp', 'ad', 'ap', 'armor', 'mr', 'attackSpeed', 'attackRange', 'moveSpeed', 'cdr', 'lifesteal', 'hpRegen'];

/** Strongest active slow (0..1). */
export function slowOf(u: SimUnit): number {
  let s = 0;
  for (const st of u.statuses) if (st.type === 'slow' && st.power > s) s = st.power;
  return Math.min(1, s);
}

function collectAuras(world: World, units: readonly SimUnit[]): void {
  for (const u of units) if (u.auraMods.length) u.auraMods = [];
  for (const owner of units) {
    if (owner.dead || !isHero(owner)) continue;
    const auras = [...(owner.def?.passive.auras ?? [])];
    for (const p of itemPassives(owner)) if (p.auras) auras.push(...p.auras);
    if (auras.length === 0) continue;
    for (const aura of auras) {
      for (const u of units) {
        if (u.dead || !matchesFilter(owner.id, owner.team, u, aura.filter)) continue;
        if (Math.hypot(u.x - owner.x, u.y - owner.y) > aura.radius) continue;
        for (const m of aura.mods) u.auraMods.push(m);
      }
    }
  }
}

export function computeStats(world: World, u: SimUnit): Stats {
  const flat: Partial<Record<StatKey, number>> = {};
  const pct: Partial<Record<StatKey, number>> = {};
  const add = (stat: StatKey, mode: 'flat' | 'pct', v: number) => {
    const t = mode === 'flat' ? flat : pct;
    t[stat] = (t[stat] ?? 0) + v;
  };
  for (const b of u.buffs) for (const m of b.mods) add(m.stat, m.mode, m.value * b.stacks);
  for (const m of u.auraMods) add(m.stat, m.mode, m.value);
  for (const tp of u.timedPassives) {
    for (const m of tp.passive.statMods ?? []) {
      if (!checkCondition(world, m.condition, u, u)) continue;
      let v = m.value;
      if (m.scaleBy === 'missingHpPct') v *= Math.max(0, 1 - u.hp / Math.max(1, u.stats.maxHp));
      add(m.stat, m.mode, v);
    }
  }
  if (isHero(u)) {
    // items: flat stats + passive statMods (same pipeline as the hero passive).
    // Exception: item attackSpeed is a fraction of the base (descriptions say '+35% tốc đánh').
    const items = u.items.length ? ownedItems(u) : [];
    for (const it of items) {
      for (const k of KEYS) {
        const v = it.stats[k];
        if (v) add(k, k === 'attackSpeed' ? 'pct' : 'flat', v);
      }
    }
    const mods = [...(u.def?.passive.statMods ?? [])];
    for (const it of items) if (it.passive?.statMods) mods.push(...it.passive.statMods);
    if (mods.length) {
      for (const m of mods) {
        if (!checkCondition(world, m.condition, u, u)) continue;
        let v = m.value;
        if (m.scaleBy === 'missingHpPct') v *= Math.max(0, 1 - u.hp / Math.max(1, u.stats.maxHp));
        add(m.stat, m.mode, v);
      }
    }
    if (u.heroClass === 'assassin' && world.timeMs - u.lastCombatAt >= CLASS_TRAITS.assassin.outOfCombatMs) {
      add('moveSpeed', 'pct', CLASS_TRAITS.assassin.moveSpeedPct);
    }
  }
  const out = { ...u.baseStats };
  for (const k of KEYS) {
    const f = flat[k];
    const p = pct[k];
    if (f === undefined && p === undefined) continue;
    out[k] = ((out[k] ?? 0) + (f ?? 0)) * (1 + (p ?? 0));
  }
  const slow = slowOf(u);
  if (slow > 0) out.moveSpeed *= 1 - slow;
  out.moveSpeed = Math.max(0, out.moveSpeed);
  out.attackSpeed = Math.max(0.05, out.attackSpeed);
  out.maxHp = Math.max(1, out.maxHp);
  if (out.cdr > MAX_CDR) out.cdr = MAX_CDR;
  return out;
}

export function statsSystem(world: World): void {
  const units = world.allUnits();
  collectAuras(world, units);
  for (const u of units) {
    if (u.stats !== u.computedStats) u.baseStats = u.stats; // external override
    const before = u.stats.maxHp;
    const next = computeStats(world, u);
    if (!u.dead && next.maxHp !== before) {
      if (next.maxHp > before) u.hp += next.maxHp - before;
      u.hp = Math.min(u.hp, next.maxHp);
    }
    u.stats = next;
    u.computedStats = next;
  }
}
