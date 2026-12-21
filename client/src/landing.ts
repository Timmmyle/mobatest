/*
 * Landing page controller. The page markup lives in index.html (readable by link previews and search engines);
 * this fills in data-driven bits (hero list + hero cards), shows whether the server is awake, and hands over to the game.
 */
import { mountHeroExplorer } from './heroExplorer';
import { httpBaseOf, serverUrl } from './net/connection';
import { prewarmServer, waitForServer } from './net/wakeup';

function renderHeroes(): void {
  const list = document.getElementById('lp-heroes');
  const card = document.getElementById('lp-hero-card');
  if (list && card) mountHeroExplorer(list, card);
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
