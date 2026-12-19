import type Phaser from 'phaser';
import type { GameNet } from '../net';
import { uiState } from '../input/castSettings';

/** Leaves the match (room + scenes) and goes back to the main menu. Safe to call from any scene. */
export function leaveToMenu(scene: Phaser.Scene): void {
  const net = scene.registry.get('net') as GameNet | undefined;
  if (net) void net.leave().catch(() => undefined);
  scene.registry.remove('net');
  scene.registry.remove('join');
  uiState.overUi = false;
  uiState.modal = false;
  const mgr = scene.scene;
  mgr.stop('Hud');
  mgr.stop('Game');
  mgr.start('Menu');
}
