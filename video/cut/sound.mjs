// The music and every sound, made from waves and noise. Run alone to get only the sound: node video/cut/sound.mjs out.wav
import { writeFileSync } from 'node:fs';
import './timing.js';

const RATE = 48_000;
const TAU = Math.PI * 2;
const size = Math.ceil(T.length * RATE);
const hz = (note) => 440 * 2 ** ((note - 69) / 12);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const stereo = () => [new Float32Array(size), new Float32Array(size)];
const drums = stereo();
const music = stereo(); // Gives way to the kick.
const effects = stereo();
const hall = stereo(); // What goes into the reverb.
const echo = stereo(); // What goes into the delay.
const duck = new Float32Array(size).fill(1);
let seed = 11;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5) - 1;

/** Adds voice(seconds since its start) to a bus. pan: -1 is left, 1 is right. */
function play(bus, at, length, voice, { pan = 0, wet = 0, late = 0 } = {}) {
  const start = Math.round(at * RATE);
  const gains = [Math.cos(((pan + 1) * Math.PI) / 4) * 1.414, Math.sin(((pan + 1) * Math.PI) / 4) * 1.414];
  const count = Math.floor(length * RATE);
  for (let i = 0; i < count; i++) {
    const n = start + i;
    if (n < 0 || n >= size) continue;
    const v = voice(i / RATE) * Math.min(1, (count - i) / 240);
    for (const s of [0, 1]) {
      bus[s][n] += v * gains[s];
      if (wet) hall[s][n] += v * gains[s] * wet;
      if (late) echo[s][n] += v * gains[s] * late;
    }
  }
}
/** A filter with a state of its own. kind: low, band or high. */
function filter(kind, narrow = 0.8) {
  let [a, b] = [0, 0];
  return (x, f) => {
    const g = Math.tan((Math.PI * clamp(f, 20, 20_000)) / RATE);
    const k = 1 / narrow;
    const v1 = (a + g * (x - b)) / (1 + g * (g + k));
    const v2 = b + g * v1;
    a = 2 * v1 - a;
    b = 2 * v2 - b;
    return kind === 'low' ? v2 : kind === 'band' ? v1 * k : x - k * v1 - v2;
  };
}
/** A saw without harsh edges. */
function saw(f, start = 0) {
  const step = f / RATE;
  let p = start;
  return () => {
    p += step;
    if (p >= 1) p -= 1;
    let v = 2 * p - 1;
    if (p < step) v -= (p / step - 1) ** 2 * -1;
    else if (p > 1 - step) v -= ((p - 1) / step + 1) ** 2;
    return v;
  };
}

// ---------- Drums ----------
function kick(at, loud = 0.8) {
  play(drums, at, 0.42, (t) => (Math.sin(TAU * (46 * t + 6.2 * (1 - Math.exp(-t * 32)))) * Math.exp(-t * 8) + Math.exp(-t * 420) * 0.35 * noise()) * loud);
  const start = Math.round(at * RATE);
  for (let i = 0; i < 0.26 * RATE && start + i < size; i++) duck[start + i] = Math.min(duck[start + i], 0.32 + 0.68 * (i / (0.26 * RATE)) ** 1.3);
}
const hat = (at, loud = 0.1, length = 0.05, pan = 0.2) => {
  const f = filter('high', 0.9);
  play(drums, at, length * 3, (t) => f(noise(), 6800) * Math.exp(-t / (length * 0.4)) * loud, { pan });
};
const clap = (at, loud = 0.3) => {
  const f = filter('band', 1.4);
  play(drums, at, 0.3, (t) => f(noise(), 1700) * (Math.exp(-t * 20) + (t < 0.03 ? Math.exp(-(t % 0.01) * 380) : 0)) * loud * 1.6, { wet: 0.35 });
};
const rim = (at, loud = 0.2, pan = -0.3) => play(drums, at, 0.08, (t) => (Math.sin(TAU * 1720 * t) * 0.6 + Math.sin(TAU * 830 * t)) * Math.exp(-t * 90) * loud, { pan, wet: 0.25 });

