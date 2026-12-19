import type Phaser from 'phaser';
import type { GameNet } from '../net';

/** Match hotkeys (event.code); change here to rebind. */
export const HOTKEYS = {
  recall: 'KeyB',
  shop: 'KeyP',
  scoreboard: 'Tab',
} as const;

/** Events HotKeys emits on `game.events` for the HUD scene. */
export const HUD_EVENTS = {
  toggleShop: 'toggle-shop',
  closeShop: 'close-shop',
  scoreboard: 'scoreboard',
  minimapGoto: 'minimap-goto',
} as const;

function typingInField(ev: KeyboardEvent): boolean {
  const t = ev.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
}

/**
 * B recall, P shop, hold Tab scoreboard. The client only sends intent (`recall`) or tells the HUD scene to show a
 * panel; the server decides whether a recall starts. Listens on window (capture) like SkillInput.
 */
export class HotKeys {
  private readonly offs: (() => void)[] = [];

  constructor(scene: Phaser.Scene, net: GameNet, canAct: () => boolean) {
    const events = scene.game.events;
    const onDown = (ev: KeyboardEvent): void => {
      if (typingInField(ev)) return;
      switch (ev.code) {
        case HOTKEYS.recall:
          if (ev.repeat || ev.ctrlKey || ev.altKey || ev.metaKey) return;
          if (canAct()) net.recall();
          break;
        case HOTKEYS.shop:
          if (ev.repeat || ev.ctrlKey || ev.altKey || ev.metaKey) return;
          events.emit(HUD_EVENTS.toggleShop);
          break;
        case HOTKEYS.scoreboard:
          // Tab would move browser focus.
          ev.preventDefault();
          if (!ev.repeat) events.emit(HUD_EVENTS.scoreboard, true);
          break;
      }
    };
    const onUp = (ev: KeyboardEvent): void => {
      if (ev.code === HOTKEYS.scoreboard) {
        ev.preventDefault();
        events.emit(HUD_EVENTS.scoreboard, false);
      }
    };
    const onBlur = (): void => { events.emit(HUD_EVENTS.scoreboard, false); };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', onBlur);
    this.offs.push(
      () => window.removeEventListener('keydown', onDown, true),
      () => window.removeEventListener('keyup', onUp, true),
      () => window.removeEventListener('blur', onBlur),
    );
  }

  destroy(): void {
    for (const o of this.offs) o();
    this.offs.length = 0;
  }
}
