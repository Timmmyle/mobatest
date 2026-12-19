export type CastMode = 'quick' | 'hold';

const STORAGE_KEY = 'rift.castMode';

function load(): CastMode {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'hold' ? 'hold' : 'quick';
  } catch {
    return 'quick';
  }
}

/** Cast mode (GAME_DESIGN §3), persisted in localStorage. Temporary F1 toggle until a settings screen exists. */
export const castSettings = {
  mode: load() as CastMode,
  toggle(): CastMode {
    this.mode = this.mode === 'quick' ? 'hold' : 'quick';
    try {
      localStorage.setItem(STORAGE_KEY, this.mode);
    } catch {
      /* storage unavailable */
    }
    return this.mode;
  },
};

/** Shared flags between the HUD scene and the game scene's input. */
export const uiState = {
  /** Pointer is over a clickable HUD element: the game scene must not treat the click as an attack. */
  overUi: false,
  /** A modal overlay (pause menu) is open: the game scene must ignore clicks. */
  modal: false,
  /** The shop panel (P) is open: clicks must not become attacks and Esc closes the shop before opening the pause menu. */
  shopOpen: false,
};
