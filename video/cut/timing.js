// When things happen, in seconds. Picture and sound both read this file, so they cannot drift apart.
// 120 beats per minute: a beat is 0.5 s, a bar is 2 s.
globalThis.T = {
  length: 62,

  hook: { words: [0, 0.25, 0.5, 0.75], dot: 1.0, crack: 1.25, slash: 2.0, calm: 2.35, green: 3.0 },
  reveal: { gather: 4.0, tile: 4.5, swords: [4.85, 5.0], name: 5.3, line: 5.85, out: 7.5 },

  push: { from: 7.95, type: [8.1, 8.19, 8.28, 8.42, 8.52, 8.61, 8.69, 8.77], enter: 9.0, line: 9.6, building: 9.75, starting: 12.5, ready: 13.5, live: 14.0 },
  fail: { from: 16, split: 16.0, line: 16.25, error: 19.0, slash: 20.5, center: 20.9, stays: 21.0, out: 24.0 },
  back: { from: 24, line: 24.35, open: 25.5, confirm: 26.5, live: 27.5, note: 28.0, out: 29.75 },
  previews: { from: 29.75, line: 30.1, ready: 31.5, click: 32.5, windows: [33.0, 33.5, 34.0], merge: 36.0, gone: 36.6, out: 37.75 },

  hero: { from: 37.75, line: 38.0, dive: 39.6 },
  logs: { from: 40, search: [40.75, 40.83, 40.91, 40.99, 41.07, 41.15, 41.23], filter: 41.4 },
  metrics: { from: 43, draw: 43.2 },
  visitors: { from: 46, draw: 46.2 },

  server: { from: 49, line: 49.25, slots: [49.5, 49.625, 49.75, 49.875, 50, 50.125, 50.25, 50.375, 50.5], yours: 52.0, out: 54.5 },
  end: { from: 55.0, swords: [55.35, 55.5], name: 55.8, line: 56.5, button: 57.25, small: 57.75, fade: 61.4 },
};