// ---------- Notes ----------
function bass(at, note, length, loud = 0.3, bright = 1) {
  const [one, two] = [saw(hz(note)), saw(hz(note) * 1.006, 0.4)];
  const f = filter('low', 1.1);
  play(music, at, length, (t) => (f((one() + two()) * 0.5, (130 + 900 * Math.exp(-t * 13)) * bright) * 0.75 + Math.sin(TAU * hz(note) * t) * 0.6) * Math.min(1, t * 300) * Math.exp(-t * 2.2) * loud);
}
function pluck(at, note, loud = 0.1, pan = 0, bright = 1) {
  const f = filter('low', 1.3);
  const [one, two] = [saw(hz(note) * 0.998), saw(hz(note) * 1.003, 0.3)];
  play(music, at, 0.5, (t) => f(one() + two(), 300 + 3800 * bright * Math.exp(-t * 11)) * Math.min(1, t * 900) * Math.exp(-t * 7) * loud, { pan, wet: 0.22, late: 0.4 });
}
const bell = (at, note, loud = 0.12, pan = 0, bus = effects) =>
  play(bus, at, 1.6, (t) => Math.sin(TAU * hz(note) * t + 1.6 * Math.exp(-t * 7) * Math.sin(TAU * hz(note) * 3.01 * t)) * Math.min(1, t * 900) * Math.exp(-t * 4.2) * loud, { pan, wet: 0.5, late: 0.35 });
/** Wide chords; open: how far the filter opens, from one end to the other. */
function pad(at, notes, length, loud = 0.05, open = [700, 1400]) {
  notes.forEach((note, i) => {
    for (const side of [-1, 1]) {
      const voices = [saw(hz(note) * (1 + side * 0.0031), 0.1 * i), saw(hz(note) * (1 - side * 0.0017), 0.37 * i % 1)];
      const f = filter('low', 0.7);
      play(music, at, length + 0.6, (t) => f(voices[0]() + voices[1](), open[0] + (open[1] - open[0]) * clamp(t / length)) * Math.min(1, t / 0.25) * clamp((length + 0.6 - t) / 0.6) * loud, { pan: side * 0.75, wet: 0.35 });
    }
  });
}

// ---------- Effects ----------
const boom = (at, loud = 0.9, low = 34) => {
  const f = filter('low');
  play(effects, at, 1.8, (t) => (Math.sin(TAU * (low * t + 4.5 * (1 - Math.exp(-t * 16)))) * Math.exp(-t * 2.8) + f(noise(), 240) * Math.exp(-t * 11) * 1.4) * loud, { wet: 0.16 });
};
const rush = (at, length, loud = 0.3, from = 300, to = 3000, peak = 0.6, pan = [0, 0]) => {
  for (const s of [-1, 1]) {
    const f = filter('band', 0.9);
    play(effects, at, length, (t) => {
      const k = t / length;
      const shape = k < peak ? (k / peak) ** 2.2 : (1 - (k - peak) / (1 - peak)) ** 1.8;
      return f(noise(), from * (to / from) ** k) * shape * loud * (1 + s * (pan[0] + (pan[1] - pan[0]) * k));
    }, { pan: s, wet: 0.25 });
  }
};
/** A blade through the air. */
const swing = (at, loud = 1) => {
  rush(at - 0.12, 0.42, 0.75 * loud, 1400, 9000, 0.3, [-0.5, 0.5]);
  [2637, 3951, 5274, 7040].forEach((f, i) => play(effects, at, 1, (t) => Math.sin(TAU * f * (t + 0.003 * t * t)) * Math.min(1, t * 700) * Math.exp(-t * (7 + i * 2)) * 0.05 * loud, { pan: i % 2 ? 0.5 : -0.5, wet: 0.7 }));
};
/** Two blades meet. */
const clang = (at, loud = 1, tone = 1) => {
  const f = filter('high');
  play(effects, at, 0.09, (t) => f(noise(), 3000) * Math.exp(-t * 60) * 0.5 * loud, { wet: 0.5 });
  [743, 1187, 1873, 2749, 3691, 5227, 6803].forEach((p, i) => play(effects, at, 2, (t) => Math.sin(TAU * p * tone * t + 0.4 * Math.sin(TAU * p * 0.51 * t)) * Math.exp(-t * (4 + i * 1.5)) * 0.1 * loud, { pan: (i % 2 ? 1 : -1) * 0.45, wet: 0.7 }));
};
const key = (at, loud = 0.4) => {
  const f = filter('band', 1.2);
  const pitch = 1900 + 700 * noise();
  play(effects, at, 0.05, (t) => f(noise(), pitch) * Math.exp(-t * 150) * loud * 1.5, { pan: noise() * 0.3, wet: 0.12 });
  play(effects, at, 0.07, (t) => Math.sin(TAU * 145 * t) * Math.exp(-t * 70) * loud * 0.7);
};
const click = (at) => {
  key(at, 0.5);
  key(at + 0.075, 0.24);
};
const thock = (at, note = 45, loud = 0.4, pan = 0) => play(effects, at, 0.22, (t) => (Math.sin(TAU * (hz(note) * t + 1.1 * (1 - Math.exp(-t * 60)))) * Math.exp(-t * 22) + noise() * Math.exp(-t * 300) * 0.3) * loud, { pan, wet: 0.2 });
const good = (at, loud = 1) => [77, 84].forEach((n, i) => bell(at + i * 0.09, n, 0.13 * loud, i ? 0.3 : -0.3));
const wipe = (at, loud = 1) => {
  rush(at - 0.05, 0.65, 0.65 * loud, 500, 5200, 0.45, [-0.7, 0.7]);
  boom(at + 0.28, 0.3 * loud, 42);
};

