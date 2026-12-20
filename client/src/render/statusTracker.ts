import type { CastFxEvent, DamageEvent } from '@rift/shared';
import type { GameNet } from '../net';
import { frame } from './frameState';
import { heroOfSkillId, statusFxHint, statusSources, type StatusLook, statusLook, buffFamily } from './skillLogic';

const HIT_WINDOW_MS = 700;
const CAST_WINDOW_MS = 1200;

export type BuffKind = ReturnType<typeof buffFamily>;
interface BuffAura { kind: BuffKind; until: number; key: string }

/**
 * Display-only bookkeeping that the snapshot does not carry:
 *  - which hero's skill applied a status (so a stun from Nguyet Co reads as a freeze, Atlas-7's as a shock),
 *    guessed from the latest hit that unit took from a hero whose data declares an fx hint for that status type;
 *  - the unit a taunt / pull came from (draws the tether);
 *  - timed skill buffs (attack speed, move speed...) that are not part of the snapshot.
 * Wired to the net events by `attach`.
 */
export class StatusTracker {
  private readonly hits = new Map<string, { heroId: string; at: number }>();
  private readonly casts = new Map<string, { casterId: string; at: number }>();
  private readonly buffs = new Map<string, BuffAura[]>();
  private offs: (() => void)[] = [];

  attach(net: GameNet): void {
    this.detach();
    this.offs.push(
      net.on('damage', (ev) => this.noteDamage(ev)),
      net.on('castFx', (ev) => this.noteCast(ev)),
    );
  }

  detach(): void {
    for (const o of this.offs) o();
    this.offs = [];
    this.hits.clear();
    this.casts.clear();
    this.buffs.clear();
  }

  private heroIdOfUnit(id: string): string {
    const h = frame.snap?.heroes.find((x) => x.id === id);
    return h ? ((h as { heroId?: string }).heroId || h.defId) : '';
  }

  noteDamage(ev: Pick<DamageEvent, 'sourceId' | 'targetId' | 'source'>, now = performance.now()): void {
    if (ev.source !== 'skill' && ev.source !== 'basic') return;
    const heroId = this.heroIdOfUnit(ev.sourceId);
    if (!heroId) return;
    this.hits.set(ev.targetId, { heroId, at: now });
    if (this.hits.size > 128) for (const [k, v] of this.hits) if (now - v.at > 3000) this.hits.delete(k);
  }

  noteCast(ev: Pick<CastFxEvent, 'skillId' | 'casterId'>, now = performance.now()): void {
    this.casts.set(ev.skillId, { casterId: ev.casterId, at: now });
  }

  /** Look of a status on a unit given the hero that most recently hit it. */
  lookOf(targetId: string, type: string, now = performance.now()): StatusLook {
    const hit = this.hits.get(targetId);
    const hint = hit && now - hit.at < HIT_WINDOW_MS ? statusFxHint(hit.heroId, type) : '';
    return statusLook(type, hint);
  }

  /** Unit that applied a status (taunt / pull tether): caster of the latest matching skill cast. */
  sourceOf(type: string, targetTeam: string, now = performance.now()): string {
    let best = '';
    let bestAt = -1;
    for (const skillId of statusSources(type)) {
      const c = this.casts.get(skillId);
      if (!c || now - c.at > CAST_WINDOW_MS || c.at <= bestAt) continue;
      const hero = frame.snap?.heroes.find((h) => h.id === c.casterId);
      if (hero && hero.team === targetTeam) continue; // statuses come from the other side
      best = c.casterId;
      bestAt = c.at;
    }
    return best;
  }

  addBuff(unitId: string, key: string, kind: BuffKind, durationMs: number, now = performance.now()): void {
    const list = (this.buffs.get(unitId) ?? []).filter((b) => b.key !== key && b.until > now);
    list.push({ kind, until: now + durationMs, key });
    this.buffs.set(unitId, list);
  }

  /** Active buff kinds on a unit (deduplicated). */
  buffsOn(unitId: string, now = performance.now()): BuffKind[] {
    const list = this.buffs.get(unitId);
    if (!list) return [];
    const out: BuffKind[] = [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i]!.until <= now) list.splice(i, 1);
      else if (!out.includes(list[i]!.kind)) out.push(list[i]!.kind);
    }
    if (list.length === 0) this.buffs.delete(unitId);
    return out;
  }

  /** Hero id owning a skill/passive id, re-exported for callers that already hold the tracker. */
  heroOf(skillId: string): string {
    return heroOfSkillId(skillId);
  }
}

export const statusTracker = new StatusTracker();
