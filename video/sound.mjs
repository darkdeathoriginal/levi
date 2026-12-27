// The music and every sound, made from sine waves and noise. Run alone to get only the sound: node video/sound.mjs out.wav
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import './cues.js';

const RATE = 48_000;
const C = globalThis.CUES;
const TAU = Math.PI * 2;
const hz = (note) => 440 * 2 ** ((note - 69) / 12);

export function sound() {
  const size = Math.ceil(C.length * RATE);
  const bus = () => [new Float32Array(size), new Float32Array(size)];
  const dry = bus(); // Drums and effects.
  const music = bus(); // Gives way to the kick.
  const room = new Float32Array(size); // What goes into the reverb.
  const duck = new Float32Array(size).fill(1);
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5) - 1;

  /** Adds `voice(seconds since the start, sample)` to a bus. pan: -1 is left, 1 is right. */
  function play(out, at, length, voice, { pan = 0, wet = 0 } = {}) {
    const start = Math.round(at * RATE);
    const [l, r] = [Math.cos(((pan + 1) * Math.PI) / 4), Math.sin(((pan + 1) * Math.PI) / 4)];
    for (let i = 0; i < length * RATE && start + i < size; i++) {
      const v = voice(i / RATE, i) * Math.min(1, (length - i / RATE) * 200);
      out[0][start + i] += v * l;
      out[1][start + i] += v * r;
      room[start + i] += v * wet;
    }
  }
  /** Noise through a filter whose middle can move. */
  function hiss(from, to, length, narrow, shape) {
    let [low, band] = [0, 0];
    return (t) => {
      const f = 2 * Math.sin((Math.PI * Math.min(9000, from * (to / from) ** (t / length))) / RATE);
      low += f * band;
      band += f * (noise() - low - narrow * band);
      return band * shape(t);
    };
  }

  // ---------- Instruments ----------
  function kick(at, loud = 0.7) {
    play(dry, at, 0.4, (t) => Math.sin(TAU * (48 * t + 7.5 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 9) * loud);
    const start = Math.round(at * RATE);
    for (let i = 0; i < 0.3 * RATE && start + i < size; i++) duck[start + i] = Math.min(duck[start + i], 0.3 + 0.7 * (i / (0.3 * RATE)) ** 1.5);
  }
  const hat = (at, loud = 0.09, pan = 0.25) => play(dry, at, 0.09, hiss(8500, 8500, 1, 0.6, (t) => Math.exp(-t * 70) * loud * 3.6), { pan });
  const clap = (at, loud = 0.3) => play(dry, at, 0.25, hiss(1700, 1500, 0.25, 0.7, (t) => (Math.exp(-t * 26) + (t < 0.024 ? Math.exp(-(t % 0.012) * 300) : 0)) * loud), { wet: 0.35 });
  const bass = (at, note, length, loud = 0.2) => {
    let low = 0;
    play(music, at, length, (t) => {
      const p = hz(note) * t;
      const raw = 2 * (p % 1) - 1;
      low += (raw - low) * (0.018 + 0.05 * Math.exp(-t * 14));
      return (low * 0.9 + Math.sin(TAU * p) * 0.7) * Math.min(1, t * 200) * Math.exp(-t * 1.6) * loud;
    });
  };
  const pluck = (at, note, loud = 0.1, pan = 0) =>
    play(music, at, 0.7, (t) => {
      const p = TAU * hz(note) * t;
      return (Math.sin(p) + 0.45 * Math.sin(2 * p) * Math.exp(-t * 12) + 0.25 * Math.sin(3 * p) * Math.exp(-t * 22)) * Math.min(1, t * 600) * Math.exp(-t * 7) * loud * 1.7;
    }, { pan, wet: 0.4 });
  const pad = (at, notes, length, loud = 0.03) =>
    notes.forEach((note, i) => {
      for (const side of [-1, 1]) {
        const f = hz(note) * (1 + side * 0.0025);
        play(music, at, length + 0.5, (t) => {
          const p = TAU * f * t;
          return (Math.sin(p) + 0.4 * Math.sin(2 * p) + 0.18 * Math.sin(3 * p)) * Math.min(1, t / 0.35) * Math.min(1, (length + 0.5 - t) / 0.5) * loud;
        }, { pan: side * (0.4 + i * 0.12), wet: 0.3 });
      }
    });
  const key = (at, loud = 0.35) => {
    play(dry, at, 0.05, hiss(2600, 1500, 0.05, 0.5, (t) => Math.exp(-t * 130) * loud), { wet: 0.15, pan: noise() * 0.3 });
    play(dry, at, 0.06, (t) => Math.sin(TAU * 170 * t) * Math.exp(-t * 80) * loud * 0.6);
  };
  const blip = (at, note, loud = 0.12, pan = 0) => play(dry, at, 0.35, (t) => Math.sin(TAU * hz(note) * t) * Math.min(1, t * 800) * Math.exp(-t * 13) * loud * 1.4, { pan, wet: 0.4 });
  /** A blade: a short rush of air, then metal that rings. */
  function blade(at, loud = 1, tone = 1) {
    play(dry, at - 0.06, 0.32, hiss(1200, 8000, 0.25, 0.35, (t) => Math.sin(Math.PI * Math.min(1, t / 0.32)) ** 2 * 0.55 * loud), { wet: 0.3, pan: -0.2 });
    [2093, 3117, 4402, 5391, 7220].forEach((f, i) =>
      play(dry, at, 1.1, (t) => Math.sin(TAU * f * tone * (t + 0.004 * t * t)) * Math.min(1, t * 900) * Math.exp(-t * (5 + i * 2.2)) * 0.1 * loud * (1 - i * 0.12), { pan: (i % 2 ? 1 : -1) * 0.35, wet: 0.5 }),
    );
  }
  /** Two blades meet. */
  function clang(at, loud = 1, tone = 1) {
    play(dry, at, 0.08, hiss(5000, 2500, 0.08, 0.4, (t) => Math.exp(-t * 60) * 0.5 * loud), { wet: 0.4 });
    [811, 1307, 1988, 2741, 3803, 5203].forEach((f, i) => play(dry, at, 1.3, (t) => Math.sin(TAU * f * tone * t) * Math.exp(-t * (6 + i * 1.8)) * 0.11 * loud, { pan: (i % 2 ? 1 : -1) * 0.3, wet: 0.5 }));
  }
  const rush = (at, length, loud = 0.25, from = 300, to = 2400) => play(dry, at, length, hiss(from, to, length, 0.5, (t) => Math.sin(Math.PI * (t / length) ** 0.7) ** 2 * loud), { wet: 0.25 });
  const thud = (at, loud = 0.9) => {
    play(dry, at, 1.1, (t) => Math.sin(TAU * (38 * t + 5 * (1 - Math.exp(-t * 18)))) * Math.exp(-t * 4) * loud, { wet: 0.1 });
    play(dry, at, 0.3, hiss(500, 160, 0.3, 0.8, (t) => Math.exp(-t * 14) * loud * 0.5), { wet: 0.4 });
  };

  /** A bubble: a note that jumps up as it bursts. */
  const bubble = (at, note, loud = 0.2, pan = 0) =>
    play(dry, at, 0.2, (t) => Math.sin(TAU * hz(note) * (t + 0.035 * (1 - Math.cos(Math.min(1, t / 0.09) * Math.PI)))) * Math.min(1, t * 700) * Math.exp(-t * 19) * loud, { pan, wet: 0.25 });
  /** A spring that wobbles until it is still. */
  const boing = (at, note, loud = 0.16, pan = 0) =>
    play(dry, at, 0.6, (t) => Math.sin(TAU * hz(note) * t + 5 * Math.exp(-t * 5) * Math.sin(TAU * 13 * t)) * Math.min(1, t * 500) * Math.exp(-t * 7.5) * loud, { pan, wet: 0.3 });
  /** Something falls into water. */
  function splash(at, loud = 1) {
    thud(at, 0.75 * loud);
    play(dry, at, 0.8, hiss(3800, 500, 0.8, 0.45, (t) => Math.min(1, t * 60) * Math.exp(-t * 5.5) * 0.4 * loud), { wet: 0.45 });
    for (let i = 0; i < 9; i++) bubble(at + 0.06 + i * 0.055 + 0.02 * noise(), 66 + ((i * 7) % 19), 0.13 * loud, noise() * 0.7);
  }
  /** Liquid runs over the picture. */
  const wash = (at, loud = 1) => {
    rush(at - 0.42, 0.75, 0.42 * loud, 260, 3200);
    for (let i = 0; i < 5; i++) bubble(at - 0.2 + i * 0.07, 62 + ((i * 5) % 14), 0.09 * loud, i / 3 - 0.7);
  };

  // ---------- Music: A minor, F, C, G, one bar each ----------
  const CHORDS = [
    { bass: 33, notes: [57, 60, 64, 71] },
    { bass: 29, notes: [57, 60, 64, 65] },
    { bass: 36, notes: [55, 60, 64, 67] },
    { bass: 31, notes: [55, 59, 62, 69] },
  ];
  const quiet = [[C.failCut - 0.51, C.failCut + 0.24], [C.answer - 0.41, C.answer - 0.15]];
  const silent = (t) => quiet.some(([from, to]) => t >= from && t < to);
  play(music, 0, 3.2, (t) => (Math.sin(TAU * hz(33) * t) + 0.5 * Math.sin(TAU * hz(45) * t)) * Math.min(1, t / 1.5) * Math.min(1, (3.2 - t) / 0.3) * 0.08, { wet: 0.2 });
  for (let step16 = 4.25 * 8; step16 < 39 * 8; step16++) {
    const t = step16 / 8;
    const step = step16 % 16;
    const bar = Math.floor(t / 2);
    const { bass: root, notes } = CHORDS[bar % 4];
    // Quieter while versions wait and while branches grow, full elsewhere.
    const calm = (t >= 15 && t < 18) || (t >= 21.5 && t < 24.5);
    const full = !calm && t >= 7 && t < 36;
    if (step === 0 || step16 === 34) pad(t, notes, Math.min(2 - (step / 8), 39 - t), full ? 0.032 : 0.028);
    if (silent(t)) continue;
    if (calm ? [0, 6, 8].includes(step) : step % 4 === 0) kick(t);
    if (full && step === 15) kick(t, 0.4);
    if (step % 8 === 4 && t >= 6) clap(t, full ? 0.32 : 0.2);
    // A shaker that swings a little.
    if (t >= 6.5) hat(t + (step % 2 ? 0.016 : 0), [0.05, 0.05, 0.13, 0.06][step % 4] * (calm ? 0.7 : 1), step % 2 ? -0.35 : 0.3);
    if ((calm ? [0, 6, 11] : [0, 3, 6, 8, 11, 14]).includes(step)) bass(t, root + ([6, 14].includes(step) ? 12 : 0), 0.26, 0.24);
    if (t >= 6.5 && (full ? [0, 2, 3, 5, 6, 8, 10, 11, 13, 14] : [0, 3, 6, 10, 12]).includes(step)) {
      pluck(t, notes[[0, 2, 1, 3, 2, 1, 3, 0][(step * 3 + bar) % 8]] + 12 + (step % 5 === 3 ? 12 : 0), 0.085, step % 4 < 2 ? -0.45 : 0.45);
    }
    if (full && t >= 28 && [2, 7, 10].includes(step)) for (const note of notes.slice(1)) pluck(t, note, 0.045, 0.2);
  }

  // ---------- What happens in the picture ----------
  boing(0.12, 57, 0.12);
  C.type.forEach((at, i) => {
    key(at, 0.3);
    bubble(at, 69 + [0, 3, 7, 10, 12, 15, 19, 24][i], 0.14, i / 5 - 0.7);
  });
  key(C.enter, 0.7);
  boing(C.enter, 52, 0.2);
  rush(C.enter, 0.55, 0.35, 400, 4200);
  play(dry, 2.55, 0.45, (t) => Math.sin(TAU * (900 * t - 780 * t * t)) * Math.min(1, t * 20) * 0.09, { wet: 0.3 });
  splash(C.splash);
  for (const [pair, tile, name, dotAt] of [[C.swords, C.tile, C.name, C.dot], [C.endSwords, C.endTile, C.endName, C.endDot]]) {
    pair.forEach((at) => rush(at - 0.4, 0.42, 0.34, 500, 6000));
    clang(pair[0], 0.6, 0.94);
    clang(pair[1], 1.15);
    thud(pair[1], 0.85);
    boing(tile + 0.12, 45, 0.24);
    rush(tile, 0.5, 0.22, 3000, 400);
    for (let i = 0; i < 4; i++) bubble(name + 0.04 + i * 0.07, 64 + [0, 3, 7, 10][i], 0.2, i * 0.25 - 0.3);
    [0, 0.3, 0.6].forEach((after, i) => boing(dotAt + after, 81 + i * 3, 0.17 / (i + 1), 0.35));
  }
  bubble(C.hop, 76, 0.24);
  // The camera flies on, the ball lands.
  C.stations.forEach((at, i) => {
    rush(at - 0.5, 0.65, 0.4, 350, 3800);
    boing(at, [57, 60, 52, 64, 69][i], 0.24, 0.3);
    thud(at, 0.4);
  });
  for (let i = 0; i < 12; i++) bubble(7.35 + i * 0.075, 67 + i, 0.09, 0.4);
  blade(C.chosen, 0.35, 1.3);
  [76, 81, 88].forEach((note, i) => blip(C.chosen + i * 0.06, note, 0.12, 0.3));
  C.cubes.forEach((at, i) => {
    play(dry, at, 0.16, (t) => Math.sin(TAU * hz(50 + [0, 3, 7, 10][i % 4] + 5 * Math.floor(i / 4)) * t) * Math.exp(-t * 26) * 0.32, { wet: 0.2, pan: 0.3 });
    play(dry, at, 0.05, hiss(1400, 900, 0.05, 0.6, (t) => Math.exp(-t * 90) * 0.4), { pan: 0.3 });
  });
  [0, 1, 2].forEach((i) => blip(12.0 + i * 0.13, 93, 0.09 - i * 0.02, 0.3));
  thud(C.answer, 0.6);
  boing(C.answer, 60, 0.24, 0.3);
  [76, 81, 85, 88].forEach((note, i) => blip(C.answer + i * 0.05, note, 0.13, 0.3));
  [72, 76, 79, 84].forEach((note, i) => bubble(C.stations[4] + 0.28 + i * 0.08, note, 0.16, 0.2 + i * 0.15));
  [C.swap, C.tree, ...C.topics, ...C.words.slice(0, 2)].forEach((at) => wash(at));
  wash(C.words[2] + 0.1);

  boing(15.05, 57, 0.16, 0.5);
  boing(C.second, 53, 0.18, 0.5);
  C.pings.forEach((at) => blip(at, 84, 0.1, 0.3));
  bubble(C.pings[0] + 0.32, 62, 0.16, 0.3);
  [88, 93].forEach((note, i) => blip(C.pings[1] + 0.32 + i * 0.07, note, 0.14, 0.4));
  rush(C.switch - 0.2, 0.55, 0.45, 400, 4200);
  thud(C.switch + 0.1, 0.6);
  boing(C.switch + 0.1, 48, 0.28, 0.3);
  boing(C.third, 55, 0.18, 0.5);
  blip(C.third + 0.55, 84, 0.1, 0.4);
  play(dry, C.fail, 0.5, (t) => Math.sign(Math.sin(TAU * 98 * t)) * Math.exp(-t * 7) * 0.15 + Math.sin(TAU * 104 * t) * Math.exp(-t * 6) * 0.2, { wet: 0.3, pan: 0.2 });
  blade(C.failCut, 1, 1.1);
  splash(C.failCut + 0.1, 0.55);

  C.cards.forEach((at, i) => {
    rush(at - 0.5, 0.5, 0.16, 600, 2600);
    boing(at, 64 + i * 4, 0.2, i * 0.4 - 0.4);
    blip(at + 0.6, 88 + i * 2, 0.1, i * 0.4 - 0.2);
  });
  bubble(C.merge, 69, 0.24);
  thud(C.merge + 0.34, 0.35);
  rush(C.pan, 0.9, 0.42, 300, 3600);
  boing(25.6, 57, 0.22);
  // The wheel turns back: clicks that slow down.
  for (let i = 0; i < 9; i++) key(C.rollback + 0.03 + 0.5 * (i / 9) ** 1.5, 0.3);
  rush(C.rollback - 0.05, 0.6, 0.45, 4200, 350);
  boing(C.rollback + 0.5, 60, 0.24);
  [76, 81, 88].forEach((note, i) => blip(C.rollback + 0.5 + i * 0.06, note, 0.12));

  bubble(C.topics[0] + 0.35, 60, 0.2, 0.2);
  [0.75, 1.1, 1.45].forEach((after, i) => blip(C.topics[0] + after, 85 + i * 3, 0.08, 0.3));
  boing(C.topics[1] + 0.1, 64, 0.18, 0.3);
  for (let i = 0; i < 24; i++) bubble(C.topics[2] - 0.05 + i * 0.042, 60 + ((i * 5) % 24) + i / 3, 0.075, 0.2 + 0.6 * noise());
  for (let i = 0; i < 4; i++) [93, 88].forEach((note, k) => blip(C.alerts[0] + i * 0.14 + k * 0.07, note, 0.12 - i * 0.025, 0.3));
  boing(C.alerts[0], 50, 0.2, -0.3);
  [76, 81, 85, 88].forEach((note, i) => blip(C.alerts[1] + i * 0.06, note, 0.15));
  boing(C.alerts[1], 57, 0.2, -0.3);

  C.words.forEach((at, i) => {
    thud(at, 0.8);
    clap(at, 0.4);
    if (i === 0) rush(at - 0.3, 0.55, 0.6, 500, 7000);
    if (i === 1) for (let k = 0; k < 8; k++) key(at - 0.02 + k * 0.035, 0.42);
    if (i === 2) {
      rush(at + 0.06, 0.62, 0.7, 7000, 600);
      [93, 97, 100].forEach((note, k) => blip(at + 0.64 + k * 0.05, note, 0.1, 0.4));
    }
  });
  C.slashes.forEach((at, i) => blade(at, 1.2, 1 + i * 0.12));
  thud(C.apart, 0.9);
  rush(C.apart, 0.5, 0.4);

  // The last chord, in major: everything is clean.
  kick(C.endTile);
  const last = C.length - C.endTile;
  play(music, C.endTile, last, (t) => Math.sin(TAU * hz(36) * t) * Math.min(1, t * 60) * Math.exp(-t * 0.7) * 0.28);
  pad(C.endTile, [48, 55, 60, 64, 67, 74], last - 0.6, 0.036);
  [72, 76, 79, 83, 86, 91, 88, 84].forEach((note, i) => pluck(C.endDot + i * 0.125, note, 0.1, i % 2 ? 0.5 : -0.5));
  for (let i = 0; i < 13; i++) key(C.endDot + 1.1 + i * 0.054, 0.16);
  [84, 91, 96].forEach((note, i) => pluck(C.endDot + 2 + i * 0.125, note, 0.09, i / 2 - 0.5));

  // ---------- Reverb: echoes of different lengths that feed themselves ----------
  const wet = bus();
  [
    [0.0297, 0.0371, 0.0411, 0.0533],
    [0.0313, 0.0359, 0.0437, 0.0557],
  ].forEach((times, side) => {
    for (const time of times) {
      const line = new Float32Array(Math.round(time * RATE));
      let [at, dull] = [0, 0];
      for (let i = 0; i < size; i++) {
        const v = line[at];
        dull += (v - dull) * 0.45;
        line[at] = room[i] + dull * 0.82;
        wet[side][i] += v * 0.22;
        at = (at + 1) % line.length;
      }
    }
  });

  // ---------- Mix ----------
  const left = new Float32Array(size);
  const right = new Float32Array(size);
  let peak = 0;
  [left, right].forEach((out, s) => {
    for (let i = 0; i < size; i++) {
      out[i] = Math.tanh((dry[s][i] + music[s][i] * duck[i] * 1.25 + wet[s][i]) * 1.15);
      peak = Math.max(peak, Math.abs(out[i]));
    }
  });
  const file = Buffer.alloc(44 + size * 4);
  file.write('RIFF', 0);
  file.writeUInt32LE(36 + size * 4, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(2, 22);
  file.writeUInt32LE(RATE, 24);
  file.writeUInt32LE(RATE * 4, 28);
  file.writeUInt16LE(4, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36);
  file.writeUInt32LE(size * 4, 40);
  for (let i = 0; i < size; i++) {
    const fade = Math.min(1, (size - i) / RATE / 0.6) * (0.74 / peak);
    file.writeInt16LE(Math.round(left[i] * fade * 32767), 44 + i * 4);
    file.writeInt16LE(Math.round(right[i] * fade * 32767), 46 + i * 4);
  }
  return file;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync(process.argv[2], sound());
