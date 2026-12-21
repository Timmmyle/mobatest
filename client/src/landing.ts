/*
 * Landing page controller. The page markup lives in index.html (readable by link previews and search engines);
 * this fills in data-driven bits (hero list), shows whether the server is awake, and hands over to the game.
 */
import { HEROES, type HeroClass, type WorldId } from '@rift/shared';
import { httpBaseOf, serverUrl } from './net/connection';
import { prewarmServer, waitForServer } from './net/wakeup';

const CLASS_LABEL: Record<HeroClass, string> = {
  tank: 'Đỡ đòn',
  fighter: 'Đấu sĩ',
  assassin: 'Sát thủ',
  mage: 'Pháp sư',
  marksman: 'Xạ thủ',
};

/** Same hues as render/colors.ts WORLD_COLOR, as CSS. */
const WORLD_CSS: Record<WorldId, string> = {
  light: '#f2c94c',
  east: '#c0392b',
  machine: '#00e5ff',
  wild: '#27ae60',
  abyss: '#8e44ad',
};

export interface HeroChip {
  name: string;
  title: string;
  role: string;
  color: string;
}

/** Hero list for the landing page, sorted by role then name. */
export function heroChips(): HeroChip[] {
  const order: HeroClass[] = ['tank', 'fighter', 'assassin', 'mage', 'marksman'];
  return Object.values(HEROES)
    .slice()
    .sort((a, b) => order.indexOf(a.heroClass) - order.indexOf(b.heroClass) || a.name.localeCompare(b.name))
    .map((h) => ({ name: h.name, title: h.title, role: CLASS_LABEL[h.heroClass], color: WORLD_CSS[h.world] }));
}

function renderHeroes(): void {
  const list = document.getElementById('lp-heroes');
  const count = document.getElementById('lp-hero-count');
  const chips = heroChips();
  if (count) count.textContent = String(chips.length);
  if (!list) return;
  list.replaceChildren(
    ...chips.map((c) => {
      const li = document.createElement('li');
      li.style.setProperty('--c', c.color);
      li.title = c.title;
      const role = document.createElement('small');
      role.textContent = ` · ${c.role}`;
      li.append(c.name, role);
      return li;
    }),
  );
}

type ServerState = 'checking' | 'up' | 'waking' | 'down';

function setServer(state: ServerState, text: string): void {
  const box = document.getElementById('lp-server');
  const label = document.getElementById('lp-server-text');
  if (box) box.dataset.state = state;
  if (label) label.textContent = text;
}

/** Wakes a sleeping free-tier server while the player reads the page and shows its state. */
async function watchServer(): Promise<void> {
  const base = httpBaseOf(serverUrl());
  prewarmServer(base);
  const up = await waitForServer({
    baseUrl: base,
    onWaiting: () => setServer('waking', 'Server đang khởi động (khoảng 1 phút). Bạn cứ bấm Chơi ngay.'),
  });
  if (up) setServer('up', 'Server sẵn sàng');
  else setServer('down', 'Chưa kết nối được server. Bạn vẫn có thể thử chơi.');
}

/**
 * Shows the landing page and calls `play` once when the player presses "Chơi ngay" (or Enter).
 * `play` gets the click as a user gesture, so audio can unlock right away.
 */
export function showLanding(play: () => Promise<void>): void {
  const root = document.getElementById('landing');
  const button = document.getElementById('lp-play') as HTMLButtonElement | null;
  const status = document.getElementById('net-status');
  if (!root || !button) {
    void play();
    return;
  }
  if (status) status.textContent = 'Landing';
  renderHeroes();
  void watchServer();
  button.focus({ preventScroll: true });

  let started = false;
  const start = async (): Promise<void> => {
    if (started) return;
    started = true;
    window.removeEventListener('keydown', onKey);
    button.disabled = true;
    button.textContent = 'Đang tải...';
    try {
      await play();
      hideLanding();
    } catch (err) {
      started = false;
      button.disabled = false;
      button.textContent = '▶ THỬ LẠI';
      setServer('down', `Không tải được game: ${String(err)}`);
      window.addEventListener('keydown', onKey);
    }
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key === 'Enter' && document.activeElement === document.body) void start();
  };
  button.addEventListener('click', () => void start());
  window.addEventListener('keydown', onKey);
}

/** Removes the landing page (the game takes the whole window). */
export function hideLanding(): void {
  document.getElementById('landing')?.remove();
  document.body.classList.remove('landing-open');
  window.scrollTo(0, 0);
}
