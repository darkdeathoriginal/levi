// When things happen, in seconds. The picture and the sound both read this, so they cannot drift apart.
// 120 beats per minute: a beat is 0.5 s and a bar is 2 s.
globalThis.CUES = {
  length: 47,
  type: [0.5, 0.62, 0.74, 0.92, 1.06, 1.18, 1.3, 1.42], // "git push"
  enter: 2.0,
  // slash: the blade passes. apart: the halves fall. dir: which way the blade leans.
  cuts: [
    { slash: 2.5, apart: 3.0, dir: 1, x: 1090 },
    { slash: 14.75, apart: 15.0, dir: -1 },
    { slash: 23.75, apart: 24.0, dir: 1 },
    { slash: 31.25, apart: 31.5, dir: -1 },
    { slash: 39.25, apart: 39.75, dir: 1, second: 39.5 },
  ],
  swords: [3.5, 3.75],
  tile: 4.0,
  states: [
    ['Queued', 8.0],
    ['Building', 9.0],
    ['Starting', 11.5],
    ['Ready', 12.5],
  ],
  log: [8.25, 8.5, 9.0, 9.25, 9.75, 10.0, 10.25, 10.5, 10.75, 11.0, 11.5, 12.5, 12.75],
  browser: 13.25,
  pings: [16.75, 17.5],
  switch: 19.0,
  failPing: 21.25,
  fail: 21.75,
  failCut: 22.5,
  cards: [25.0, 25.5, 26.0],
  merge: 27.0,
  pan: 27.5,
  rollback: 29.75,
  topics: [31.5, 33.5, 35.5, 37.5],
  alerts: [37.75, 38.5],
  words: [40.0, 40.5, 41.0],
  endSwords: [42.0, 42.25],
  endTile: 42.75,
};
