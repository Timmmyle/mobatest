import { HEROES, type HeroDef, type SkillDef, type SkillSlot, type StatusType } from '@rift/shared';

/**
 * Pure, data-driven lookups over the hero definitions used by the skill/status visuals.
 * Nothing here knows hero names: it reads fx hints, statuses and buffs from the declarative skill data.
 */

type Node = Record<string, unknown>;

/** Depth-first walk over any declarative tree (actions, effects, hooks). */
export function walkTree(node: unknown, visit: (n: Node) => void, depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 10) return;
  if (Array.isArray(node)) {
    for (const n of node) walkTree(n, visit, depth + 1);
    return;
  }
  visit(node as Node);
  for (const v of Object.values(node)) walkTree(v, visit, depth + 1);
}

export interface SkillRef {
  hero: HeroDef;
  skill: SkillDef;
}

const BY_SKILL = new Map<string, SkillRef>();
for (const hero of Object.values(HEROES)) for (const skill of hero.skills) BY_SKILL.set(skill.id, { hero, skill });

/** Skill definition by skill id (undefined for passives, basic attacks, unknown ids). */
export function skillRefById(skillId: string): SkillRef | undefined {
  return BY_SKILL.get(skillId);
}

export function skillOfHero(heroId: string, slot: number): SkillDef | undefined {
  return HEROES[heroId]?.skills[slot - 1];
}

const first = (v: unknown): number => (Array.isArray(v) ? Number(v[0] ?? 0) : typeof v === 'number' ? v : 0);

/** Status fx hint per (hero, status type): e.g. nguyetco stun -> 'freeze', atlas7 stun -> 'shock', ion root -> 'snare'. */
const STATUS_FX = new Map<string, string>();
/** status type -> skill ids (or passive ids) that apply it (used to find the "source" of a status). */
const STATUS_SOURCES = new Map<string, string[]>();
for (const hero of Object.values(HEROES)) {
  const scan = (owner: string, tree: unknown): void =>
    walkTree(tree, (n) => {
      if (n.type !== 'status' || typeof n.status !== 'string') return;
      const st = n.status as string;
      if (typeof n.fx === 'string' && !STATUS_FX.has(`${hero.id}:${st}`)) STATUS_FX.set(`${hero.id}:${st}`, n.fx);
      const list = STATUS_SOURCES.get(st) ?? [];
      if (!list.includes(owner)) list.push(owner);
      STATUS_SOURCES.set(st, list);
    });
  for (const s of hero.skills) scan(s.id, s.actions);
  scan(hero.passive.id, hero.passive);
}

/** Visual hint the hero's data attaches to a status type it applies ('' when none). */
export function statusFxHint(heroId: string, type: string): string {
  return STATUS_FX.get(`${heroId}:${type}`) ?? '';
}

/** Skill ids (and passive ids) whose data applies this status type. */
export function statusSources(type: string): readonly string[] {
  return STATUS_SOURCES.get(type) ?? [];
}

/** Owner hero of a skill or passive id ('atlas7_1' / 'atlas7_p'). */
export function heroOfSkillId(skillId: string): string {
  const i = skillId.lastIndexOf('_');
  return i > 0 ? skillId.slice(0, i) : skillId;
}

/** Display kinds of a status once the hero's fx hint is taken into account. */
export type StatusLook =
  | 'stun' | 'freeze' | 'shock' | 'root' | 'vines' | 'snare' | 'slow' | 'silence' | 'taunt' | 'knockback' | 'airborne'
  | 'pull' | 'stealth' | 'undying' | 'untargetable' | 'nearsight';

/** Maps (status type, fx hint of the applying hero) to the look drawn on the unit. */
export function statusLook(type: StatusType | string, hint: string): StatusLook {
  switch (type) {
    case 'stun':
      return hint === 'freeze' ? 'freeze' : hint === 'shock' ? 'shock' : 'stun';
    case 'root':
      return hint === 'snare' ? 'snare' : 'vines';
    case 'airborne':
    case 'knockback':
    case 'pull':
    case 'slow':
    case 'silence':
    case 'taunt':
    case 'stealth':
    case 'undying':
    case 'untargetable':
    case 'nearsight':
      return type;
    default:
      return 'stun';
  }
}

export interface BuffInfo {
  durationMs: number;
  /** Stat keys the buff touches (attackSpeed, moveSpeed, lifesteal...). */
  stats: string[];
}

/** Timed buffs a skill hands out (self or allies): drives the buff aura on the receivers. */
export function buffsOf(skill: SkillDef): BuffInfo[] {
  const out: BuffInfo[] = [];
  walkTree(skill.actions, (n) => {
    if (n.type !== 'buff' || !Array.isArray(n.mods)) return;
    const dur = first(n.durationMs);
    if (dur <= 0) return;
    out.push({ durationMs: dur, stats: (n.mods as { stat?: string }[]).map((m) => String(m.stat ?? '')) });
  });
  return out;
}

