// Table sounds, synthesised on the device so there are no audio files to load.
// Quiet and short by design: they confirm what happened, they do not perform.

const KEY = 'poker-sound-enabled';
let ctx: AudioContext | null = null;

export function soundEnabled(): boolean {
  try { return localStorage.getItem(KEY) === 'true'; } catch { return false; }
}

export function setSoundEnabled(on: boolean): void {
  try { localStorage.setItem(KEY, String(on)); } catch { /* ignore */ }
  if (on) audio()?.resume().catch(() => {});
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return null; }
  }
  return ctx;
}

function tone(freq: number, at: number, length: number, volume: number, type: OscillatorType = 'sine'): void {
  const a = audio();
  if (!a) return;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, a.currentTime + at);
  gain.gain.setValueAtTime(0.0001, a.currentTime + at);
  gain.gain.exponentialRampToValueAtTime(volume, a.currentTime + at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + length);
  osc.connect(gain).connect(a.destination);
  osc.start(a.currentTime + at);
  osc.stop(a.currentTime + at + length + 0.02);
}

/** A short burst of filtered noise: the paper sound of a card or a muck. */
function swish(at: number, length: number, volume: number, cutoff: number): void {
  const a = audio();
  if (!a) return;
  const frames = Math.floor(a.sampleRate * length);
  const buffer = a.createBuffer(1, frames, a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames) ** 2;
  const source = a.createBufferSource();
  source.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = cutoff;
  const gain = a.createGain();
  gain.gain.value = volume;
  source.connect(filter).connect(gain).connect(a.destination);
  source.start(a.currentTime + at);
}

export type TableSound = 'card' | 'check' | 'chips' | 'fold' | 'turn' | 'win';

export function playSound(sound: TableSound): void {
  if (!soundEnabled()) return;
  switch (sound) {
    case 'card': swish(0, 0.09, 0.22, 3200); break;
    case 'check': tone(190, 0, 0.05, 0.12); tone(170, 0.09, 0.05, 0.1); break;
    case 'chips': tone(2400, 0, 0.03, 0.05, 'triangle'); tone(3100, 0.045, 0.03, 0.045, 'triangle'); tone(2700, 0.09, 0.04, 0.035, 'triangle'); break;
    case 'fold': swish(0, 0.16, 0.12, 900); break;
    case 'turn': tone(660, 0, 0.09, 0.05); tone(880, 0.1, 0.14, 0.05); break;
    case 'win': tone(523, 0, 0.14, 0.06); tone(659, 0.1, 0.14, 0.06); tone(784, 0.2, 0.24, 0.06); break;
  }
}

/** A light tap on phones that support it (Android; iOS Safari ignores it). */
export function buzz(pattern: number | number[]): void {
  try { navigator.vibrate?.(pattern); } catch { /* unsupported */ }
}
