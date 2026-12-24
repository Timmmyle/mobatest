/*
 * Shop (GAME_DESIGN §3–§4): buy / sell items, item passives.
 *
 * Requests are validated on arrival (enqueueBuy / enqueueSell: shape only) and applied by the input
 * system (step 1) in queue order, so network timing inside a tick never changes the result.
 * A request is refused (ShopEvent ok:false, only to the buyer) when:
 *  - the hero is alive and outside the shop zone: within SHOP_RADIUS of its own nexus, or inside the
 *    fountain (FOUNTAIN_RADIUS) – a dead hero may always shop (LoL style; TBD);
 *  - buy: unknown item, not enough gold, no free slot (ITEM_SLOTS), or the hero already owns an item
 *    with the same passive (passives never stack: an item with a passive is unique per hero);
 *  - sell: empty / invalid slot.
 * Practice mode (World.practice): the player shops anywhere, pays nothing and gets no refund.
 * Sell refunds floor(cost × SELL_REFUND_RATIO) (`gold` event reason 'sell').
 *
 * Item effects: `stats` are flat bonuses and `passive.statMods` are conditional mods, both added by
 * the stats system next to buffs (flat first, then pct; cdr capped at MAX_CDR there); passive hooks
 * join the hero's hook list (sourceId `item:<id>`) and fire like hero passives (rank 1); passive auras
 * are collected with the hero's own auras.
 */
import {
  FOUNTAIN_RADIUS,
  ITEM_SLOTS,
  SELL_REFUND_RATIO,
  SHOP_RADIUS,
  getItem,
  type ItemDef,
  type PassiveDef,
  type ShopFailReason,
} from '@rift/shared';
import type { SimHero } from '../types';
import type { World } from '../World';
import { pushCommand, type EnqueueResult } from './input';
import { grantGold } from './progression';

/** Hook source id of an item passive. */
export function itemSourceId(itemId: string): string {
  return `item:${itemId}`;
}

/** Item definitions currently owned (in slot order, empty slots skipped). */
export function ownedItems(hero: SimHero): ItemDef[] {
  const out: ItemDef[] = [];
  for (const id of hero.items) {
    if (!id) continue;
    const def = getItem(id);
    if (def) out.push(def);
  }
  return out;
}

/** Passives of the owned items. */
export function itemPassives(hero: SimHero): PassiveDef[] {
  const out: PassiveDef[] = [];
  for (const def of ownedItems(hero)) if (def.passive) out.push(def.passive);
  return out;
}

/** Shop zone: own nexus within SHOP_RADIUS or the own fountain. Dead heroes may always shop. */
export function canShop(world: World, hero: SimHero): boolean {
  if (hero.dead || freeShop(world, hero)) return true;
  const base = world.map.bases[hero.team];
  if (Math.hypot(hero.x - base.nexus.x, hero.y - base.nexus.y) <= SHOP_RADIUS) return true;
  return Math.hypot(hero.x - base.fountain.x, hero.y - base.fountain.y) <= FOUNTAIN_RADIUS;
}

/** Practice mode: no zone, no price (players only, a bot enemy plays by the normal rules). */
function freeShop(world: World, hero: SimHero): boolean {
  return world.practice && !world.bots.has(hero.id);
}

function freeSlot(hero: SimHero): number {
  for (let i = 0; i < ITEM_SLOTS; i++) if (!hero.items[i]) return i;
  return -1;
}

/** Why `hero` cannot buy `itemId` right now (undefined = can buy). Bots use it too. */
export function buyBlocker(world: World, hero: SimHero, itemId: string): ShopFailReason | undefined {
  const def = getItem(itemId);
  if (!def) return 'unknownItem';
  if (!canShop(world, hero)) return 'range';
  if (def.passive && hero.items.includes(def.id)) return 'duplicate';
  if (def.passive && itemPassives(hero).some((p) => p.id === def.passive!.id)) return 'duplicate';
  if (freeSlot(hero) < 0) return 'slots';
  if (hero.gold < def.cost && !freeShop(world, hero)) return 'gold';
  return undefined;
}

export function sellRefund(def: ItemDef): number {
  return Math.floor(def.cost * SELL_REFUND_RATIO);
}

function addItemHooks(hero: SimHero, def: ItemDef): void {
  const src = itemSourceId(def.id);
  for (const hook of def.passive?.hooks ?? []) {
    hero.hooks.push({ hook, slot: 0, sourceId: src, count: 0, readyAt: 0, nextTickAt: 0, lastCastId: -1 });
  }
}

function removeItemHooks(hero: SimHero, def: ItemDef): void {
  const src = itemSourceId(def.id);
  if (def.passive?.hooks?.length) hero.hooks = hero.hooks.filter((h) => h.sourceId !== src);
}

function reply(world: World, hero: SimHero, action: 'buy' | 'sell', itemId: string, slot: number, reason?: ShopFailReason): boolean {
  world.emit({
    type: 'shop',
    data: { heroId: hero.id, action, ok: !reason, itemId, slot, gold: hero.gold, ...(reason ? { reason } : {}) },
    onlyTo: hero.id,
  });
  return !reason;
}

/** Applies a buy request (input system). Returns true when bought. */
export function buyItem(world: World, hero: SimHero, itemId: string): boolean {
  const reason = buyBlocker(world, hero, itemId);
  if (reason) return reply(world, hero, 'buy', itemId, -1, reason);
  const def = getItem(itemId)!;
  const slot = freeSlot(hero);
  if (!freeShop(world, hero)) hero.gold -= def.cost;
  hero.items[slot] = def.id;
  addItemHooks(hero, def);
  return reply(world, hero, 'buy', def.id, slot);
}

/** Applies a sell request (input system). Returns true when sold. */
export function sellItem(world: World, hero: SimHero, slot: number): boolean {
  const id = hero.items[slot] ?? '';
  if (!canShop(world, hero)) return reply(world, hero, 'sell', id, slot, 'range');
  const def = id ? getItem(id) : undefined;
  if (!def) return reply(world, hero, 'sell', id, slot, 'emptySlot');
  hero.items[slot] = '';
  removeItemHooks(hero, def);
  if (!freeShop(world, hero)) grantGold(world, hero, sellRefund(def), 'sell');
  return reply(world, hero, 'sell', def.id, slot);
}

/** Validates a raw `buy` payload ({ itemId }) and queues it. */
export function enqueueBuy(hero: SimHero, raw: unknown): EnqueueResult {
  const id = raw && typeof raw === 'object' ? (raw as { itemId?: unknown }).itemId : undefined;
  if (typeof id !== 'string' || id.length === 0 || id.length > 64) return 'invalid';
  pushCommand(hero, { type: 'buy', itemId: id });
  return 'ok';
}

/** Validates a raw `sell` payload ({ slot }) and queues it. */
export function enqueueSell(hero: SimHero, raw: unknown): EnqueueResult {
  const slot = raw && typeof raw === 'object' ? (raw as { slot?: unknown }).slot : undefined;
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot >= ITEM_SLOTS) return 'invalid';
  pushCommand(hero, { type: 'sell', slot });
  return 'ok';
}
