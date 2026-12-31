/** Haptics and UI sounds follow the switches in Settings → Experience. */
let prefs = { haptics: true, sounds: true };
export function setFeedbackPrefs(next: { haptics: boolean; sounds: boolean }) { prefs = next; }

export function haptic(ms = 30) {
  if (!prefs.haptics || typeof navigator === "undefined") return;
  try { navigator.vibrate?.(ms); } catch { /* not supported on this device */ }
}

let audio: AudioContext | null = null;
/** A very short, quiet tick for taps on switches and tabs. */
export function uiSound() {
  if (!prefs.sounds || typeof window === "undefined" || typeof AudioContext === "undefined") return;
  try {
    audio ??= new AudioContext();
    const tone = audio.createOscillator(), gain = audio.createGain();
    tone.frequency.value = 660;
    gain.gain.setValueAtTime(0.04, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.08);
    tone.connect(gain).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.09);
  } catch { /* audio is optional */ }
}
