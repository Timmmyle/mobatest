import { VoiceLimiter } from './limiter';
import { MusicPlayer, type TrackName } from './music';
import { SFX, SFX_PRIORITY, type SfxName } from './sfx';
import { audioSettings } from './settings';
import { Synth } from './synth';

export type { SfxName } from './sfx';
export type { TrackName } from './music';
export { audioSettings } from './settings';
export { spatialGain } from './limiter';

/**
 * Procedural 8-bit audio (WebAudio only, no files). Everything is a no-op until the first user gesture
 * unlocks the AudioContext (autoplay policy), so callers never need to check.
 */
class AudioManager {
  private readonly synth = new Synth();
  private readonly limiter = new VoiceLimiter(8, 50);
  private readonly music = new MusicPlayer(this.synth);
  private installed = false;

  /** Hooks the first pointer/key event to create the AudioContext, and M to mute. Safe to call repeatedly. */
  install(): void {
    if (this.installed) return;
    this.installed = true;
    const unlock = (): void => this.synth.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    window.addEventListener('keydown', (ev) => {
      if (ev.code !== 'KeyM' || ev.repeat || ev.ctrlKey || ev.altKey || ev.metaKey) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      audioSettings.toggleMute();
    });
  }

  /** gain: extra volume factor 0..1 (e.g. distance falloff); pitch: playback-rate-like multiplier. */
  play(name: SfxName, gain = 1, pitch = 1): void {
    if (gain <= 0.02 || !this.synth.ready) return;
    const s = audioSettings.data;
    if (s.muted || s.master <= 0 || s.sfx <= 0) return;
    const nowMs = performance.now();
    const priority = SFX_PRIORITY[name] ?? 0;
    if (!this.limiter.tryAcquire(name, nowMs, 150, priority)) return;
    // Voices are accounted with a flat 150 ms estimate (sounds are short blips).
    SFX[name](this.synth, this.synth.now() + 0.005, Math.min(1, gain), pitch);
  }

  /** Background loop; null stops it. Starts once the context is unlocked. */
  playMusic(track: TrackName | null): void {
    this.music.play(track);
  }

  get musicTrack(): TrackName | null {
    return this.music.current;
  }
}

export const audio = new AudioManager();
