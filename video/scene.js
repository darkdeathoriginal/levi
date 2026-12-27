/* The film as one function: draw(context, t) paints the picture at second t and keeps nothing in between.
   One ball leads through it: it starts as the cursor and ends as the dot on the i of Levi. */
(() => {
  const C = globalThis.CUES;
  const { TALL, W, H, TAU, P, clamp, lerp, E, go, pop, jolt, keys, noise, sway, mix, use, at, turned, fill, paint, dot, ring, box, drop, bond, ball, burst, ripple, places, widthOf, text, letters, sword, flood, iris } = globalThis.KIT;
  let c;
  const GROUND = P.mint;
  /** Every place and size that differs between the wide and the tall picture is written like this. */
  const pick = (wide, tall) => (TALL ? tall : wide);

  /** Quiet shapes far behind, which move against the camera. */
  function depth(t, color, alpha, shift = 0, seed = 0) {
    for (let i = 0; i < 13; i++) {
      const far = 0.25 + noise(i + seed) * 0.5;
      const x = (((noise(i * 3 + seed) * (W + 680) - shift * far - t * 26 * far) % (W + 680)) + (W + 680)) % (W + 680) - 340;
      const y = noise(i * 7 + seed) * (H + 100) - 50 + 26 * sway(t, i);
      const s = 26 + 70 * noise(i * 5 + seed);
      at(x, y, () => {
        if (i % 3 === 0) ring(0, 0, s, s * 0.3, color);
        else if (i % 3 === 1) dot(0, 0, s * 0.5, color);
        else {
          box(-s * 0.7, -s * 0.13, s * 1.4, s * 0.26, s * 0.13, color);
          box(-s * 0.13, -s * 0.7, s * 0.26, s * 1.4, s * 0.13, color);
        }
      }, { a: alpha, r: t * 0.5 * (i % 2 ? 1 : -1) + i });
    }
  }
  function camera(x, y, zoom, turn, draw) {
    c.save();
    c.translate(W / 2, H / 2);
    c.scale(zoom, zoom);
    c.rotate(turn);
    c.translate(-W / 2 - x, -H / 2 - y);
    draw();
    c.restore();
  }

  // ---------- git push ----------
  function push(t) {
    paint(P.ink);
    depth(t, P.fern, 0.35, 0, 4);
    const o = { size: pick(250, 172), weight: 500, mono: true, color: P.paper };
    const k = o.size / 250;
    const [line, up] = pick([530, 400], [900, 690]);
    const string = 'git push';
    const wide = places('m', o)[1];
    const left = W / 2 - wide * 4.45;
    const bump = C.type.reduce((sum, k) => sum + jolt(t, k, 5, 14), 0);
    const steps = C.type.reduce((sum, k) => sum + pop(t, k, 3.4, 16), 0);
    const suck = go(t, C.enter, 0.5, E.in);
    const curl = pop(t, C.enter, 2.4, 9);
    const cursor = left + steps * wide + wide * 0.62;
    const fall = go(t, 2.55, C.splash - 2.55, (x) => x * x);
    const lift = go(t, C.enter, 0.5, E.soft);
    const way = (time) => {
      const f = go(time, 2.55, C.splash - 2.55, (x) => x * x);
      const l = go(time, C.enter, 0.5, E.soft);
      return [lerp(left + 8.62 * wide, W / 2, go(time, C.enter, 0.55, E.io)), lerp(lerp(line, up, l), H + 10, f)];
    };
    const [bx, by] = way(t);
    camera(0, bump * 5, 1.06 - 0.05 * go(t, 0, 2, E.line) + 0.12 * suck - 0.1 * fall, -0.03 + 0.02 * go(t, 0, 2.5, E.line), () => {
      [...string].forEach((letter, i) => {
        const p = pop(t, C.type[i], 2.6, 10);
        if (p <= 0) return;
        const s = go(t, C.enter + (7 - i) * 0.025, 0.36, E.in);
        const x = left + (i + 0.5) * wide;
        at(lerp(x, bx, s), lerp(line, by, s) - Math.sin(s * Math.PI) * 130 * (i % 2 ? 1 : -1), () => text(letter, -wide / 2, 82 * k, o), { sx: p * (1 - s), sy: (2 - p) * p * (1 - s), r: s * 5 + (1 - p) * -0.6 });
      });
      if (t < C.enter) {
        const born = pop(t, 0.12, 2.2, 8);
        const run = clamp(steps - Math.floor(steps));
        at(cursor, line + 118 * k, () => box(-62 * k, -236 * k, 124 * k, 236 * k, 14 * k, GROUND), { sx: born * (1 + run * 0.35), sy: born * (1 - run * 0.2), skew: -run * 0.3 });
      } else {
        const r = lerp(118, 78, curl) + 26 * go(t, C.enter + 0.1, 0.4) + jolt(t, 2.3, 5, 9) * 10;
        if (curl < 0.96 && t < C.enter + 0.3) {
          drop(bx, by, lerp(62 * k, r, curl), r, { n: lerp(9, 2, clamp(curl)), wobble: 0.06, t });
          fill(GROUND);
        } else ball(way, t, r * (1 - 0.35 * lift * fall), GROUND, { tail: 0.12 });
      }
    });
  }

  // ---------- Two swords, the mark and the name ----------
  const NAME = { size: pick(440, 420), weight: 700, track: -0.022 };
  const TILE = pick(384, 430);
  const DOT = pick(44, 42);
  function layout() {
    const spots = places('Levı', NAME);
    if (TALL) {
      const left = (W - spots[4]) / 2;
      return { tile: [W / 2, 640], text: left, base: 1230, spots, dot: [left + (spots[3] + spots[4]) / 2 - 5, 1230 - 304] };
    }
    const all = TILE + 78 + spots[4];
    const x = (W - all) / 2;
    return { tile: [x + TILE / 2, 438], text: x + TILE + 78, base: 595, spots, dot: [x + TILE + 78 + (spots[3] + spots[4]) / 2 - 5, 595 - 318] };
  }
  function logo(t, cue, color, { hop = Infinity } = {}) {
    const { tile, text: left, base, spots, dot: spot } = layout();
    // Letters roll out of the mark.
    ['L', 'e', 'v', 'ı'].forEach((letter, i) => {
      const p = pop(t, cue.name + i * 0.07, 1.9, 7.5);
      if (p <= 0) return;
      const half = (spots[i + 1] - spots[i]) / 2;
      const land = i === 3 ? jolt(t, cue.dot, 4, 8) * 0.24 : 0;
      at(lerp(tile[0], left + spots[i] + half, p), pick(base, lerp(tile[1] + 150, base, p)), () => text(letter, -half, 0, { ...NAME, color }), { sx: Math.max(0, p) * (1 + land * 0.5), sy: Math.max(0, p) * (1 - land), r: (1 - p) * 1.4 });
    });
    forge(t, cue, tile);
    // The ball drops onto the i, bounces, and sits.
    const way = (time) => {
      const u = time - cue.dot;
      const y = u < 0 ? -1100 * (1 - clamp((time - cue.dot + 0.42) / 0.42) ** 2) : -Math.abs(Math.sin(Math.min(3, u / 0.3) * Math.PI)) * 150 * Math.exp(-u * 4.2);
      return [spot[0], spot[1] + y];
    };
    if (t > cue.dot - 0.45 && t < hop) ball(way, t, DOT, GROUND, { tail: 0.09, squash: Math.max(0, jolt(t, cue.dot, 3.2, 12)) * 0.6 + go(t, hop - 0.28, 0.28, E.sine) * 0.4 });
    burst(spot[0], spot[1] + 40, t, cue.dot, { count: 10, near: 30, far: 170, size: 12, colors: [P.mint, P.amber, P.blue], length: 0.55 });
  }
  function forge(t, cue, [x1, y1]) {
    const [first, second] = cue.swords;
    const p = pop(t, cue.tile, 1.15, 7.5);
    const hit = jolt(t, second, 9, 9);
    const x = lerp(W / 2, x1, clamp(p, 0, 1.2)) + hit * 14;
    const y = lerp(H / 2, y1, p) - hit * 9;
    const half = lerp(1500, TILE / 2, p);
    const scale = lerp(pick(32, 29), TILE / 32, p);
    c.save();
    drop(x, y, Math.max(60, half), Math.max(60, half), { n: lerp(2.6, 5.2, go(t, cue.tile + 0.15, 0.6, E.sine)), wobble: 0.16 * Math.exp(-3.4 * Math.max(0, t - cue.tile)) * go(t, cue.tile, 0.15, E.line), t: t * 1.5 });
    fill(P.cape);
    c.clip();
    if (t < cue.tile + 0.6) {
      ripple(x, y, t, second, 1300, P.fern, { thick: 260, length: 0.9 });
      ripple(x, y, t, second + 0.08, 1000, P.mint, { thick: 70, length: 0.7 });
    }
    [first, second].forEach((time, i) => {
      const pose = (u) => {
        const near = go(u, time - 0.42, 0.42, E.soft);
        return [lerp(40 + 300, 40, near) + jolt(u, second, 5, 7) * (i ? 7 : -7), lerp(60, 0, near), near];
      };
      const side = i ? 1 : -1;
      for (let k = 5; k > 0; k--) {
        const [angle, away, near] = pose(t - k * 0.016);
        if (near > 0 && t < time + 0.12) {
          c.globalAlpha = 0.16;
          sword(x, y, scale, side, angle, away, P.mint);
          c.globalAlpha = 1;
        }
      }
      const [angle, away, near] = pose(t);
      if (near > 0) sword(x, y, scale, side, angle, away);
    });
    if (t < cue.tile + 0.7) burst(x, y - 120, t, second, { count: 26, near: 90, far: 1000, size: 40, colors: [P.white, P.mint, P.amber], length: 0.75, seed: 3 });
    c.restore();
  }

  // ---------- One deployment: a world the camera flies along ----------
  const GAP = pick(2760, 2620);
  // The wide world lies along x. In the tall one the ball falls from field to field.
  const along = (i, [x, y]) => pick([i * GAP + x, y], [x, i * GAP + y]);
  const AT = C.stations;
  const FIELDS = [P.paper, P.cape, P.blue, P.orange, P.ink, P.mint];
  const TINTS = [P.grip, P.fern, P.deep, '#c9541a', P.moss, '#4fbf76'];
  const SPOT = pick([1390, 545], [540, 1050]);
  const flight = (time) => AT.reduce((sum, a) => sum + go(time, a - 0.52, 0.72, E.io), 0) * GAP;
  const stack = (t) => {
    const done = C.cubes.reduce((n, k) => n + (t >= k ? 1 : 0), 0);
    return Math.floor((done + 3) / 4);
  };
  const U = pick(118, 142); // Edge of a cube.
  const FLOOR = pick(850, 1330);
  const heights = (t) => C.cubes.filter((_, i) => i % 4 === 0).reduce((h, k) => h + U * pop(t, k - 0.02, 2.6, 12), 0);
  function journey(time) {
    const { dot: spot } = layout();
    const k = AT.findIndex((a) => time < a);
    const i = k < 0 ? AT.length : k;
    const from = i === 0 ? spot : along(i, SPOT);
    const start = i === 0 ? C.hop : AT[i - 1] + (AT[i] - AT[i - 1]) - 0.55;
    if (i < AT.length && time > start) {
      const p = (time - start) / (AT[i] - start);
      const to = along(i + 1, [SPOT[0], i === 2 ? FLOOR - 95 : SPOT[1]]);
      const y0 = i === 3 ? topOf(start) + pick(0, i * GAP) : from[1];
      if (TALL) return [lerp(from[0], to[0], p) + Math.sin(Math.PI * p) * (i % 2 ? 300 : -300), lerp(y0, to[1], E.wind(p) * 0.6 + p * 0.4)];
      return [lerp(from[0], to[0], p), lerp(y0, to[1], p) - Math.sin(Math.PI * p) * (i === 0 ? 260 : 380)];
    }
    if (i === 0) return spot;
    if (i === 3) return [from[0], topOf(time) + pick(0, i * GAP)];
    return [from[0], from[1] + 14 * Math.sin((time - AT[i - 1]) * 5) * go(time, AT[i - 1], 0.4)];
  }
  const topOf = (time) => FLOOR - heights(time) - 95 - Math.abs(Math.sin(((time - 10) / 0.5) * Math.PI)) * 150 * go(time, 10, 0.1);

  function deployment(t) {
    const cx = flight(t);
    const speed = (flight(t + 0.01) - flight(t - 0.01)) / 0.02;
    const zoom = 1.03 + 0.03 * sway(t * 0.8) - Math.min(0.14, speed / 60000);
    camera(pick(cx, 10 * sway(t, 2)), pick(10 * sway(t, 2), cx), zoom, 0.012 * sway(t * 0.9, 1) + speed * 0.0000035, () => {
      // Coloured fields with liquid borders.
      FIELDS.forEach((color, i) => {
        if (Math.abs(i * GAP - cx) > GAP * 1.6 && i) return;
        const edge = (lead, seed) => {
          c.beginPath();
          if (TALL) {
            const y = i * GAP - (GAP - H) / 2 - lead;
            c.moveTo(-1400, y + 6000);
            for (let x = -1400; x <= 2500; x += 14) c.lineTo(x, i ? y + 95 * Math.sin(x / 170 + t * 3.4 + seed) + 40 * Math.sin(x / 76 - t * 5 + seed) : -4000);
            c.lineTo(2500, y + 6000);
            c.closePath();
            return;
          }
          const x = i * GAP - (GAP - W) / 2 - lead;
          c.moveTo(x + 6000, -900);
          for (let y = -900; y <= 2000; y += 14) c.lineTo(i ? x + 95 * Math.sin(y / 170 + t * 3.4 + seed) + 40 * Math.sin(y / 76 - t * 5 + seed) : -4000, y);
          c.lineTo(x + 6000, 2000);
          c.closePath();
        };
        if (i) {
          edge(150, i + 2);
          fill(TINTS[i]);
        }
        edge(0, i);
        fill(color);
        if (Math.abs(i * GAP - cx) < GAP) {
          c.save();
          c.clip();
          c.translate(...along(i, [0, 0]));
          if (i) depth(t, TINTS[i], 0.55, pick((cx - i * GAP) * 0.5, 0), i * 11);
          c.restore();
        }
      });
      if (cx < GAP) {
        logo(t, C, P.ink, { hop: C.hop });
        letters('Push code. Get a live app.', W / 2, pick(830, 1390), { size: pick(84, 78), weight: 600, color: P.cape, align: 'center' }, t, C.dot + 0.05, C.hop, { step: 0.016 });
      }
      [fetching, detecting, building, checking, living].forEach((station, i) => {
        const x = (i + 1) * GAP;
        if (Math.abs(x - cx) < pick(W, H) * 1.1) {
          c.save();
          c.translate(...along(i + 1, [0, 0]));
          station(t, AT[i]);
          c.restore();
        }
      });
      const r = keys(t, [[C.hop, DOT], [6.9, 74], [7.3, 74], [8.1, 104], [8.45, 80], [9.2, 80], [9.32, 0, E.in], [9.44, 0], [9.6, 80], [12.0, 80]]) * (1 + feed(t));
      const hidden = t > C.answer - 0.05;
      if (t > C.hop && !hidden) {
        const land = AT.reduce((s, a) => s + Math.max(0, jolt(t, a, 3, 11)), 0) * 0.45;
        const steps = t > 10 && t < 11.6 ? Math.max(0, Math.cos(((t - 10) / 0.5) * TAU)) ** 6 * 0.18 : 0;
        ball(journey, t, r, t > 8.2 && t < 9.6 ? P.white : GROUND, { squash: land + steps, tail: 0.13 });
      }
      // Out of the answer, over the border and into the last field. White there, to stand out from the green.
      const leap = (u) => {
        const p = clamp((u - 12.7) / 0.3);
        const [a, b] = [along(4, SPOT), along(5, SPOT)];
        const side = Math.sin(Math.PI * p) * 230;
        return [lerp(a[0], b[0], p) + pick(0, side), lerp(a[1], b[1], p) - pick(side, 0)];
      };
      if (t > 12.7 && t < 13.12) ball(leap, t, 80, leap(t)[pick(0, 1)] > 5 * GAP - (GAP - pick(W, H)) / 2 ? P.white : GROUND);
    });
  }
  const swallow = Array.from({ length: 12 }, (_, i) => 7.15 + i * 0.075);
  const feed = (t) => swallow.reduce((s, k) => s + jolt(t, k + 0.2, 6, 16) * 0.05, 0);
  const headline = (word, note, t, a, color, quiet) => {
    letters(word, pick(120, 80), pick(590, 460), { size: 250, weight: 700, color }, t, a - 0.1, Infinity, { step: 0.045 });
    letters(note, pick(132, 90), pick(690, 560), { size: 60, weight: 500, color: quiet }, t, a + 0.15, Infinity, { step: 0.014, spin: 0.2 });
  };
  function fetching(t, a) {
    headline('Fetch', 'the exact commit', t, a, P.white, P.grip);
    const [x, y] = SPOT;
    ring(x, y, 250 + 8 * sway(t * 3), 5, P.fern);
    for (let k = 0; k < 3; k++) {
      const q = t * 0.42 + k / 3;
      ring(x, y, 330 + 6 * Math.sin(t * 4 + k), 12 * pop(t, a + 0.1 + k * 0.06), k ? P.fern : P.mint, q, q + 0.16);
    }
    // Lines of code fly into the ball.
    swallow.forEach((k, i) => {
      const p = go(t, k - 0.42, 0.62, E.in);
      if (p <= 0 || p >= 1) return;
      const q = -0.9 + (i * 2.4) % 1.9;
      const r = 900 * (1 - p);
      const w = (150 + 190 * noise(i)) * (1 - p * 0.8);
      at(x + Math.cos(q + p * 1.3) * r, y + Math.sin(q + p * 1.3) * r, () => box(-w / 2, -15, w, 30, 15, [P.white, P.mint, P.amber, P.grip][i % 4]), { r: q + p * 1.3, sy: 1 - p * 0.6 });
    });
    ripple(x, y, t, a, 420, P.mint);
    ripple(x, y, t, 8.0, 480, P.white, { thick: 26 });
    const tag = pop(t, 7.55, 2, 8);
    at(x, y + 365, () => {
      drop(0, 0, 170, 46);
      fill(P.ink);
      text('4f2a91c', 0, 16, { size: 46, weight: 500, mono: true, color: P.mint, align: 'center' });
    }, { s: tag, r: 0.05 * sway(t * 2) });
  }
  function detecting(t, a) {
    headline('Detect', 'the framework', t, a, P.white, '#cfe4ff');
    const [x, y] = SPOT;
    const chosen = pop(t, C.chosen, 2, 7);
    const pull = go(t, C.chosen - 0.12, 0.3, E.wind);
    for (let k = 0; k < 3; k++) {
      const s = pop(t, a + k * 0.07, 1.8, 7) * (1 - pull * 0.9);
      at(x, y, () => {
        c.scale(1, 0.47);
        ring(0, 0, [370, 330, 300][k], 7, ['#8fc0ff', P.white, '#8fc0ff'][k]);
      }, { s, r: k ? (k === 1 ? 1 : -1) * 1.05 + 0.1 * sway(t * 2, k) : 0 });
    }
    const names = ['React', 'Next.js', 'Vite', 'Node'];
    names.forEach((name, i) => {
      const q = (i / 4) * TAU + t * 2.6;
      const s = pop(t, a + 0.05 + i * 0.07, 2, 8);
      const picked = i === 1;
      const away = 1 - (picked ? pull : 0);
      const [px, py] = [x + Math.cos(q) * 370 * away, y + Math.sin(q) * 174 * away];
      const size = picked ? lerp(1 + 0.18 * Math.sin(q), 2.1, chosen) : (1 + 0.18 * Math.sin(q)) * (1 - pull);
      at(px, py, () => {
        const w = widthOf(name, { size: 50, weight: 600 }) / 2 + 40;
        drop(0, 0, w, 48, { wobble: picked ? 0.05 * (1 - chosen) : 0 });
        fill(picked && chosen > 0 ? P.ink : P.white);
        text(name, 0, 17, { size: 50, weight: 600, align: 'center', color: picked && chosen > 0 ? P.white : P.deep });
      }, { s: Math.max(0, s * size) });
    });
    burst(x, y, t, C.chosen + 0.05, { count: 20, near: 200, far: 560, size: 30, colors: [P.white, P.amber, P.mint], seed: 8 });
    ripple(x, y, t, C.chosen, 620, P.white, { thick: 50 });
  }
  const [IX, IY] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
  function cube(x, y, u, top, left, right, tall = u) {
    c.lineJoin = 'round';
    c.lineWidth = 5;
    const face = (color, ...spots) => {
      c.beginPath();
      for (const [px, py] of spots) c.lineTo(x + px, y + py);
      c.closePath();
      c.strokeStyle = color;
      c.stroke();
      fill(color);
    };
    const [a, b] = [u * IX, u * IY];
    face(left, [-a, -b], [0, 0], [0, -tall], [-a, -b - tall]);
    face(right, [a, -b], [0, 0], [0, -tall], [a, -b - tall]);
    face(top, [0, -tall], [-a, -b - tall], [0, -2 * b - tall], [a, -b - tall]);
  }
  function building(t, a) {
    headline('Build', 'on your own server', t, a, P.white, '#ffe1d1');
    const [x] = SPOT;
    at(x, FLOOR, () => {
      c.scale(1, IY / IX);
      dot(0, 0, 330 * pop(t, a - 0.1, 1.8, 7), '#c9541a');
    });
    const spots = [[0, 0], [1, 0], [0, 1], [1, 1]];
    C.cubes.forEach((k, i) => {
      const p = go(t, k - 0.2, 0.2, E.in);
      if (p <= 0) return;
      const [gx, gy] = spots[i % 4];
      const level = Math.floor(i / 4);
      const press = C.cubes.slice(i).reduce((s, later) => s + Math.max(0, jolt(t, later, 4, 15)), 0) * 0.16;
      const tall = U * (1 - clamp(press, 0, 0.35));
      const px = x + (gx - gy) * U * IX;
      const py = FLOOR + 60 + (gx + gy - 1) * U * IY - level * tall - pick(900, 290 - level * 70) * (1 - p);
      // The title is above them in the tall picture, so there they appear below it, and then fall.
      const grown = pick(1, go(t, k - 0.2, 0.09, E.soft));
      const green = i % 5 === 2;
      cube(px, py, U * grown, green ? P.mint : P.white, green ? P.fern : '#ffd3bd', green ? '#4fbf76' : '#f3a98a', tall * grown);
      burst(px, py, t, k, { count: 6, near: 40, far: 170, size: 14, colors: [P.white], length: 0.4, seed: i });
    });
  }
  function checking(t, a) {
    headline('Check', 'that it answers', t, a, P.white, '#9db3a6');
    const [x, y] = SPOT;
    for (let k = 0; k < 5; k++) ripple(x, y, t, a + k * 0.16, 640, k % 2 ? P.fern : P.mint, { thick: 34, length: 0.9 });
    const s = pop(t, C.answer - 0.05, 1.9, 6.5);
    const leave = go(t, 12.66, 0.12, E.in);
    if (s > 0 && leave < 1) {
      drop(x, y, lerp(80, 300, s) * (1 - leave) + 80 * leave, lerp(80, 300, s) * (1 - leave) + 80 * leave, { wobble: 0.1 * Math.exp(-(t - C.answer) * 3), t: t * 2 });
      fill(P.mint);
      at(x, y, () => text('200', 0, 78, { size: 230, weight: 700, color: P.ink, align: 'center' }), { s: Math.max(0, pop(t, C.answer + 0.02, 2.2, 8)) * (1 - leave) });
    }
    burst(x, y, t, C.answer, { count: 22, near: 260, far: 620, size: 32, colors: [P.mint, P.white, P.amber, P.blue], seed: 4 });
  }
  function living(t, a) {
    headline('Live', 'at shop.example.com', t, a, P.ink, P.cape);
    const [x, y] = SPOT;
    ripple(x, y, t, a, 760, P.white, { thick: 90 });
    const wide = pop(t, a - 0.02, 1.9, 7.5);
    const high = pop(t, a + 0.13, 1.8, 7);
    if (wide > 0) shop(t, a, x + 20, y + 10 * sway(t * 2), wide, high);
    burst(x, y, t, a + 0.13, { count: 26, near: 340, far: 800, size: 38, colors: [P.white, P.cape, P.amber, P.orange, P.blue], length: 0.95, seed: 14 });
  }
  function shop(t, a, x, y, wide, high) {
    const [w, h] = [860 * wide, Math.max(24, 640 * high)];
    const pose = { ry: -0.42 + 0.95 * jolt(t, a, 0.9, 3) + 0.14 * sway(t * 1.4), rx: 0.2 + 0.1 * sway(t * 1.2, 3), rz: -0.05 + 0.02 * sway(t, 1) };
    turned(x + 40, y + 50, pose, () => box(-w / 2, -h / 2, w, h, 34, 'rgba(23,60,38,0.35)'));
    turned(x, y, pose, () => {
      box(-w / 2, -h / 2, w, h, 34, P.white);
      c.clip();
      const k = high;
      c.fillStyle = '#f1e7d6';
      c.fillRect(-w / 2, -h / 2 + 78 * k, w, h);
      for (let i = 0; i < 3; i++) dot(-w / 2 + 44 + i * 34, -h / 2 + 39 * k, 10, [P.coral, P.amber, P.mint][i]);
      box(-210, -h / 2 + 16, 420, 46 * clamp(k), 23, '#e9eeea');
      text('shop.example.com', 0, -h / 2 + 49, { size: 29, weight: 500, align: 'center', color: P.ink, alpha: clamp(k) });
      const goods = [['#dfa63c', '#b4492f'], ['#8fa79a', '#f1e7d6'], ['#d07a5c', '#33475b']];
      goods.forEach(([back, front], i) => {
        const s = pop(t, a + 0.28 + i * 0.08, 2, 7.5);
        at(-270 + i * 270, 60, () => {
          box(-118, -185, 236, 370, 26, back);
          at(0, 20, () => ware(i, front), { s: Math.max(0, pop(t, a + 0.4 + i * 0.08, 2.4, 7)), r: jolt(t, a + 0.4 + i * 0.08, 2, 4) * 0.5 });
        }, { s: Math.max(0, s) });
      });
    });
  }
  function ware(i, color) {
    c.fillStyle = c.strokeStyle = color;
    c.beginPath();
    if (i === 0) {
      c.moveTo(-24, -130);
      c.lineTo(24, -130);
      c.bezierCurveTo(14, -60, 82, -40, 68, 30);
      c.bezierCurveTo(60, 84, 40, 100, 32, 104);
      c.lineTo(-32, 104);
      c.bezierCurveTo(-40, 100, -60, 84, -68, 30);
      c.bezierCurveTo(-82, -40, -14, -60, -24, -130);
      c.fill();
    } else if (i === 1) {
      c.arc(0, -20, 94, 0, Math.PI);
      c.fill();
      c.fillRect(-32, 62, 64, 26);
    } else {
      c.roundRect(-72, -70, 116, 150, [6, 6, 42, 42]);
      c.fill();
      c.lineWidth = 18;
      c.beginPath();
      c.arc(44, -8, 34, -1.5, 1.5);
      c.stroke();
    }
  }

  // ---------- Two versions, one stream of visitors ----------
  const GATE = pick([640, 690], [540, 830]);
  // The two places a version can be at, and where the stream reaches it.
  const HIGH = pick([1590, 455], [292, 1260]);
  const LOW = pick([1590, 865], [748, 1260]);
  const DOOR = pick([-170, 0], [0, -90]);
  const SMALL = pick(1, 0.9);
  function swapping(t) {
    paint(P.moss);
    const swing = pop(t, C.switch, 1.5, 5.5);
    const kick = jolt(t, C.switch, 3, 5);
    const push = go(t, 14.8, 7, E.line);
    camera(26 * sway(t * 0.8) + 30 * push, 12 * sway(t, 4) + kick * 14, 1.0 + 0.035 * push + 0.02 * Math.abs(kick), 0.012 * sway(t * 0.9) + kick * 0.012, () => {
      depth(t, P.cape, 0.7, 0, 31);
      const target = [0, 1].map((k) => lerp(HIGH[k], LOW[k], swing) + DOOR[k]);
      const grow = go(t, 14.95, 0.7, E.io);
      const [gx, gy] = GATE;
      const curve = (s) => {
        const u = 1 - s;
        const bend = 40 * Math.sin(t * 2.4) + kick * 160;
        const [ex, ey] = target;
        const [x0, x1, x2, x3] = pick([gx, gx + 420, ex - 420, ex], [gx, gx + bend * 0.5, ex - bend, ex]);
        const [y0, y1, y2, y3] = pick([gy, gy + bend * 0.5, ey - bend, ey], [gy, gy + 220, ey - 220, ey]);
        return [u ** 3 * x0 + 3 * u * u * s * x1 + 3 * u * s * s * x2 + s ** 3 * x3, u ** 3 * y0 + 3 * u * u * s * y1 + 3 * u * s * s * y2 + s ** 3 * y3];
      };
      const inflow = (s) =>
        TALL
          ? [lerp(lerp(-160, gx, s), gx, s), lerp(620, lerp(620, gy, s), s) + 20 * Math.sin(s * 5 - t * 2.4) * (1 - s)]
          : [lerp(-160, gx, s), gy + 26 * Math.sin(s * 5 - t * 2.4) * (1 - s)];
      const tube = (way, share, thick, color) => {
        c.beginPath();
        for (let i = 0; i <= 40 * share; i++) c.lineTo(...way(i / 40));
        c.lineWidth = thick;
        c.lineCap = c.lineJoin = 'round';
        c.strokeStyle = color;
        c.stroke();
      };
      for (const [thick, color] of [[92, P.cape], [70, P.fern]]) {
        tube(inflow, clamp(grow * 2), thick, color);
        if (grow > 0.5) tube(curve, clamp(grow * 2 - 1), thick, color);
      }
      // Visitors run through the tube like drops.
      for (let i = 0; i < 34; i++) {
        const p = ((t * 0.42 + i / 34) % 1) * 2;
        if (t < 15.5 && p > (t - 14.95) * 3.6) continue;
        const [x, y] = p < 1 ? inflow(p) : curve(p - 1);
        const r = 15 + 7 * noise(i);
        const side = (noise(i + 50) - 0.5) * 24;
        dot(x, y + side, r, [P.white, P.mint, P.white, P.amber][i % 4]);
        if (!TALL && p > 0.74 && p < 1) bond(x, y + side, r, gx - 190, gy, 40, 200, P.paper);
      }
      // Questions to the new version.
      const ask = (time, place, answer, color) => {
        const [ex, ey] = [place[0] + DOOR[0], place[1] + DOOR[1]];
        const [mx, my] = pick([gx + 480, ey], [ex, gy + 60]);
        const p = go(t, time, 0.28, E.io) - go(t, time + 0.28, 0.26, E.io);
        const path = (s) => {
          const u = 1 - s;
          return [u * u * gx + 2 * u * s * mx + s * s * ex, u * u * gy + 2 * u * s * my + s * s * ey];
        };
        if (p > 0) {
          for (let k = 0; k <= 12; k++) dot(...path((k / 12) * p), 5 + k * 0.4, color);
          dot(...path(p), 22, color);
        }
        const s = pop(t, time + 0.32, 2.4, 8) * (1 - go(t, time + 0.95, 0.15, E.in));
        at(pick(1000, ex), pick(ey + (ey > gy ? 30 : -90), 1010), () => {
          const w = widthOf(answer, { size: 54, weight: 700 }) / 2 + 40;
          drop(0, 0, w, 52);
          fill(color);
          text(answer, 0, 19, { size: 54, weight: 700, color: P.ink, align: 'center' });
        }, { s: Math.max(0, s), r: jolt(t, time + 0.32, 2, 5) * 0.2 });
      };

      ripple(...LOW, t, C.pings[1] + 0.32, 420, P.mint);
      ripple(...LOW, t, C.switch + 0.1, 620, P.white, { thick: 60 });
      const version = (name, place, born, gone, look) => {
        const s = pop(t, born, 1.8, 6.5) * (1 - go(t, gone, 0.35, E.wind));
        if (s <= 0) return;
        at(...place, () => {
          const { color, state, shake = 0 } = look;
          c.translate(shake, 0);
          drop(14, 20, 226, 126, { n: 4.6, wobble: 0.06, t, seed: born });
          fill('rgba(0,0,0,0.3)');
          drop(0, 0, 226, 126, { n: 4.6, wobble: 0.06, t, seed: born });
          fill(color);
          text(name, -172, 26, { size: 124, weight: 700, color: P.ink });
          text(state, -166, 82, { size: 42, weight: 600, color: P.ink, alpha: 0.72 });
        }, { sx: s * SMALL, sy: s * SMALL * (1 + 0.12 * jolt(t, born + 0.05, 2.4, 5)), r: (1 - s) * 0.5 });
      };
      const well = pop(t, C.pings[1] + 0.32, 2, 8);
      const off = go(t, C.switch + 0.1, 0.4);
      version('v1', HIGH, 15.05, C.switch + 0.55, { color: mix(P.mint, P.grip, off), state: off > 0.4 ? 'Stopped' : 'Ready' });
      version('v2', LOW, C.second, 99, { color: mix(P.amber, P.mint, well), state: well > 0.3 ? 'Ready' : 'Starting', shake: jolt(t, C.switch + 0.05, 4, 6) * 30 });
      ask(C.pings[0], LOW, '…', P.amber);
      ask(C.pings[1], LOW, '200', P.mint);

      // A version that fails is cut in two.
      if (t > C.third && t < C.failCut + 0.9) {
        const bad = go(t, C.fail, 0.12);
        const look = { color: mix(P.amber, P.coral, bad), state: bad > 0.5 ? 'Failed' : 'Starting', shake: jolt(t, C.fail, 9, 4) * 34 };
        sliced(() => version('v3', HIGH, C.third, 99, look), t, { slash: C.failCut, apart: C.failCut + 0.1, dir: 1 }, { x: HIGH[0], y: HIGH[1], reach: 250, far: 420, fade: true });
        ask(C.third + 0.55, HIGH, '500', P.coral);
        burst(...HIGH, t, C.failCut + 0.05, { count: 22, near: 80, far: 460, size: 30, colors: [P.coral, P.white, P.amber], seed: 21 });
      }

      at(gx, gy, () => {
        const pulse = 0.05 * Math.sin(t * 9);
        drop(0, 0, 268, 72, { wobble: 0.09 + pulse * 0.6, t: t * 1.4 });
        fill(P.paper);
        text('shop.example.com', 0, 17, { size: 50, weight: 700, color: P.ink, align: 'center' });
      }, { s: Math.max(0, pop(t, 15.0, 1.9, 7)) });

      // One sign, always on exactly one version.
      const sign = pop(t, 15.5, 2.2, 7);
      const leap = go(t, C.switch - 0.12, 0.5, E.io);
      at(lerp(HIGH[0], LOW[0], leap) + pick(145, 112) + pick(90, 0) * Math.sin(leap * Math.PI), lerp(HIGH[1], LOW[1], leap) - pick(105, 98) - pick(60, 170) * Math.sin(leap * Math.PI), () => {
        drop(0, 0, 100, 46, { wobble: 0.05, t });
        fill(P.ink);
        dot(-50, 0, 12 + 4 * Math.sin(t * 8), P.mint);
        text('Live', -24, 16, { size: 46, weight: 700, color: P.mint });
      }, { s: Math.max(0, sign) * (1 + 0.3 * Math.sin(leap * Math.PI)), r: 0.08 + Math.sin(leap * Math.PI) * 0.5 });
    });
    const big = { size: pick(124, 108), weight: 700, color: P.white };
    const [left, first, second] = pick([110, 190, 312], [80, 370, 482]);
    const quiet = { ...big, color: P.mint };
    letters('The old one stays', left, first, big, t, 15.1, 17.75);
    letters('until the new one answers', left, second, { ...quiet, size: pick(84, 77) }, t, 16.0, 17.8, { step: 0.016 });
    letters('Then Levi switches', left, first, big, t, C.switch, 19.35);
    letters('Failed versions', left, first, big, t, 19.7);
    letters('never go live', left, second, { ...quiet, color: P.coral }, t, C.fail);
  }

  // ---------- Pull requests grow like branches ----------
  // Wide: the trunk lies and x runs along it. Tall: it stands and grows upwards.
  const TRUNK = pick(890, 62);
  const BOUGHS = [
    { x0: pick(60, 1560), x1: pick(560, 312), y: pick(430, 1270), number: 12, title: 'New cart', branch: 'new-cart', color: P.blue },
    { x0: pick(520, 1310), x1: pick(960, 312), y: pick(595, 1010), number: 13, title: 'Dark theme', branch: 'dark-theme', color: P.orange },
    { x0: pick(900, 1050), x1: pick(1230, 312), y: pick(752, 750), number: 14, title: 'Search', branch: 'search', color: P.fern },
  ];
  const WHEEL = 2350;
  const HUB = pick([WHEEL + 960, 690], [540, 960 - WHEEL]);
  function previews(t) {
    paint(P.paper);
    const pan = go(t, C.pan, 0.85, E.io) * WHEEL;
    const speed = (go(t + 0.01, C.pan, 0.85, E.io) - go(t - 0.01, C.pan, 0.85, E.io)) * WHEEL * 50;
    const grow = go(t, 21.45, 1.1, E.soft);
    const zoom = keys(t, [[21.3, 1.35], [23.0, 1.03, E.sine], [24.6, 1.0, E.sine], [25.6, 1.04]]);
    camera(pick(pan, 0) + keys(t, [[21.3, pick(-260, -120)], [23.2, 0, E.sine]]), pick(0, -pan) + keys(t, [[21.3, pick(200, 330)], [23.2, 0, E.sine]]) + 8 * sway(t), zoom - Math.min(0.16, speed / 60000), 0.012 * sway(t * 0.9, 2) - keys(t, [[21.3, 0.05], [23, 0, E.sine]]), () => {
      depth(t, P.grip, 0.75, pick(pan * 0.6, 0), 57);
      const wave = (x) => TRUNK + 9 * Math.sin(x / 150 + t * 2.6);
      const reach = lerp(-700, 1950, grow) + go(t, C.merge, 1.0, E.io) * 3800;
      const stroke = (from, to, way, thick, color) => {
        c.beginPath();
        for (let i = 0; i <= 60; i++) c.lineTo(...way(lerp(from, to, i / 60)));
        c.lineWidth = thick;
        c.lineCap = c.lineJoin = 'round';
        c.strokeStyle = color;
        c.stroke();
      };
      BOUGHS.forEach((b, i) => {
        const cue = C.cards[i];
        const p = go(t, cue - 0.5, 0.55, E.io);
        if (p <= 0) return;
        const sag = jolt(t, cue, 2, 4) * 26 + 6 * sway(t * 2, i);
        const way = (s) => {
          const u = 1 - s;
          if (TALL) return [(u ** 3 + 3 * u * u * s) * TRUNK + 3 * u * s * s * (TRUNK + 30) + s ** 3 * b.x1, u ** 3 * b.x0 + 3 * u * u * s * (b.x0 - 170) + (3 * u * s * s + s ** 3) * (b.y + sag * s)];
          const y1 = b.y + sag * s;
          return [u ** 3 * b.x0 + 3 * u * u * s * (b.x0 + 260) + 3 * u * s * s * (b.x1 - 260) + s ** 3 * b.x1, (u ** 3 + 3 * u * u * s) * TRUNK + (3 * u * s * s + s ** 3) * y1];
        };
        const back = i === 2 ? go(t, C.merge + 0.1, 0.3, E.in) : 0;
        stroke(0, p * (1 - back), way, 20, b.color);
        dot(...pick([b.x0, TRUNK], [TRUNK, b.x0]), 26 * pop(t, cue - 0.5, 2.2, 8), b.color);
        if (p < 1) dot(...way(p), 22, b.color);
        const s = pop(t, cue, 1.9, 6.5);
        const shrink = i === 2 ? go(t, C.merge - 0.2, 0.36, E.wind) : 0;
        if (s <= 0 || shrink >= 1) return;
        const ready = pop(t, cue + 0.6, 2.2, 8);
        at(b.x1, b.y + sag, () => {
          drop(324, 14, 322, 80, { n: 5.5 });
          fill('rgba(47,74,60,0.18)');
          drop(312, 0, 322, 80, { n: 5.5 });
          fill(P.white);
          dot(56, 0, 38, b.color);
          text(`${b.number}`, 56, 15, { size: 42, weight: 700, color: P.white, align: 'center' });
          text(b.title, 116, -6, { size: 50, weight: 700, color: P.ink });
          text(`shop-git-${b.branch}`, 116, 42, { size: 32, mono: true, weight: 400, color: '#5b6e63' });
          dot(570, -22, 17 * (1 + Math.max(0, 1 - Math.abs(ready - 0.5) * 2)), mix(P.amber, '#36b566', ready));
        }, { sx: s * (1 - shrink), sy: s * (1 - shrink), r: (1 - s) * -0.9 + jolt(t, cue + 0.05, 1.8, 4.5) * 0.12 });
        burst(b.x1, b.y, t, cue, { count: 9, near: 30, far: 190, size: 18, colors: [b.color, P.amber], length: 0.5, seed: i * 5 });
        ripple(b.x1 + 570, b.y + sag - 22, t, cue + 0.6, 110, '#36b566', { thick: 16, length: 0.5 });
      });
      if (TALL) stroke(2300, Math.max(-3400, 2300 - (reach + 700) * 0.95), (y) => [wave(y), y], 26, P.cape);
      else stroke(-700, Math.min(reach, 5600), (x) => [x, wave(x)], 26, P.cape);
      // The merged pull request rolls down and along the trunk.
      const merged = BOUGHS[2];
      const way = (time) => {
        const down = go(time, C.merge, 0.34, E.in);
        const run = go(time, C.merge + 0.3, 0.8, E.io);
        if (TALL) return [lerp(lerp(merged.x1, TRUNK + 62, down), HUB[0], E.in(run)), lerp(merged.y - 90 * down, HUB[1], run)];
        return [lerp(lerp(merged.x1, merged.x1 + 130, down), WHEEL + 960, run), lerp(merged.y, TRUNK - 62, down) - Math.sin(run * Math.PI) * 60 - go(time, 25.35, 0.3, E.soft) * 190];
      };
      if (t > C.merge - 0.02 && t < 25.66) ball(way, t, 48 * pop(t, C.merge - 0.02, 2.4, 9), P.mint, { tail: 0.12, squash: Math.max(0, jolt(t, C.merge + 0.34, 3, 10)) * 0.4 });
      wheel(t);
    });
    const big = { size: pick(136, 102), weight: 700, color: P.ink };
    const [left, first, second] = pick([110, 190, 322], [136, 370, 478]);
    letters('Every pull request', left, first, big, t, 21.75, 24.55);
    letters('gets a preview', left, second, { ...big, color: '#36a05f' }, t, 22.1, 24.6);
    letters('Roll back', left, first, big, t, 25.6);
    letters('in seconds', left, second, { ...big, color: '#36a05f' }, t, C.rollback);
  }
  /** Versions on a wheel. Going back is a turn of it. */
  function wheel(t) {
    const born = pop(t, 25.55, 1.7, 6.5);
    if (born <= 0) return;
    const turn = 3 * pop(t, C.rollback, 0.95, 5.5) - 0.35 * go(t, C.rollback - 0.3, 0.3, E.sine) * (1 - go(t, C.rollback, 0.2));
    const [x, y] = HUB;
    const [wide, size] = pick([760, 1], [560, 0.76]);
    const cards = Array.from({ length: 9 }, (_, i) => {
      const q = ((((((i - 8 + turn) / 9 + 0.5) % 1) + 1) % 1) - 0.5) * TAU;
      return { i, q, near: Math.cos(q) };
    }).sort((a, b) => a.near - b.near);
    for (const { i, q, near } of cards) {
      const s = lerp(0.42, 1, (near + 1) / 2) * clamp(born, 0, 1.2) * size;
      const live = near > 0.93 && (i === 8 ? t < C.rollback + 0.1 : i === 5 && t > C.rollback + 0.45);
      const face = live ? P.mint : near > 0 ? P.white : P.grip;
      turned(x + Math.sin(q) * wide * born, y - 60 * (1 - near) + jolt(t, C.rollback + 0.5, 3, 6) * 10, { ry: q * 0.75 * (near > 0 ? 1 : 0.6), s: s * (live ? 1 + 0.08 * jolt(t, C.rollback + 0.5, 3, 5) : 1) }, () => {
        box(-205, -150, 450, 330, 44, 'rgba(47,74,60,0.22)');
        box(-225, -165, 450, 330, 44, mix(face, P.cape, (1 - near) * 0.18));
        text(`v${i + 1}`, 0, 48, { size: 170, weight: 700, color: P.ink, align: 'center' });
        if (live) {
          drop(150, -150, 92, 42);
          fill(P.ink);
          text('Live', 150, -136, { size: 42, weight: 700, color: P.mint, align: 'center' });
        }
      });
    }
    if (t > C.rollback) {
      // An arrow that runs back around.
      const p = go(t, C.rollback, 0.7, E.io);
      const gone = go(t, C.rollback + 0.35, 0.6, E.io);
      at(x, y + pick(40, 90), () => {
        c.scale(1, 0.3);
        ring(0, 0, pick(900, 500), 40, P.orange, 0.62 - 0.52 * p, 0.62 - 0.52 * gone);
      });
    }
    burst(x, y, t, C.rollback + 0.5, { count: 24, near: 260, far: 760, size: 34, colors: [P.mint, P.amber, P.blue, P.orange], seed: 33 });
  }

  // ---------- Watching over it ----------
  const topic = (word, note, t, from, color, quiet, until = Infinity) => {
    letters(word, pick(110, 76), pick(270, 420), { size: pick(230, 236), weight: 700, color }, t, from, until, { step: 0.04 });
    letters(note, pick(124, 88), pick(366, 514), { size: pick(60, 54), weight: 500, color: quiet }, t, from + 0.2, until, { step: 0.013, spin: 0.2 });
  };
  const PRINTS = ['GET / 200 in 12ms', 'cart c_81 updated, 3 items', 'GET /sale 200 in 18ms', 'cart c_82 created', 'mail sent to customer', 'GET /api/stock 200 in 9ms', 'cart c_82 updated, 1 item', 'POST /api/checkout 200 in 96ms', 'cart c_81 paid, 3 items', 'GET /cup 200 in 11ms', 'cache refreshed, 24 pages'];
  function logs(t) {
    const a = C.topics[0];
    paint(P.ink);
    const wall = (strong) =>
      turned(pick(1290, 640), pick(620, 1120), { rx: 0.5, ry: -0.55, rz: -0.2 + 0.03 * sway(t), s: 1.14 + 0.12 * go(t, a, 2, E.line) }, () => {
        const run = (t - a) * 5.2 + 2;
        for (let k = -9; k < 10; k++) {
          const i = Math.floor(run) + k + 11;
          const line = PRINTS[((i % 11) + 11) % 11];
          const y = (k - (run % 1)) * 92;
          const found = line.startsWith('cart');
          const enter = go(t, a - 0.1 + (k + 9) * 0.025, 0.5);
          const x = -480 + 900 * (1 - enter);
          if (strong && found) box(x - 22, y - 50, 156, 70, 18, P.amber);
          text(line, x, y, { size: 58, mono: true, weight: 500, color: found ? (strong ? P.white : P.mint) : strong ? P.grip : P.fern });
          if (strong && found) text('cart', x, y, { size: 58, mono: true, weight: 500, color: P.ink });
        }
      });
    camera(10 * sway(t), 0, 1.02, 0, () => {
      wall(false);
      const shade = c.createLinearGradient(0, 0, 0, pick(520, 760));
      shade.addColorStop(0, P.ink);
      shade.addColorStop(0.7, `${P.ink}e8`);
      shade.addColorStop(1, `${P.ink}00`);
      c.fillStyle = shade;
      c.fillRect(0, 0, W, pick(520, 760));
      const s = pop(t, a + 0.35, 1.8, 6.5);
      if (s <= 0) return;
      const p = go(t, a + 0.45, 1.5, E.sine);
      const [x, y] = [pick(1060, 350) + 270 * p + 50 * Math.sin(t * 3), pick(840, 1330) - pick(300, 380) * p + 70 * Math.sin(p * 8)];
      at(x, y, () => {
        c.save();
        c.rotate(0.75);
        box(230, -30, 210, 60, 30, P.amber);
        c.restore();
        drop(0, 0, 250, 250, { wobble: 0.03, t: t * 2 });
        fill(P.amber);
        drop(0, 0, 222, 222, { wobble: 0.03, t: t * 2 });
        fill(P.cape);
        c.clip();
        c.scale(1.45, 1.45);
        c.translate(-x, -y);
        wall(true);
      }, { s: Math.max(0, s) });
    });
    topic('Logs', 'search every line your app prints', t, a, P.white, P.mint);
  }
  const SEA = pick(640, 1130); // How high the waves are drawn, and where the ball rides them.
  const RIDER = pick(1290, 620);
  function slope(x, k, when, rise = 1) {
    const u = (x + when * (520 - k * 110)) / 1000;
    const tall = pick(1, 1.25);
    return [0, 60, 130][k] + SEA - 175 * tall * Math.sin(u * 3.1 + k) * rise - 85 * tall * Math.sin(u * 7.3 + k * 2) - 24 * Math.sin(u * 15) + pick(700, 1100) * (1 - rise);
  }
  function metrics(t) {
    const a = C.topics[1];
    paint(P.paper);
    const rise = pop(t, a - 0.15, 1.2, 5);
    const hill = (x, k, when = t) => slope(x, k, when, rise);
    camera(0, 14 * sway(t, 1), 1.03, 0.01 * sway(t), () => {
      for (let i = 0; i < pick(6, 9); i++) {
        c.setLineDash([4, 26]);
        c.beginPath();
        c.moveTo(-100, pick(420, 640) + i * 110);
        c.lineTo(2100, pick(420, 640) + i * 110);
        c.lineWidth = 5;
        c.lineCap = 'round';
        c.strokeStyle = P.grip;
        c.stroke();
        c.setLineDash([]);
      }
      const area = (k, color) => {
        c.beginPath();
        c.moveTo(-100, H + 220);
        for (let x = -100; x <= 2050; x += 20) c.lineTo(x, hill(x, k));
        c.lineTo(2050, H + 220);
        fill(color);
      };
      area(1, P.amber);
      area(2, P.orange);
      area(0, `${P.blue}e6`);
      c.beginPath();
      for (let x = -100; x <= 2050; x += 20) c.lineTo(x, hill(x, 0));
      c.lineWidth = 16;
      c.lineJoin = 'round';
      c.strokeStyle = P.deep;
      c.stroke();
      // The ball rides the wave.
      const x = RIDER;
      const r = 54;
      const tilt = (hill(x + 10, 0) - hill(x - 10, 0)) / 20;
      const y = hill(x, 0) - r - 6;
      for (let k = 1; k < 16; k++) dot(x - k * 24, hill(x - k * 24, 0) - 14 - 2 * k * Math.abs(Math.sin(k + t * 9)), 13 * (1 - k / 16), P.mint);
      at(x, y, () => {
        dot(0, 0, r, P.mint);
        c.rotate(t * 9);
        dot(-r * 0.4, -r * 0.4, r * 0.2, P.white);
      }, { s: pop(t, a + 0.1, 2, 7) });
      const tag = pop(t, a + 0.4, 1.9, 7);
      at(x, y - 150, () => {
        drop(0, 0, 172, 64, { wobble: 0.05, t });
        fill(P.ink);
        c.beginPath();
        c.moveTo(-20, 58);
        c.lineTo(20, 58);
        c.lineTo(0, 88);
        fill(P.ink);
        text(`${Math.max(0, Math.round((SEA + 260 - hill(x, 0, Math.floor((t + 1 / 120) * 10) / 10)) * 0.115) * 10)} / min`, 0, 18, { size: 52, weight: 700, color: P.white, align: 'center' });
      }, { s: Math.max(0, tag), r: tilt * 0.35 });
    });
    topic('Metrics', 'traffic, speed, memory', t, a, P.ink, '#4c6156');
  }
  const CROWD = pick([1330, 560], [540, 935]);
  function visitors(t) {
    const a = C.topics[2];
    paint(P.cape);
    depth(t, P.fern, 0.6, 0, 71);
    const [x, y] = CROWD;
    const total = 128;
    const gather = go(t, C.topics[3] - 0.42, 0.42, E.in);
    camera(0, 0, 1 + 0.05 * go(t, a, 2, E.line), 0, () => {
      ripple(x, y, t, a + 0.05, 700, P.mint, { thick: 60 });
      const breathe = 1 + 0.035 * Math.sin(t * 4);
      for (let i = total - 1; i >= 0; i--) {
        const born = a - 0.12 + i * 0.0075;
        const p = pop(t, born, 1.7, 6.5);
        if (p <= 0) continue;
        const q = i * 2.39996 + (t - a) * 0.55 + gather * 3;
        const r = pick(38.5, 33) * Math.sqrt(i + 0.4) * p * breathe * (1 - gather);
        const size = (15 + 9 * noise(i) + 5 * Math.sin(t * 5 - Math.sqrt(i) * 0.9)) * clamp(p, 0, 1.3);
        dot(x + Math.cos(q) * r, y + Math.sin(q) * r, size, [P.mint, P.white, P.mint, P.amber, P.grip, P.blue, P.mint][i % 7]);
      }
    });
    const n = Math.round(total * go(Math.floor((t + 1 / 120) * 20) / 20, a - 0.12, 1.05, E.sine));
    letters('Visitors', pick(110, 76), pick(270, 420), { size: pick(190, 236), weight: 700, color: P.white }, t, a, Infinity, { step: 0.035 });
    letters('counted without cookies', pick(122, 88), pick(356, 514), { size: 56, weight: 500, color: P.mint }, t, a + 0.2, Infinity, { step: 0.013, spin: 0.2 });
    at(pick(110, 76), pick(830, 1505), () => text(`${n}`, 0, 0, { size: pick(380, 240), weight: 700, color: P.mint }), { s: Math.max(0, pop(t, a + 0.1, 1.8, 7)), r: 0 });
    letters('here right now', pick(126, 500), pick(930, 1500), { size: 60, weight: 500, color: P.white }, t, a + 0.5, Infinity, { step: 0.016, spin: 0.2 });
  }
  function alerts(t) {
    const a = C.topics[3];
    const [down, fixed] = C.alerts;
    const calm = go(t, fixed, 0.45, E.io);
    paint(P.ink);
    const [x, y] = pick([1450, 560], [540, 778]);
    const round = pick(285, 215);
    const color = mix(P.coral, P.mint, calm);
    camera(jolt(t, down, 9, 5) * 16, 0, 1.02, jolt(t, down, 7, 6) * 0.012, () => {
      for (let k = 0; k < 3; k++) ripple(x, y, t, down + k * 0.2, 900, P.coral, { thick: 60, length: 0.9 });
      if (calm > 0) {
        drop(x, y, 2300 * go(t, fixed, 0.7, E.io), 2300 * go(t, fixed, 0.7, E.io), { wobble: 0.1 * (1 - calm), t });
        fill(P.cape);
      }
      for (let k = 0; k < 2; k++) ripple(x, y, t, fixed + k * 0.16, 900, P.mint, { thick: 60, length: 0.9 });
      const s = pop(t, a - 0.16, 1.8, 6.5);
      drop(x, y, round * s, round * s, { wobble: 0.05 + 0.08 * Math.abs(jolt(t, down, 3, 3)), t: t * 2 });
      if (s > 0) fill(color);
      const ringing = jolt(t, down, 4.5, 2.2) * 0.55;
      at(x, y - 130 * (round / 285), () => {
        c.translate(0, 130);
        if (calm > 0.5) {
          const p = go(t, fixed + 0.12, 0.35, E.io);
          c.beginPath();
          c.moveTo(-105, 5);
          c.lineTo(lerp(-105, -30, clamp(p * 2)), lerp(5, 80, clamp(p * 2)));
          if (p > 0.5) c.lineTo(lerp(-30, 110, p * 2 - 1), lerp(80, -80, p * 2 - 1));
          c.lineWidth = 46;
          c.lineCap = c.lineJoin = 'round';
          c.strokeStyle = P.ink;
          c.stroke();
        } else {
          dot(ringing * 90, 112, 34, P.ink);
          c.beginPath();
          c.moveTo(-140, 90);
          c.bezierCurveTo(-90, 40, -105, -20, -95, -60);
          c.bezierCurveTo(-80, -150, 80, -150, 95, -60);
          c.bezierCurveTo(105, -20, 90, 40, 140, 90);
          c.closePath();
          fill(P.ink);
          dot(0, -128, 24, P.ink);
        }
      }, { s: (round / 285) * Math.max(0, s) * (1 - 0.4 * Math.max(0, 1 - Math.abs(t - fixed - 0.2) / 0.12)), r: calm > 0.5 ? 0 : ringing });
      [[down, P.coral, 'shop is down', 'it does not answer'], [fixed, P.mint, 'Solved', 'after 3 minutes']].forEach(([time, tone, title, note], i) => {
        const p = pop(t, time, 1.8, 6.5);
        if (p <= 0) return;
        const yy = lerp(pick(540, 1100), pick(480, 1032), i ? pick(0, 1) : go(t, fixed, 0.4)) + i * pick(280, 246);
        at(pick(110, 100), yy, () => {
          drop(440, 100, 440, 118, { n: 6 });
          fill(calm > 0 && !i ? mix('#1f2b24', P.ink, calm) : i ? P.ink : '#1f2b24');
          dot(120, 100, 46 + 6 * Math.sin(t * 7), tone);
          text(title, 206, 96, { size: 70, weight: 700, color: P.white });
          text(note, 208, 154, { size: 46, weight: 500, color: P.grip });
        }, { sx: Math.max(0, p), sy: Math.max(0, p), r: (1 - p) * -0.35 });
      });
    });
    topic('Alerts', 'when it breaks, and when it is fixed', t, a, P.white, P.grip);
  }

  // ---------- Fast. Precise. Clean. ----------
  const huge = (wide, tall) => ({ size: pick(wide, tall), weight: 700 });
  const middle = (size) => H / 2 + size / 3;
  const FAST = huge(480, 420);
  const PRECISE = huge(420, 268);
  const CLEAN = huge(480, 330);
  function fast(t) {
    const a = C.words[0];
    paint(P.orange);
    for (let i = 0; i < pick(26, 44); i++) {
      const y = noise(i) * H;
      const w = 260 + 620 * noise(i + 3);
      const x = 2300 - (((t - a + 1) * (3400 + 2600 * noise(i + 7)) + noise(i + 11) * 3000) % 3600);
      box(x, y, w, 6 + 20 * noise(i + 5), 13, i % 3 ? '#ff945a' : P.white);
    }
    const p = pop(t, a - 0.16, 1.7, 6.5);
    const leave = go(t, a + 0.68, 0.3, E.in);
    const lean = (1 - p) * 1.6 - leave * 0.9;
    const width = widthOf('Fast.', FAST);
    if (TALL) {
      // More of it above and below, running the other way.
      for (const row of [-2, -1, 1, 2]) {
        const slide = pop(t, a - 0.16 + Math.abs(row) * 0.05, 1.5, 7);
        const drift = (t - a) * 130 * (row % 2 ? -1 : 1);
        at(W / 2 + (1 - slide) * 1800 * (row % 2 ? 1 : -1) + drift, middle(FAST.size) + row * 372, () => text('Fast.', -width / 2, 0, { ...FAST, color: '#f58149' }));
      }
    }
    for (let k = 4; k >= 0; k--) {
      const lag = pop(t - k * 0.03, a - 0.16, 1.7, 6.5);
      const out = go(t - k * 0.02, a + 0.68, 0.3, E.in);
      at(W / 2 - 2100 * (1 - lag) + 2300 * out, middle(FAST.size), () => text('Fast.', -width / 2, 0, { ...FAST, color: k ? mix(P.orange, P.amber, 0.9 - k * 0.18) : P.white }), { skew: lean, sx: 1 + Math.abs(1 - p) * 0.5 });
    }
  }
  function precisely() {
    const word = 'Precise.';
    const spots = places(word, PRECISE);
    const left = (W - spots.at(-1)) / 2;
    const base = H / 2 + PRECISE.size * (150 / 420);
    return { o: PRECISE, word, spots, left, base, cap: PRECISE.size * (298 / 420), stop: [left + (spots[7] + spots[8]) / 2, base - PRECISE.size * (34 / 420)] };
  }
  function precise(t) {
    const a = C.words[1];
    paint(P.paper);
    const { o, word, spots, left, base, cap, stop } = precisely();
    c.fillStyle = '#d5dfd8';
    for (let x = 0; x < W; x += 60) c.fillRect(x + ((t * 20) % 60) * 0, 0, 2, H);
    for (let y = 0; y < H; y += 60) c.fillRect(0, y, W, 2);
    const guide = (p, y) => {
      c.fillStyle = P.orange;
      c.fillRect(W / 2 - W * 0.5 * p, y - 2, W * p, 4);
    };
    guide(go(t, a - 0.32, 0.4, E.io), base);
    guide(go(t, a - 0.26, 0.4, E.io), base - cap);
    [...word].forEach((letter, i) => {
      const p = go(t, a - 0.26 + i * 0.035, 0.32, E.io);
      if (p <= 0) return;
      const half = (spots[i + 1] - spots[i]) / 2;
      const q = [[0, -1], [1, 0], [0, 1], [-1, 0]][i % 4];
      const x = left + spots[i] + half + q[0] * 700 * (1 - p);
      const y = base + q[1] * 900 * (1 - p);
      at(x, y, () => text(letter, -half, 0, { ...o, color: P.ink }));
      const locked = pop(t, a + 0.06 + i * 0.035, 2.6, 10);
      if (locked > 0 && letter !== '.') {
        c.lineWidth = 4;
        c.strokeStyle = P.blue;
        const [bx, by, bw, bh] = [left + spots[i] + 6, base - cap, half * 2 - 12, cap];
        c.strokeRect(bx, by, bw, bh);
        for (const [hx, hy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const s = 11 * locked;
          c.fillStyle = P.white;
          c.fillRect(bx + bw * hx - s, by + bh * hy - s, s * 2, s * 2);
          c.strokeRect(bx + bw * hx - s, by + bh * hy - s, s * 2, s * 2);
        }
      }
    });
    // A cross-hair finds the full stop.
    const p = go(t, a - 0.05, 0.42, E.io);
    const [x, y] = [lerp(pick(300, 160), stop[0], p), lerp(pick(250, 420), stop[1], p)];
    c.fillStyle = P.orange;
    c.fillRect(x - 2, 0, 4, H);
    ring(x, y, 92 - 26 * pop(t, a + 0.36, 2.4, 8), 8, P.orange);
  }
  function clean(t) {
    const a = C.words[2];
    paint(P.mint);
    const reach = pick(420, 720);
    const sweep = lerp(pick(-500, -760), pick(2500, 1900), go(t, a + 0.06, 0.62, E.io));
    // What lies around is swept off the picture.
    for (let i = 0; i < 70; i++) {
      const [x, y] = [noise(i + 200) * (W + 40) - 20, noise(i + 300) * (H + 20) - 10];
      const hit = Math.max(0, sweep - x - pick(-0.6, 0.66) * (y - H / 2));
      const s = (24 + 44 * noise(i + 400)) * pop(t, a - 0.25 + noise(i) * 0.12, 2, 8);
      if (hit > 1500 || s <= 0) continue;
      at(x + hit * 1.15, y - hit * 0.35 * (noise(i + 1) - 0.3), () => {
        const color = [P.cape, P.orange, P.blue, P.white, P.amber][i % 5];
        if (i % 3 === 0) box(-s / 2, -s / 2, s, s, s * 0.2, color);
        else if (i % 3 === 1) dot(0, 0, s / 2, color);
        else ring(0, 0, s / 2, s * 0.24, color);
      }, { r: i + hit * 0.008 });
    }
    const width = widthOf('Clean.', CLEAN);
    c.save();
    c.beginPath();
    c.moveTo(-600, -100);
    c.lineTo(sweep + reach, -100);
    c.lineTo(sweep - reach, H + 120);
    c.lineTo(-600, H + 120);
    c.clip();
    at(W / 2, middle(CLEAN.size), () => text('Clean.', -width / 2, 0, { ...CLEAN, color: P.ink }), { s: 1 + 0.03 * go(t, a + 0.3, 0.8, E.line) });
    c.restore();
    c.beginPath();
    c.moveTo(sweep + reach, -100);
    c.quadraticCurveTo(sweep + 90, H / 2, sweep - reach, H + 120);
    c.quadraticCurveTo(sweep - 70, H / 2, sweep + reach, -100);
    fill(P.white);
    // A glint on what is clean.
    const g = pop(t, a + 0.62, 2, 7) * (1 - go(t, a + 0.95, 0.25, E.in));
    at(W / 2 + width / 2 + pick(10, -20), H / 2 - pick(200, 190), () => {
      c.beginPath();
      for (let i = 0; i < 8; i++) c.lineTo(Math.cos((i * TAU) / 8) * (i % 2 ? 18 : 92), Math.sin((i * TAU) / 8) * (i % 2 ? 18 : 92));
      c.closePath();
      fill(P.white);
    }, { s: Math.max(0, g), r: t * 1.2 });
  }

  // ---------- The end ----------
  const LAST = { swords: C.endSwords, tile: C.endTile, name: C.endName, dot: C.endDot };
  function end(t) {
    paint(P.ink);
    camera(0, 0, 1.0 + 0.035 * go(t, C.endTile, 5, E.line), 0, () => {
      depth(t, P.cape, 0.6, 0, 140);
      ripple(layout().dot[0], layout().dot[1] + 40, t, C.endDot, 900, P.cape, { thick: 90, length: 1 });
      logo(t, LAST, P.white);
      letters('Your apps. Your server.', W / 2, pick(800, 1368), { size: pick(84, 80), weight: 600, color: P.white, align: 'center' }, t, C.endDot + 0.15, Infinity, { step: 0.02 });
      const s = pop(t, C.endDot + 0.9, 1.9, 7);
      const command = 'pnpm stack:up';
      const typed = Math.floor(clamp((t - C.endDot - 1.1) / 0.7) * command.length);
      at(W / 2, pick(930, 1458), () => {
        drop(0, 0, 250, 54, { wobble: 0.04, t });
        fill(P.cape);
        const m = { size: 46, mono: true, weight: 500, color: P.mint };
        text(command.slice(0, typed), -widthOf(command, m) / 2, 15, m);
        if (typed < command.length || (t * 2) % 1 < 0.6) box(-widthOf(command, m) / 2 + typed * widthOf('m', m) + 4, -22, 22, 44, 5, P.mint);
      }, { s: Math.max(0, s) });
    });
  }

  // ---------- Cuts ----------
  /** Draws something as two halves that slide along a cut and then fly apart. */
  function sliced(look, t, cut, { x = W / 2, y = H / 2, reach = 1150, far = 1500, fade = false } = {}) {
    if (t < cut.slash) return look();
    const angle = ((40 * Math.PI) / 180) * cut.dir;
    const [ax, ay] = [Math.sin(angle), -Math.cos(angle)]; // Along the blade.
    const [nx, ny] = [-ay, ax]; // Away from it.
    const passed = go(t, cut.slash + 0.04, 0.12) * reach * 0.024;
    const p = clamp((t - cut.apart) / 0.6);
    const away = far * E.in(p);
    if (p < 1) {
      for (const side of [-1, 1]) {
        c.save();
        if (fade) c.globalAlpha *= 1 - E.in(p);
        c.translate(side * (nx * away + ax * (passed + away * 0.3)), side * (ny * away + ay * (passed + away * 0.3)) + (fade ? 260 * p * p : 0));
        c.translate(x, y);
        c.rotate(side * p * p * 0.35);
        c.translate(-x, -y);
        const r = reach * 3;
        c.beginPath();
        c.moveTo(x + ax * r, y + ay * r);
        c.lineTo(x + ax * r + nx * side * r, y + ay * r + ny * side * r);
        c.lineTo(x - ax * r + nx * side * r, y - ay * r + ny * side * r);
        c.lineTo(x - ax * r, y - ay * r);
        c.clip();
        look();
        c.restore();
      }
    }
    const [tip, tail] = [go(t, cut.slash, 0.13, E.soft), go(t, cut.slash + 0.08, 0.28, E.io)];
    if (tip <= 0 || tail >= 1) return;
    const [from, to] = [lerp(-reach, reach, tail), lerp(-reach, reach, tip)];
    const m = lerp(from, to, 0.6);
    const wide = Math.min(30, reach * 0.06);
    c.beginPath();
    c.moveTo(x + ax * from, y + ay * from);
    c.quadraticCurveTo(x + ax * m + nx * wide, y + ay * m + ny * wide, x + ax * to, y + ay * to);
    c.quadraticCurveTo(x + ax * m - nx * wide, y + ay * m - ny * wide, x + ax * from, y + ay * from);
    fill(P.white);
  }

  /** What follows what, and how. */
  const SCENES = [
    { draw: push },
    { draw: deployment, at: C.splash, length: 0.6, how: (t, next) => iris(t, C.splash - 0.06, 0.62, W / 2, H + 20, [P.mint, P.fern], next, E.sine) },
    { draw: swapping, at: C.swap, length: 0.6, how: (t, next) => flood(t, C.swap - 0.42, 0.6, -0.5, [P.white, P.fern], next) },
    { draw: previews, at: C.tree, length: 0.6, how: (t, next) => flood(t, C.tree - 0.42, 0.6, 2.5, [P.mint, P.amber], next) },
    { draw: logs, at: C.topics[0], length: 0.6, how: (t, next) => iris(t, C.topics[0] - 0.42, 0.6, ...pick([960, 690], [540, 960]), [P.mint, P.cape], next) },
    { draw: metrics, at: C.topics[1], length: 0.6, how: (t, next) => flood(t, C.topics[1] - 0.42, 0.6, -Math.PI / 2, [P.amber, P.blue], next) },
    { draw: visitors, at: C.topics[2], length: 0.6, how: (t, next) => iris(t, C.topics[2] - 0.42, 0.6, ...pick([1290, 870], [RIDER, slope(RIDER, 0, 31.62) - 60]), [P.mint, P.fern], next) },
    { draw: alerts, at: C.topics[3], length: 0.6, how: (t, next) => iris(t, C.topics[3] - 0.42, 0.55, ...CROWD, [P.coral], next) },
    { draw: fast, at: C.words[0], length: 0.5, how: (t, next) => flood(t, C.words[0] - 0.42, 0.5, 0.2, [P.white, P.amber], next) },
    { draw: precise, at: C.words[1], length: 0.5, how: (t, next) => flood(t, C.words[1] - 0.42, 0.5, 0.2, [P.ink], next) },
    { draw: clean, at: C.words[2], length: 0.5, how: (t, next) => iris(t, C.words[2] - 0.32, 0.5, ...pick([1540, 656], precisely().stop), [P.orange, P.white], next) },
  ];
  function draw(context, t) {
    c = use(context);
    c.fillStyle = P.ink;
    c.fillRect(0, 0, W, H);
    const [one, two] = C.slashes;
    if (t >= one) {
      end(t);
      const first = { slash: one, apart: C.apart, dir: 1 };
      const second = { slash: two, apart: C.apart, dir: -1 };
      if (t < C.apart + 0.6) sliced(() => sliced(() => clean(t), t, first), t, second);
      return;
    }
    const i = SCENES.findLastIndex((s) => !s.at || t >= s.at - 0.44);
    const scene = SCENES[i];
    if (scene.at && t < scene.at + scene.length + 0.2) {
      SCENES[i - 1].draw(t);
      scene.how(t, () => scene.draw(t));
    } else scene.draw(t);
  }

  /** Paints a frame as a camera would see it: the average of moments while the shutter is open. */
  function expose(context, buffer, t, { shutter = 1 / 110, moments = 1 } = {}) {
    const b = buffer.getContext('2d', { alpha: false });
    for (let k = 0; k < moments; k++) {
      b.setTransform(buffer.width / W, 0, 0, buffer.height / H, 0, 0);
      draw(b, Math.max(0, t + shutter * (k / moments - 0.5)));
      context.globalAlpha = 1 / (k + 1);
      context.drawImage(buffer, 0, 0);
    }
    context.globalAlpha = 1;
  }
  globalThis.FILM = { W, H, length: C.length, draw, expose };
})();
