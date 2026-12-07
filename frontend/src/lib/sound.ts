/**
 * Notification Sound Engine - Public Waste Collection Monitoring System
 * 
 * Synthesizes an authentic, warm, resonant "Dong" bell chime using the Web Audio API.
 * - Zero external assets or network dependencies.
 * - Multi-partial harmonic synthesis (Strike clank + Tierce/Quint overtones + Deep resonant hum).
 * - Autoplay policy compliant with auto-resume on first interaction.
 * - Volume control and persistence for user mute/unmute preferences.
 */

const STORAGE_KEY = 'pwm_notification_sound_enabled';
const VOLUME_KEY = 'pwm_notification_sound_volume';

let audioCtx: AudioContext | null = null;
let unlocked = false;

/**
 * Lazily retrieves or instantiates the global AudioContext
 */
function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;

  try {
    if (!audioCtx) {
      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtxClass) {
        audioCtx = new AudioCtxClass();
      }
    }

    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }

    return audioCtx;
  } catch (err) {
    console.warn('[AudioContext] Could not initialize Web Audio', err);
    return null;
  }
}

/**
 * Unlock AudioContext on first user interaction to comply with browser autoplay policies.
 */
if (typeof window !== 'undefined') {
  const unlockAudio = () => {
    if (unlocked) return;
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().then(() => {
          unlocked = true;
        }).catch(() => {});
      } else {
        unlocked = true;
      }
    }
    window.removeEventListener('click', unlockAudio);
    window.removeEventListener('touchstart', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
  };

  window.addEventListener('click', unlockAudio, { passive: true, capture: true });
  window.addEventListener('touchstart', unlockAudio, { passive: true, capture: true });
  window.addEventListener('keydown', unlockAudio, { passive: true, capture: true });
}

/**
 * Check if notification sound is enabled by the user.
 */
export function isSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored !== 'false'; // default is true
}

/**
 * Toggle or set notification sound state.
 */
export function setSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, enabled ? 'true' : 'false');
}

/**
 * Get notification sound volume (0.0 to 1.0).
 */
export function getSoundVolume(): number {
  if (typeof window === 'undefined') return 0.75;
  const stored = localStorage.getItem(VOLUME_KEY);
  if (!stored) return 0.75;
  const parsed = parseFloat(stored);
  return isNaN(parsed) ? 0.75 : Math.max(0, Math.min(1, parsed));
}

/**
 * Set notification sound volume (0.0 to 1.0).
 */
export function setSoundVolume(volume: number): void {
  if (typeof window === 'undefined') return;
  const clamped = Math.max(0, Math.min(1, volume));
  localStorage.setItem(VOLUME_KEY, clamped.toString());
}

/**
 * Plays the signature "Dong" bell notification sound.
 * 
 * Bell Acoustics Model:
 * Root Fundamental: ~329.63 Hz (E4) - warm, resonant municipal gong/bell
 * - Strike transient (high inharmonics): 1780 Hz (clapper contact, decays in 0.09s)
 * - Decime / upper chime: 910 Hz (decays in 0.35s)
 * - Nominal / octave: 659 Hz (decays in 0.7s)
 * - Quint / fifth: 494 Hz (decays in 1.1s)
 * - Tierce / minor third: 392 Hz (characteristic bell modal interval, decays in 1.4s)
 * - Prime / fundamental: 329.6 Hz (deep body, decays in 1.8s)
 * - Hum tone: 164.8 Hz (sub-octave floor, decays in 2.2s)
 */
export async function playDongSound(customVolume?: number): Promise<void> {
  if (!isSoundEnabled()) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const now = ctx.currentTime;
    const masterVolume = customVolume !== undefined ? customVolume : getSoundVolume();

    // Master Gain
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(masterVolume, now);

    // Warm Lowpass Filter to soften any harsh high harmonics
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, now);
    filter.Q.setValueAtTime(0.7, now);

    masterGain.connect(filter);
    filter.connect(ctx.destination);

    // Base fundamental frequency (E4)
    const fundamental = 329.63;

    // Harmonic & inharmonic bell modal partials
    const partials = [
      { freqRatio: 0.5, gain: 0.45, decay: 2.2 },   // Deep hum tone
      { freqRatio: 1.0, gain: 0.85, decay: 1.8 },   // Prime / fundamental body
      { freqRatio: 1.19, gain: 0.55, decay: 1.4 },  // Tierce (minor third overtone)
      { freqRatio: 1.5, gain: 0.45, decay: 1.1 },   // Quint (fifth)
      { freqRatio: 2.0, gain: 0.35, decay: 0.75 },  // Nominal (octave)
      { freqRatio: 2.76, gain: 0.22, decay: 0.45 }, // Decime (metallic ringing)
      { freqRatio: 4.1, gain: 0.16, decay: 0.2 },   // High bell harmonic
      { freqRatio: 5.42, gain: 0.28, decay: 0.08 }, // Strike impulse (crisp transient)
    ];

    partials.forEach(({ freqRatio, gain, decay }) => {
      const osc = ctx.createOscillator();
      const partialGain = ctx.createGain();

      osc.type = freqRatio > 3 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(fundamental * freqRatio, now);

      // Fast non-zero attack (0.003s) to prevent audio pop/click
      partialGain.gain.setValueAtTime(0.0001, now);
      partialGain.gain.linearRampToValueAtTime(gain, now + 0.004);

      // Natural exponential decay for ringing resonance
      partialGain.gain.exponentialRampToValueAtTime(0.0001, now + decay);

      osc.connect(partialGain);
      partialGain.connect(masterGain);

      osc.start(now);
      osc.stop(now + decay + 0.05);
    });
  } catch (err) {
    console.warn('[Audio] Error playing Dong notification sound', err);
  }
}
