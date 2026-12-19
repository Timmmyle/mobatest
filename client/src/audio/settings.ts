/** Audio settings, persisted in localStorage. Volumes 0..1. */
export interface AudioSettingsData {
  master: number;
  sfx: number;
  music: number;
  muted: boolean;
}

const KEY = 'rift.audio';
const DEFAULTS: AudioSettingsData = { master: 0.8, sfx: 0.8, music: 0.5, muted: false };

const clamp01 = (n: unknown, d: number): number => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : d);

export function parseSettings(raw: string | null): AudioSettingsData {
  if (!raw) return { ...DEFAULTS };
  try {
    const o = JSON.parse(raw) as Partial<AudioSettingsData>;
    return { master: clamp01(o.master, DEFAULTS.master), sfx: clamp01(o.sfx, DEFAULTS.sfx), music: clamp01(o.music, DEFAULTS.music), muted: o.muted === true };
  } catch {
    return { ...DEFAULTS };
  }
}

function load(): AudioSettingsData {
  try {
    return parseSettings(localStorage.getItem(KEY));
  } catch {
    return { ...DEFAULTS };
  }
}

type Listener = () => void;

class AudioSettings {
  data: AudioSettingsData = load();
  private readonly listeners = new Set<Listener>();

  set<K extends keyof AudioSettingsData>(key: K, value: AudioSettingsData[K]): void {
    this.data = { ...this.data, [key]: typeof value === 'number' ? clamp01(value, DEFAULTS[key] as number) : value };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage unavailable */
    }
    for (const l of this.listeners) l();
  }

  toggleMute(): boolean {
    this.set('muted', !this.data.muted);
    return this.data.muted;
  }

  onChange(cb: Listener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

export const audioSettings = new AudioSettings();
