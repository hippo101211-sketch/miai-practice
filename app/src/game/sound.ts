// Short table sounds made with Web Audio, so there are no sound files.
let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume(); return ctx; } catch { return null; }
}
window.addEventListener('pointerdown', () => { audio(); }, { passive: true });

export function playSound(kind: 'tile' | 'call' | 'riichi' | 'win') {
  const a = audio();
  if (!a || a.state !== 'running') return;
  const t = a.currentTime;
  const tone = (f: number, at: number, len: number, vol: number, type: OscillatorType) => {
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t + at);
    g.gain.setValueAtTime(vol, t + at); g.gain.exponentialRampToValueAtTime(0.0001, t + at + len);
    o.connect(g).connect(a.destination); o.start(t + at); o.stop(t + at + len);
  };
  if (kind === 'tile') { tone(1500, 0, 0.035, 0.12, 'triangle'); tone(420, 0, 0.05, 0.15, 'sine'); }
  else if (kind === 'call') { tone(620, 0, 0.1, 0.12, 'triangle'); tone(830, 0.08, 0.14, 0.12, 'triangle'); }
  else if (kind === 'riichi') { [0.12, 0.21, 0.3].forEach((at, i) => tone(95 + i * 15, at, 0.18, 0.3, 'sine')); tone(130, 0.38, 0.6, 0.25, 'sawtooth'); [880, 1320, 1760].forEach((f, i) => tone(f, 0.4 + i * 0.03, 0.7, 0.07, 'triangle')); }
  else { [523, 659, 784].forEach((f, i) => tone(f, i * 0.1, 0.3, 0.1, 'triangle')); }
}
