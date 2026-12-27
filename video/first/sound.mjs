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

  // ---------- Music: A minor, F, C, G, one bar each ----------
  const CHORDS = [
    { bass: 33, notes: [57, 60, 64, 71] },
    { bass: 29, notes: [57, 60, 64, 65] },
    { bass: 36, notes: [55, 60, 64, 67] },
    { bass: 31, notes: [55, 59, 62, 69] },
  ];
  const quiet = [...C.cuts.map((cut) => [cut.slash - 0.01, cut.apart - 0.01]), [C.fail - 0.01, C.failCut - 0.01]];
  const silent = (t) => quiet.some(([from, to]) => t >= from && t < to);
  play(music, 0, 3.4, (t) => (Math.sin(TAU * hz(33) * t) + 0.4 * Math.sin(TAU * hz(40) * t)) * Math.min(1, t / 1.5) * Math.min(1, (3.4 - t) / 0.4) * 0.07, { wet: 0.2 });
  for (let bar = 2; bar < 20; bar++) {
    const at = bar * 2;
    const { bass: root, notes } = CHORDS[bar % 4];
    const calm = at >= 24 && at < 28;
    const full = (at >= 14 && at < 24) || at >= 30;
    pad(at, notes, Math.min(2, 39.25 - at), full ? 0.034 : 0.028);
    for (let step = 0; step < 16; step++) {
      const t = at + step / 8;
      if (t >= 39.24 || silent(t)) continue;
      if (step % 4 === 0 && !(calm && step % 8)) kick(t);
      if (step % 8 === 4 && at >= 8 && !calm) clap(t, full ? 0.3 : 0.18);
      if (step % 4 === 2 && at >= 6) hat(t, 0.12);
      if (full && step % 2) hat(t, 0.045, -0.3);
      if ([0, 3, 6, 10, 12].includes(step)) bass(t, root + (step === 10 ? 12 : 0), 0.34);
      if (at >= 6 && (step % 2 === 0 || (full && step % 8 === 7))) {
        const order = [0, 2, 1, 3, 2, 0, 3, 1];
        pluck(t, notes[order[(step >> 1) % 8]] + 12 + (full && step % 4 === 2 ? 12 : 0), full ? 0.085 : 0.075, step % 4 ? 0.4 : -0.4);
      }
    }
  }

  // ---------- What happens in the picture ----------
  C.type.forEach((at) => key(at));
  key(C.enter, 0.7);
  C.cuts.forEach((cut, i) => {
    blade(cut.slash, i ? 0.8 : 1.1, 1 + (i % 3) * 0.06);
    if (cut.second) blade(cut.second, 1.1, 1.12);
    thud(cut.apart, i ? 0.6 : 0.9);
    rush(cut.apart, 0.6, 0.22);
  });
  for (const pair of [C.swords, C.endSwords]) {
    rush(pair[0] - 0.25, 0.3, 0.3, 500, 5000);
    clang(pair[0], 0.6, 0.94);
    clang(pair[1], 1.1);
    thud(pair[1], 0.8);
  }
  C.log.forEach((at, i) => blip(at, i > 10 ? 88 : 81, 0.035, 0.5));
  C.states.forEach(([, at], i) => blip(at, [69, 72, 76, 81][i], 0.12, -0.3));
  [81, 85, 88].forEach((note, i) => blip(C.states[3][1] + i * 0.07, note, 0.11));
  rush(C.browser - 0.1, 0.6, 0.2);
  C.pings.forEach((at) => blip(at, 84, 0.09, 0.4));
  blip(C.pings[0] + 0.45, 74, 0.08, 0.4);
  [88, 93].forEach((note, i) => blip(C.pings[1] + 0.45 + i * 0.08, note, 0.11, 0.4));
  rush(C.switch - 0.15, 0.5, 0.3, 400, 3500);
  blip(C.switch + 0.3, 81, 0.14, 0.4);
  blip(C.failPing, 84, 0.09, 0.4);
  play(dry, C.fail, 0.5, (t) => Math.sign(Math.sin(TAU * 98 * t)) * Math.exp(-t * 7) * 0.13 + Math.sin(TAU * 104 * t) * Math.exp(-t * 6) * 0.16, { wet: 0.3, pan: 0.2 });
  blade(C.failCut, 0.7, 1.2);
  C.cards.forEach((at, i) => {
    blip(at, 76 + i * 3, 0.1, -0.3 + i * 0.3);
    blip(at + 0.75, 88 + i * 3, 0.07, -0.3 + i * 0.3);
  });
  rush(C.pan, 1.1, 0.24, 250, 2200);
  blip(C.merge + 0.9, 81, 0.12, 0.3);
  rush(C.rollback, 0.55, 0.26, 3200, 500);
  [81, 88].forEach((note, i) => blip(C.rollback + 0.55 + i * 0.07, note, 0.12));
  C.topics.slice(1).forEach((at) => rush(at - 0.12, 0.45, 0.32, 700, 5000));
  [0, 1, 2, 3].forEach((i) => key(32.4 + i * 0.09, 0.25));
  [69, 66].forEach((note, i) => blip(C.alerts[0] + i * 0.1, note, 0.15));
  [76, 81].forEach((note, i) => blip(C.alerts[1] + i * 0.1, note, 0.15));
  C.words.forEach((at, i) => {
    thud(at, 0.8);
    clap(at, 0.35);
    pad(at, CHORDS[[1, 3, 0][i]].notes, i === 2 ? 0.9 : 0.45, 0.05);
    bass(at, CHORDS[[1, 3, 0][i]].bass, 0.45, 0.4);
  });

  // The last chord, in major: everything is clean.
  kick(C.endTile);
  thud(C.endTile, 0.6);
  play(music, C.endTile, 3.9, (t) => Math.sin(TAU * hz(36) * t) * Math.min(1, t * 60) * Math.exp(-t * 0.8) * 0.3);
  pad(C.endTile, [48, 55, 60, 64, 67, 74], 3.2, 0.036);
  [72, 76, 79, 83, 86, 91].forEach((note, i) => pluck(C.endTile + 0.25 + i * 0.125, note, 0.1, i % 2 ? 0.5 : -0.5));
  for (let i = 0; i < 13; i++) key(C.endTile + 1.8 + i * 0.0615, 0.16);
  pluck(C.endTile + 2.75, 84, 0.1);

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
    const fade = Math.min(1, (size - i) / RATE / 0.6) * (0.89 / peak);
    file.writeInt16LE(Math.round(left[i] * fade * 32767), 44 + i * 4);
    file.writeInt16LE(Math.round(right[i] * fade * 32767), 46 + i * 4);
  }
  return file;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync(process.argv[2], sound());