// ---------- Music: D minor, B flat, F, C; a bar each. It ends at home, in F. ----------
const CHORDS = [
  { root: 38, notes: [57, 60, 64, 65] },
  { root: 34, notes: [57, 58, 62, 65] },
  { root: 41, notes: [55, 57, 60, 65] },
  { root: 36, notes: [55, 60, 62, 64] },
];
const ARP = [0, 2, 1, 3, 2, 0, 3, 1];
// How much is playing: [from, drums, bass, notes, brightness]
const PARTS = [
  [6, 0.35, 0, 0.5, 0.35],
  [8, 0, 0, 0, 0.3],
  [9, 1, 0.8, 0.6, 0.45],
  [12, 1, 1, 0.85, 0.65],
  [14, 1, 1, 1, 1],
  [16, 0.8, 0.9, 0.6, 0.45],
  [19, 0, 0, 0, 0.2], // The build fails. Only the requests go on.
  [21, 1, 1, 1, 0.95],
  [24, 1, 1, 0.8, 0.7],
  [27.5, 1, 1, 1, 0.95],
  [30, 0.6, 0.7, 0.7, 0.55],
  [33, 1, 1, 1, 0.85],
  [38, 0, 0, 0.6, 0.6],
  [40, 1, 1, 1, 0.85],
  [43, 1, 1, 1, 1.05],
  [46, 1, 1, 1, 1.25],
  [49, 0.7, 0.8, 0.8, 0.8],
  [52, 0, 0, 0.55, 0.7],
  [54.5, 0, 0, 0, 0],
];
const part = (t) => PARTS.findLast((p) => t >= p[0] - 1e-6);
for (let step = 6 * 8; step < 54.5 * 8; step++) {
  const t = step / 8;
  const [, beat, low, notes, bright] = part(t);
  const chord = CHORDS[Math.floor(t / 2) % 4];
  const s = step % 16;
  if (s === 0 && !(t >= 19 && t < 21) && t !== 8) pad(t, chord.notes, 2, 0.026 + 0.014 * notes, [700 + 1200 * bright, 1000 + 2400 * bright]);
  if (beat >= 0.6 && s % 4 === 0) kick(t, 0.7 * beat);
  if (beat >= 1 && s === 14) kick(t, 0.4);
  if (beat >= 0.6 && s % 8 === 4) clap(t, 0.5 * beat);
  if (beat >= 1 && [3, 11].includes(s)) rim(t, 0.2);
  // The requests: a small steady tick that never stops, not even while a build fails.
  if (beat || (t >= 19 && t < 21)) hat(t + (s % 2 ? 0.012 : 0), (s % 4 === 2 ? 0.42 : 0.2) * (beat ? 1 : 0.8), s % 4 === 2 ? 0.09 : 0.035, s % 2 ? -0.3 : 0.25);
  if (low && [0, 3, 6, 8, 11, 14].includes(s)) bass(t, chord.root - (chord.root > 40 ? 12 : 0) + (s === 14 ? 12 : 0), 0.3, 0.2 * low, 0.6 + bright * 0.6);
  if (notes && (notes >= 0.8 ? s % 8 !== 4 : [0, 3, 6, 10, 13].includes(s))) pluck(t, chord.notes[ARP[(s + Math.floor(t / 2) * 3) % 8]] + (s % 5 === 3 ? 24 : 12), 0.115 * notes, s % 2 ? 0.6 : -0.6, bright * 1.35);
}

