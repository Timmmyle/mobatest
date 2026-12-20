import type { HeroDef } from '../types';
import { aldric } from './aldric';
import { atlas7 } from './atlas7';
import { elara } from './elara';
import { gorrum } from './gorrum';
import { ion } from './ion';
import { kage } from './kage';
import { kharzul } from './kharzul';
import { lumen } from './lumen';
import { morghul } from './morghul';
import { nguyetco } from './nguyetco';
import { pyra } from './pyra';
import { ragna } from './ragna';
import { rex } from './rex';
import { thietnguu } from './thietnguu';
import { vesk } from './vesk';

export { aldric, atlas7, elara, gorrum, ion, kage, kharzul, lumen, morghul, nguyetco, pyra, ragna, rex, thietnguu, vesk };

/** All implemented heroes, keyed by id. */
export const HEROES: Readonly<Record<string, HeroDef>> = {
  [aldric.id]: aldric,
  [pyra.id]: pyra,
  [elara.id]: elara,
  [gorrum.id]: gorrum,
  [kage.id]: kage,
  [thietnguu.id]: thietnguu,
  [ragna.id]: ragna,
  [vesk.id]: vesk,
  [nguyetco.id]: nguyetco,
  [rex.id]: rex,
  [atlas7.id]: atlas7,
  [kharzul.id]: kharzul,
  [ion.id]: ion,
  [morghul.id]: morghul,
  [lumen.id]: lumen,
};

export function getHero(id: string): HeroDef | undefined {
  return HEROES[id];
}