/** Which buff stat family to draw: attack speed beats move speed beats the rest. */
export function buffFamily(stats: readonly string[]): 'attackSpeed' | 'moveSpeed' | 'lifesteal' | 'other' {
  if (stats.includes('attackSpeed')) return 'attackSpeed';
  if (stats.includes('moveSpeed')) return 'moveSpeed';
  if (stats.includes('lifesteal')) return 'lifesteal';
  return 'other';
}

/** The area buff of a skill (circle that buffs allies): radius to find the receivers, or 0. */
export function allyBuffRadius(skill: SkillDef): number {
  let r = 0;
  walkTree(skill.actions, (n) => {
    if (n.kind !== 'circle' || !Array.isArray(n.onHit)) return;
    const f = n.filter as { team?: string } | undefined;
    if (f?.team !== 'ally') return;
    if ((n.onHit as { type?: string }[]).some((e) => e.type === 'buff')) r = Math.max(r, Number(n.radius ?? 0));
  });
  return r;
}

export type ChannelPreview =
  /** `shot`: ends in one projectile from the weapon, not in a beam of light. */
  | { kind: 'beam'; length: number; width: number; durationMs: number; shot?: true }
  | { kind: 'sustain'; durationMs: number }
  | { kind: 'none' };

/**
 * What a channel should show while it runs: a growing charge + aim beam when it ends in a line (Lumen 3) or one
 * long shot (Rex 3), a sustained firing ring when it shoots while channelling.
 */
export function channelPreview(skill: SkillDef | undefined): ChannelPreview {
  if (!skill) return { kind: 'none' };
  let out: ChannelPreview = { kind: 'none' };
  walkTree(skill.actions, (n) => {
    if (n.kind !== 'channel' || out.kind !== 'none') return;
    const dur = Number(n.durationMs ?? 0);
    let line: { length: number; width: number; shot?: true } | null = null;
    walkTree(n.onComplete, (m) => {
      if (m.kind === 'line' && !line) line = { length: Number(m.length ?? 0), width: Number(m.width ?? 0) };
      if (m.kind === 'projectile' && !line) line = { length: Number(m.range ?? 0), width: Number(m.radius ?? 0) * 2, shot: true };
    });
    out = line ? { kind: 'beam', ...(line as { length: number; width: number; shot?: true }), durationMs: dur } : { kind: 'sustain', durationMs: dur };
  });
  return out;
}

/** Duration of a delayed "mark" hit (Ion overload: onExpire damage), 0 when the skill has none. */
export function delayedMarkMs(skill: SkillDef | undefined): number {
  if (!skill) return 0;
  let ms = 0;
  walkTree(skill.actions, (n) => {
    if (n.type === 'mark' && n.onExpire) ms = Math.max(ms, first(n.durationMs));
  });
  return ms;
}

/** fx name of the hit that follows a delay action ('meteor', 'iceRing'), '' if none. */
export function delayHitFx(skill: SkillDef | undefined): string {
  if (!skill) return '';
  let fx = '';
  let seenDelay = false;
  walkTree(skill.actions, (n) => {
    if (n.kind === 'delay') seenDelay = true;
    else if (seenDelay && !fx && typeof n.fx === 'string' && typeof n.kind === 'string') fx = n.fx;
  });
  return fx;
}

/**
 * Slots whose cooldown was just started: cooldownEnds jumped up by more than 300ms to a time in the future.
 * (The first sighting of a hero only records state: prev undefined -> no casts.)
 */
export function newCasts(prev: readonly number[] | undefined, next: readonly number[], timeMs: number): SkillSlot[] {
  if (!prev) return [];
  const out: SkillSlot[] = [];
  for (let i = 0; i < 3; i++) {
    const a = prev[i] ?? 0;
    const b = next[i] ?? 0;
    if (b > timeMs && b > a + 300) out.push((i + 1) as SkillSlot);
  }
  return out;
}

/** Skill popup text: "3 Phán quyết"; passives "P Giật điện". */
export function calloutText(skillName: string, slot: number): string {
  return `${slot > 0 ? slot : 'P'}  ${skillName}`;
}

/** Remembers the last time something happened per key and answers "was it less than `ms` ago?" (cast dedup). */
export class Recent {
  private readonly at = new Map<string, number>();
  hit(key: string, now: number, ms: number): boolean {
    const t = this.at.get(key);
    return t !== undefined && now - t < ms;
  }
  mark(key: string, now: number): void {
    this.at.set(key, now);
    if (this.at.size > 256) for (const [k, v] of this.at) if (now - v > 5000) this.at.delete(k);
  }
}