// ---------- 0 to 8 s: the hook and the name ----------
T.hook.words.forEach((at, i) => {
  boom(at + 0.01, 0.42 + i * 0.1, 40 + i * 3);
  key(at + 0.01, 0.6);
});
play(effects, T.hook.dot, 0.3, (t) => Math.tanh(3 * Math.sin(TAU * 92 * t)) * Math.exp(-t * 12) * 0.3, { wet: 0.3 });
swing(T.hook.crack, 1.2);
rush(T.hook.slash, 0.7, 0.6, 2600, 180, 0.25);
boom(T.hook.slash + 0.12, 0.9, 32);
play(music, 2.3, 2.3, (t) => (Math.sin(TAU * hz(53) * t) + 0.7 * Math.sin(TAU * hz(60) * t) + 0.4 * Math.sin(TAU * hz(69) * t)) * Math.min(1, t / 0.7) * clamp((2.3 - t) / 0.8) * 0.05, { wet: 0.6 });
good(T.hook.green, 1.25);
rush(T.reveal.gather - 0.05, 0.6, 0.5, 300, 5000, 0.92);
for (const [tile, swords, name] of [[T.reveal.tile, T.reveal.swords, T.reveal.name], [T.end.from - 0.05, T.end.swords, T.end.name]]) {
  boom(tile, 0.7, 38);
  swords.forEach((at) => rush(at - 0.3, 0.34, 0.5, 900, 9000, 0.9));
  clang(swords[0], 0.55, 0.92);
  clang(swords[1], 1.1);
  boom(swords[1], 1, 33);
  rush(name - 0.05, 0.6, 0.28, 900, 4500, 0.4);
}
pad(T.reveal.swords[1], [50, 57, 60, 64, 65], 2.6, 0.05, [500, 2000]);
[69, 72, 76, 77].forEach((n, i) => bell(T.reveal.line + i * 0.125, n, 0.07, i / 3 - 0.5));
rush(T.reveal.out, 0.5, 0.35, 4200, 500, 0.5);

// ---------- 8 to 16 s: push ----------
T.push.type.forEach((at) => key(at, 0.65));
key(T.push.enter - 0.02, 1);
boom(T.push.enter, 0.75, 36);
rush(T.push.enter + 0.02, 0.8, 0.5, 260, 3600, 0.5);
[9.85, 10.05, 10.25, 10.5, 10.95, 11.25, 11.75, 12.0, 12.25, 12.5, 13.25].forEach((at, i) => bell(at, 89 + (i % 3) * 3, 0.022, 0.5));
good(T.push.ready, 1.2);
wipe(T.push.live);
thock(T.push.live + 0.45, 57, 0.3, 0.4);
thock(T.push.live + 0.62, 62, 0.25, 0.2);

