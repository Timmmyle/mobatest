/** Pure URL/launch logic shared by BootScene and MenuScene (no Phaser, unit-tested). */

/** Dev/test URL params that bypass the menu and join a match straight away (e2e and test hook rely on them). */
const SKIP_MENU_PARAMS = ['hero', 'class', 'test', 'bots', 'menu'] as const;

export function shouldSkipMenu(search: string): boolean {
  const qs = new URLSearchParams(search);
  if (qs.get('net') === 'fake') return true;
  if (qs.get('menu') === '0') return true;
  return SKIP_MENU_PARAMS.some((k) => k !== 'menu' && qs.has(k));
}

/**
 * Landing page before the game? Not for dev/test launches (they skip the menu too) nor with ?play,
 * a direct "open the game" link (e.g. for embeds or a "Chơi lại" bookmark).
 */
export function shouldShowLanding(search: string): boolean {
  return !shouldSkipMenu(search) && !new URLSearchParams(search).has('play');
}

export interface DevJoin {
  fake: boolean;
  heroId?: string;
  devClass?: string;
  bots?: { fillBots: true } | { bots: number };
  /** Preferred team (?team=blue|red), e.g. for tools that need two tabs on opposite teams. */
  team?: 'blue' | 'red';
}

const CLASSES = ['tank', 'fighter', 'assassin', 'mage', 'marksman'];

/** Parses ?net=fake, ?hero, ?class, ?bots[=1|fill|N], ?team=blue|red. */
export function parseDevJoin(search: string, isKnownHero: (id: string) => boolean): DevJoin {
  const qs = new URLSearchParams(search);
  const out: DevJoin = { fake: qs.get('net') === 'fake' };
  const cls = qs.get('class');
  if (cls && CLASSES.includes(cls)) out.devClass = cls;
  const hero = qs.get('hero');
  if (hero && isKnownHero(hero)) out.heroId = hero;
  const team = qs.get('team');
  if (team === 'blue' || team === 'red') out.team = team;
  const botsQ = qs.get('bots');
  if (botsQ !== null) {
    const n = Number(botsQ);
    if (botsQ === '' || botsQ === 'fill' || n === 1) out.bots = { fillBots: true };
    else if (Number.isInteger(n) && n > 1) out.bots = { bots: n };
  }
  return out;
}
