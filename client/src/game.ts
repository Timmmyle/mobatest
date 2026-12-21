import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { HeroSelectScene } from './scenes/HeroSelectScene';
import { GameScene } from './scenes/GameScene';
import { LobbyScene } from './scenes/LobbyScene';
import { HudScene } from './ui/HudScene';
import { audio } from './audio';

/** Creates the Phaser game. Loaded lazily by main.ts so the landing page paints without the Phaser bundle. */
export function startGame(): Phaser.Game {
  audio.install();
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#111111',
    pixelArt: true,
    roundPixels: true,
    scale: {
      mode: Phaser.Scale.RESIZE,
      width: window.innerWidth,
      height: window.innerHeight,
    },
    scene: [BootScene, MenuScene, HeroSelectScene, LobbyScene, GameScene, HudScene],
  });
}
