/**
 * Sonidos sintetizados con WebAudio (sin assets externos).
 */
let ctx = null;
let master = null;
let muted = false;

function ensure() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function env(g, t0, a, d, peak) {
  g.gain.cancelScheduledValues(t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
}

function tone(type, f0, f1, t, dur, peak = 0.5) {
  const c = ensure();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, c.currentTime + t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), c.currentTime + t + dur);
  env(g, c.currentTime + t, 0.008, dur, peak);
  o.connect(g).connect(master);
  o.start(c.currentTime + t);
  o.stop(c.currentTime + t + dur + 0.05);
}

function noise(dur, filterFreq, t, peak = 0.5, q = 1) {
  const c = ensure();
  const n = c.createBufferSource();
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  n.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = filterFreq;
  f.Q.value = q;
  const g = c.createGain();
  env(g, c.currentTime + t, 0.006, dur, peak);
  n.connect(f).connect(g).connect(master);
  n.start(c.currentTime + t);
}

const S = {
  shot: () => { tone('square', 880, 220, 0, 0.09, 0.35); noise(0.08, 1800, 0, 0.25); },
  electric: () => { tone('sawtooth', 1400, 300, 0, 0.12, 0.3); noise(0.1, 3200, 0, 0.2, 4); },
  ball: () => { tone('sine', 500, 180, 0, 0.14, 0.4); },
  air: () => { noise(0.18, 900, 0, 0.3, 0.7); },
  med: () => { tone('sine', 660, 990, 0, 0.1, 0.35); },
  magic: () => { tone('triangle', 300, 1200, 0, 0.2, 0.35); },
  water: () => { noise(0.22, 600, 0, 0.25, 0.6); },
  swing: () => { noise(0.14, 2400, 0, 0.3, 0.5); },
  slash: () => { noise(0.09, 5200, 0, 0.35, 2); tone('sine', 1800, 400, 0.01, 0.07, 0.15); },
  hit: () => { tone('square', 180, 60, 0, 0.08, 0.4); noise(0.06, 800, 0, 0.3); },
  hurt: () => { tone('sawtooth', 300, 90, 0, 0.16, 0.4); },
  kill: () => { tone('square', 440, 660, 0, 0.08, 0.4); tone('square', 660, 880, 0.09, 0.12, 0.4); },
  died: () => { tone('sawtooth', 400, 50, 0, 0.5, 0.5); },
  respawn: () => { tone('sine', 200, 800, 0, 0.25, 0.4); },
  ability: () => { tone('triangle', 500, 1000, 0, 0.18, 0.4); tone('triangle', 750, 1500, 0.1, 0.2, 0.3); },
  shield: () => { tone('sine', 220, 440, 0, 0.3, 0.4); },
  heal: () => { tone('sine', 520, 780, 0, 0.22, 0.35); tone('sine', 780, 1040, 0.14, 0.22, 0.25); },
  wall: () => { tone('sine', 120, 60, 0, 0.3, 0.4); noise(0.2, 300, 0, 0.2); },
  dash: () => { noise(0.3, 1200, 0, 0.4, 0.7); tone('sine', 200, 600, 0, 0.2, 0.25); },
  invis: () => { tone('sine', 1200, 200, 0, 0.4, 0.3); },
  tp: () => { tone('sine', 1400, 200, 0, 0.25, 0.4); tone('sine', 200, 1400, 0.25, 0.25, 0.4); },
  smoke: () => { noise(0.6, 400, 0, 0.4, 0.4); },
  foam: () => { noise(0.4, 900, 0, 0.35, 0.8); },
  aura: () => { tone('triangle', 330, 660, 0, 0.4, 0.4); tone('triangle', 495, 990, 0.15, 0.3, 0.3); },
  countdown: () => { tone('square', 600, 600, 0, 0.1, 0.4); },
  go: () => { tone('square', 900, 900, 0, 0.3, 0.5); },
  win: () => { [523, 659, 784, 1047].forEach((f, i) => tone('square', f, f, i * 0.14, 0.22, 0.4)); },
  lose: () => { [400, 330, 260, 200].forEach((f, i) => tone('sawtooth', f, f, i * 0.16, 0.24, 0.35)); },
  deny: () => { tone('square', 160, 100, 0, 0.12, 0.3); },
  click: () => { tone('sine', 800, 800, 0, 0.04, 0.2); },
};

export const sfx = {
  unlock: () => ensure(),
  setMuted: (v) => { muted = v; if (master) master.gain.value = v ? 0 : 0.35; },
  play(name) {
    if (muted || !S[name]) return;
    try { S[name](); } catch { /* ignorar */ }
  },
};
