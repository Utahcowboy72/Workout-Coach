// Beeps, spoken cues and keeping the screen awake during a workout.
let ctx = null;
let opts = { sound: true, voice: true };
let wakeLock = null;

export function configure(o) { opts = { ...opts, ...o }; }

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
}

export function beep(freq = 880, ms = 140, vol = 0.25) {
  if (!opts.sound || !ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'square';
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + ms / 1000);
  o.connect(g).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + ms / 1000 + 0.02);
}

export const tick = () => beep(660, 90, 0.18);
export const go = () => { beep(1100, 300, 0.3); };
export const done = () => { beep(880, 150); setTimeout(() => beep(1320, 250), 170); };

export function say(text) {
  if (!opts.voice || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
}

export function vibrate(p) { if (navigator.vibrate) navigator.vibrate(p); }

export async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch (e) { /* not supported or denied */ }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && document.body.classList.contains('in-workout')) keepAwake(true);
});
