import type { CastFxEvent } from '@rift/shared';
import type { SfxName } from './sfx';

/** Skills whose action has no fx id of its own (plain dashes) but deserve a distinct sound. */
const SKILL_SOUND: Readonly<Record<string, SfxName>> = {
  atlas7_3: 'castMech',
};

/** Which skill sound a castFx event gets (data-driven by fx / kind, never by hero id). */
export function castSoundFor(ev: Pick<CastFxEvent, 'fx' | 'kind'> & { skillId?: string }): SfxName {
  const fx = ev.fx ?? '';
  if (ev.kind === 'zoneTrigger') return 'castSnap';
  if (ev.skillId && SKILL_SOUND[ev.skillId] && !fx) return SKILL_SOUND[ev.skillId]!;
  if (/judgment/i.test(fx)) return 'castJudgment';
  if (/lightbeam|holy/i.test(fx)) return 'castHoly';
  if (/laser/i.test(fx)) return 'castLaser';
  if (/trap|snare/i.test(fx)) return 'castTrap';
  if (/overload/i.test(fx)) return 'castZap';
  if (/drain/i.test(fx)) return 'castDrain';
  if (/bone/i.test(fx)) return 'castBone';
  if (/curse/i.test(fx)) return 'castCurse';
  if (/undying/i.test(fx)) return 'castUndying';
  if (/hook|chain|grapple/i.test(fx)) return 'castChain';
  if (/energyshield|shield/i.test(fx)) return 'castShield';
  if (/blood/i.test(fx)) return 'castSlash';
  if (/quake/i.test(fx)) return 'castQuake';
  if (/sonic/i.test(fx)) return 'castBoom';
  if (/machinegun/i.test(fx)) return 'castGun';
  if (/grenade/i.test(fx)) return ev.kind === 'circle' ? 'castBoom' : 'castDash';
  if (/roar/i.test(fx)) return 'castRoar';
  if (/bell/i.test(fx)) return 'castBell';
  if (/ice|frost|blizzard/i.test(fx)) return 'castIce';
  if (/nightfall/i.test(fx)) return 'castSmoke';
  if (/scatter/i.test(fx)) return 'castBoom';
  if (/spin/i.test(fx)) return 'castSlash';
  if (/javelin/i.test(fx)) return 'castArrow';
  if (/claw/i.test(fx)) return 'castSlash';
  if (/rock|stone/i.test(fx)) return 'castRock';
  if (/smoke/i.test(fx)) return 'castSmoke';
  if (/assassinate/i.test(fx)) return 'castSlash';
  if (/fire|meteor|flame|burn|wall/i.test(fx)) return 'castFire';
  if (/arrow|spear|dart|shot|vine/i.test(fx)) return 'castArrow';
  if (/slash|cleave|blade|sweep/i.test(fx)) return 'castSlash';
  if (ev.kind === 'dash' || ev.kind === 'blink') return 'castDash';
  if (ev.kind === 'cone') return 'castSlash';
  if (ev.kind === 'projectile' || ev.kind === 'line') return 'castArrow';
  return 'castGeneric';
}
