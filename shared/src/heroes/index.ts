import type { HeroDef } from '../types';
import { aldric } from './aldric';
import { elara } from './elara';
import { gorrum } from './gorrum';
import { kage } from './kage';
import { nguyetco } from './nguyetco';
import { pyra } from './pyra';
import { ragna } from './ragna';
import { rex } from './rex';
import { thietnguu } from './thietnguu';
import { vesk } from './vesk';

export { aldric, elara, gorrum, kage, nguyetco, pyra, ragna, rex, thietnguu, vesk };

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
};

export function getHero(id: string): HeroDef | undefined {
  return HEROES[id];
}
