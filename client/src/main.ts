import { hideLanding, showLanding } from './landing';
import { shouldShowLanding } from './scenes/launch';

// Phaser and the game scenes are a separate chunk: the landing page shows first, the game loads on "Chơi ngay".
const loadGame = () => import('./game');

async function play(): Promise<void> {
  const { startGame } = await loadGame();
  startGame();
}

if (shouldShowLanding(location.search)) {
  showLanding(play);
  // Fetch the game chunk in the background so "Chơi ngay" starts at once.
  const prefetch = (): void => void loadGame().catch(() => undefined);
  if ('requestIdleCallback' in window) window.requestIdleCallback(prefetch, { timeout: 3000 });
  else setTimeout(prefetch, 1500);
} else {
  hideLanding();
  void play();
}