// ---------- 16 to 24 s: a bad one ----------
rush(T.fail.split, 0.7, 0.4, 3000, 500, 0.4, [0.6, -0.4]);
play(effects, T.fail.error, 0.9, (t) => (Math.tanh(4 * Math.sin(TAU * 73 * t)) * 0.5 + Math.tanh(3 * Math.sin(TAU * 77.5 * t)) * 0.5) * Math.exp(-t * 5) * 0.42, { wet: 0.4, pan: 0.3 });
boom(T.fail.error, 0.7, 30);
play(music, T.fail.error, 1.6, (t) => (Math.sin(TAU * hz(38) * t) + 0.5 * Math.sin(TAU * hz(39) * t)) * Math.min(1, t * 5) * clamp((1.6 - t) / 0.3) * 0.13, { wet: 0.3 });
rush(T.fail.slash - 0.5, 0.5, 0.35, 400, 6000, 0.95);
swing(T.fail.slash, 1.3);
rush(T.fail.slash + 0.08, 0.7, 0.55, 2400, 160, 0.3, [0.4, 0.2]);
boom(T.fail.stays, 0.95, 36);
good(T.fail.stays + 0.02, 1.2);

// ---------- 24 to 30 s: back ----------
swing(T.back.from, 1.4);
rush(T.back.from + 0.08, 0.6, 0.6, 2400, 240, 0.35);
boom(T.back.from + 0.3, 0.6, 40);
click(T.back.open);
thock(T.back.open + 0.05, 52, 0.25, 0.3);
click(T.back.confirm);
// Time runs backwards.
rush(T.back.live - 0.75, 0.78, 0.6, 5000, 420, 0.94);
for (let i = 0; i < 7; i++) key(T.back.live - 0.6 + 0.58 * (i / 7) ** 0.7, 0.28);
good(T.back.live + 0.05, 1.3);
thock(T.back.live + 0.12, 50, 0.4, 0.2);

// ---------- 30 to 38 s: previews ----------
wipe(T.previews.from);
good(T.previews.ready, 0.9);
click(T.previews.click);
T.previews.windows.forEach((at, i) => {
  rush(at - 0.1, 0.45, 0.35, 500, 3600, 0.5, [i * 0.5 - 0.5, i * 0.5 - 0.5]);
  thock(at + 0.24, 50 + i * 5, 0.45, i * 0.6 - 0.6);
  bell(at + 0.26, 77 + [0, 3, 7][i], 0.08, i * 0.6 - 0.6);
});
rush(T.previews.merge, 0.6, 0.45, 3200, 400, 0.6, [-0.4, -0.6]);
thock(T.previews.gone, 45, 0.5, -0.5);
good(T.previews.gone + 0.02, 1.1);

// ---------- 38 to 49 s: watch ----------
wipe(T.hero.from, 0.9);
boom(T.hero.line, 0.6, 36);
rush(T.hero.dive - 0.3, 0.9, 0.7, 260, 7000, 0.85);
wipe(T.logs.from + 0.1, 1.1);
T.logs.search.forEach((at) => key(at, 0.5));
rush(T.logs.filter - 0.05, 0.5, 0.4, 5000, 700, 0.3);
[0, 1, 2].forEach((i) => thock(T.logs.filter + 0.14 + i * 0.07, 57 - i * 3, 0.28, 0.3));
wipe(T.metrics.from);
play(effects, T.metrics.draw, 2.2, (t) => Math.sin(TAU * (220 * t + 60 * Math.sin(t * 1.4) * t)) * Math.min(1, t * 3) * clamp((2.2 - t) / 0.8) * 0.025, { wet: 0.5 });
wipe(T.visitors.from);
[46.5, 47, 47.5, 48, 48.5].forEach((at, i) => bell(at, [77, 79, 81, 84, 86][i], 0.09, 0.45));

