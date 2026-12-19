import type { CastFxEvent } from '@rift/shared';
import type { SfxName } from './sfx';

/** Which skill sound a castFx event gets (data-driven by fx / kind, never by hero id). */
export function castSoundFor(ev: Pick<CastFxEvent, 'fx' | 'kind'>): SfxName {
  const fx = ev.fx ?? '';
  if (/quake/i.test(fx)) return 'castQuake';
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