// ---------- 49 to 62 s: the server and the end ----------
wipe(T.server.from);
T.server.slots.forEach((at, i) => thock(at + 0.2, 45 + [0, 3, 7, 12, 10, 7, 12, 15, 19][i], 0.5, (i % 3) * 0.5 - 0.5));
boom(T.server.yours, 1.1, 32);
clap(T.server.yours, 0.4);
[65, 69, 72, 77, 81].forEach((n, i) => bell(T.server.yours + i * 0.125, n, 0.08, i / 2.5 - 0.8));
rush(T.server.out - 0.35, 0.85, 0.65, 300, 6500, 0.9);
const last = T.length - T.end.swords[1];
pad(T.end.swords[1], [41, 53, 57, 60, 64, 67], last - 1.4, 0.05, [600, 2600]);
play(music, T.end.swords[1], last, (t) => Math.sin(TAU * hz(29) * t) * Math.min(1, t * 80) * Math.exp(-t * 0.55) * 0.4);
[72, 76, 79, 84, 81, 88].forEach((n, i) => bell(T.end.line + i * 0.125, n, 0.075, i % 2 ? 0.5 : -0.5));
thock(T.end.button + 0.1, 53, 0.4);
good(T.end.button + 0.12, 1);
[77, 84, 89].forEach((n, i) => bell(59.25 + i * 0.25, n, 0.05, i / 2 - 0.5));

// ---------- Echo and reverb ----------
{
  const line = [0, 1].map(() => new Float32Array(Math.round(0.375 * RATE)));
  const soft = [filter('low'), filter('low')];
  for (let i = 0, at = 0; i < size; i++, at = (at + 1) % line[0].length) {
    const [l, r] = [line[0][at], line[1][at]];
    line[0][at] = echo[0][i] + soft[0](r, 3200) * 0.42;
    line[1][at] = echo[1][i] + soft[1](l, 3200) * 0.42;
    music[0][i] += l * 0.55;
    music[1][i] += r * 0.55;
    hall[0][i] += l * 0.15;
    hall[1][i] += r * 0.15;
  }
}
const room = stereo();
[0, 1].forEach((s) => {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((n) => ({ line: new Float32Array(Math.round((n + s * 23) * 1.0884 * 1.25)), at: 0, dull: 0 }));
  const passes = [556, 441, 341, 225].map((n) => ({ line: new Float32Array(Math.round((n + s * 23) * 1.0884)), at: 0 }));
  const cut = filter('high');
  for (let i = 0; i < size; i++) {
    const input = cut(hall[s][i], 180) * 0.05;
    let sum = 0;
    for (const c of combs) {
      const v = c.line[c.at];
      c.dull = v * 0.72 + c.dull * 0.28;
      c.line[c.at] = input + c.dull * 0.86;
      c.at = (c.at + 1) % c.line.length;
      sum += v;
    }
    for (const a of passes) {
      const v = a.line[a.at];
      a.line[a.at] = sum + v * 0.5;
      a.at = (a.at + 1) % a.line.length;
      sum = v - sum;
    }
    room[s][i] = sum;
  }
});

// ---------- Mix ----------
const out = [0, 1].map((s) => {
  const rumble = filter('high');
  return Float32Array.from({ length: size }, (_, i) => {
    const v = drums[s][i] * 0.8 + music[s][i] * duck[i] * 1.15 + effects[s][i] * 0.62 + room[s][i] * 1.1;
    return Math.tanh(rumble(v, 28) * 0.95);
  });
});
const peak = out.reduce((most, side) => side.reduce((m, v) => Math.max(m, Math.abs(v)), most), 0);
const file = Buffer.alloc(44 + size * 4);
file.write('RIFF', 0);
file.writeUInt32LE(36 + size * 4, 4);
file.write('WAVEfmt ', 8);
[[16, 4], [1, 2], [2, 2], [RATE, 4], [RATE * 4, 4], [4, 2], [16, 2]].reduce((at, [value, bytes]) => file.writeUIntLE(value, at, bytes), 16);
file.write('data', 36);
file.writeUInt32LE(size * 4, 40);
for (let i = 0; i < size; i++) {
  const left = (size - i) / RATE;
  const gain = Math.min(1, left / 0.9) * (0.89 / peak) * 32767;
  file.writeInt16LE(Math.round(out[0][i] * gain), 44 + i * 4);
  file.writeInt16LE(Math.round(out[1][i] * gain), 46 + i * 4);
}
writeFileSync(process.argv[2] ?? 'sound.wav', file);
