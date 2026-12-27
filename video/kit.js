/* Movement and shapes the film is made of. Everything depends only on the time it is given. */
globalThis.KIT = (() => {
  // Tall is for phones, such as Reels: 9 by 16.
  const TALL = globalThis.TALL === true;
  const [W, H] = TALL ? [1080, 1920] : [1920, 1080];
  const TAU = Math.PI * 2;
  // From the dashboard: the green of the mark and the colours of its states and charts.
  const P = { ink: '#0b110e', moss: '#16241c', cape: '#2f4a3c', fern: '#46705a', mint: '#6fdc92', grip: '#c9d6cd', paper: '#f5f8f4', white: '#ffffff', amber: '#f2ad4b', orange: '#f0702d', coral: '#ff6b73', blue: '#2f86ea', deep: '#17529a' };

  // ---------- Movement ----------
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, p) => a + (b - a) * p;
  const E = {
    line: (x) => x,
    out: (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x)),
    soft: (x) => 1 - (1 - x) ** 3,
    in: (x) => x ** 3,
    io: (x) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2),
    sine: (x) => 0.5 - 0.5 * Math.cos(Math.PI * x),
    // Goes back a little first, as if to gather strength.
    wind: (x) => 2.6 * x ** 3 - 1.6 * x ** 2,
  };
  const go = (t, from, length, ease = E.out) => ease(clamp((t - from) / length));
  /** A spring from 0 to 1. swings: how many times a second. calm: how fast it settles. */
  function pop(t, from, swings = 2.1, calm = 8) {
    const u = t - from;
    if (u <= 0) return 0;
    const w = TAU * swings;
    return 1 - Math.exp(-calm * u) * (Math.cos(w * u) + (calm / w) * Math.sin(w * u));
  }
  /** A shiver that starts at once and dies away. */
  const jolt = (t, at, swings = 4, calm = 7) => (t < at ? 0 : Math.exp(-calm * (t - at)) * Math.sin(TAU * swings * (t - at)));
  /** Values at moments: keys are [time, value, ease into it]. */
  function keys(t, list) {
    if (t <= list[0][0]) return list[0][1];
    for (let i = 1; i < list.length; i++) {
      const [at, value, ease = E.io] = list[i];
      if (t < at) return lerp(list[i - 1][1], value, ease((t - list[i - 1][0]) / (at - list[i - 1][0])));
    }
    return list.at(-1)[1];
  }
  const noise = (n) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const sway = (t, seed = 0) => 0.6 * Math.sin(t * 1.1 + seed) + 0.4 * Math.sin(t * 1.9 + seed * 2.3);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (a, b, p) => {
    const [x, y] = [rgb(a), rgb(b)];
    return `#${x.map((v, i) => Math.round(lerp(v, y[i], clamp(p))).toString(16).padStart(2, '0')).join('')}`;
  };

  // ---------- Drawing ----------
  let c;
  const use = (context) => (c = context);
  function at(x, y, draw, { s = 1, sx = s, sy = s, r = 0, skew = 0, a = 1 } = {}) {
    if (!sx || !sy || a <= 0) return;
    c.save();
    c.translate(x, y);
    if (r) c.rotate(r);
    if (skew) c.transform(1, 0, skew, 1, 0, 0);
    c.scale(sx, sy);
    c.globalAlpha *= clamp(a);
    draw();
    c.restore();
  }
  /** A flat thing turned in space, seen without perspective. */
  function turned(x, y, { rx = 0, ry = 0, rz = 0, s = 1 }, draw) {
    c.save();
    c.translate(x, y);
    c.rotate(rz);
    c.transform(Math.cos(ry) * s, Math.sin(rx) * Math.sin(ry) * s, 0, Math.cos(rx) * s, 0, 0);
    draw();
    c.restore();
  }
  const fill = (color) => {
    c.fillStyle = color;
    c.fill();
  };
  const paint = (color) => {
    c.fillStyle = color;
    c.fillRect(-W * 2, -H * 2, W * 5, H * 5);
  };
  function dot(x, y, r, color) {
    if (r <= 0) return;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    fill(color);
  }
  function ring(x, y, r, thick, color, from = 0, to = 1) {
    if (thick <= 0 || r <= 0 || to <= from) return;
    c.beginPath();
    c.arc(x, y, r, from * TAU - TAU / 4, to * TAU - TAU / 4);
    c.lineWidth = thick;
    c.lineCap = to - from < 1 ? 'round' : 'butt';
    c.strokeStyle = color;
    c.stroke();
  }
  function box(x, y, w, h, r, color) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    fill(color);
  }
  /** Anything from a ball or pill (n 2) to a rounded box (n 5) that can wobble like a drop. */
  function drop(x, y, a, b = a, { n = 2, wobble = 0, t = 0, seed = 0 } = {}) {
    const r = Math.min(a, b) * lerp(1, 0.44, clamp((n - 2) / 3.2));
    const sway = wobble * Math.min(a, b);
    c.beginPath();
    const point = (px, py, q) => {
      const s = Math.atan2(py / b, px / a);
      const k = sway * (0.5 * Math.sin(3 * s + t * 5 + seed) + 0.32 * Math.sin(2 * s - t * 3.7 + seed * 2) + 0.18 * Math.sin(5 * s + t * 7 + seed));
      c.lineTo(x + px + Math.cos(q) * k, y + py + Math.sin(q) * k);
    };
    // Around the four corners, with points on the sides between them.
    const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    corners.forEach(([sx, sy], i) => {
      const [cx, cy] = [sx * (a - r), sy * (b - r)];
      for (let k = 0; k <= 22; k++) {
        const q = (i + k / 22) * (TAU / 4);
        point(cx + Math.cos(q) * r, cy + Math.sin(q) * r, q);
      }
      const q = (i + 1) * (TAU / 4);
      const [nx, ny] = corners[(i + 1) % 4];
      const [ex, ey] = [nx * (a - r), ny * (b - r)];
      if (sway) for (let k = 1; k < 10; k++) point(lerp(cx, ex, k / 10) + Math.cos(q) * r, lerp(cy, ey, k / 10) + Math.sin(q) * r, q);
    });
    c.closePath();
  }
  /** The skin between two drops that are near each other. */
  function bond(x1, y1, r1, x2, y2, r2, reach, color) {
    const d = Math.hypot(x2 - x1, y2 - y1);
    if (d > reach || d <= Math.abs(r1 - r2) || r1 <= 0 || r2 <= 0) return;
    const [u1, u2] = d < r1 + r2 ? [Math.acos((r1 * r1 + d * d - r2 * r2) / (2 * r1 * d)), Math.acos((r2 * r2 + d * d - r1 * r1) / (2 * r2 * d))] : [0, 0];
    const base = Math.atan2(y2 - y1, x2 - x1);
    const spread = Math.acos((r1 - r2) / d);
    const v = 0.5 * (1 - 0.5 * (d / reach));
    const [a1, a2] = [u1 + (spread - u1) * v, Math.PI - u2 - (Math.PI - u2 - spread) * v];
    const on = (x, y, r, a) => [x + Math.cos(a) * r, y + Math.sin(a) * r];
    const [p1, p2, p3, p4] = [on(x1, y1, r1, base + a1), on(x1, y1, r1, base - a1), on(x2, y2, r2, base + a2), on(x2, y2, r2, base - a2)];
    const pull = Math.min(v * 2.4, Math.hypot(p1[0] - p3[0], p1[1] - p3[1]) / (r1 + r2)) * Math.min(1, (d * 2) / (r1 + r2));
    const [h1, h2] = [r1 * pull, r2 * pull];
    c.beginPath();
    c.moveTo(...p1);
    c.bezierCurveTo(...on(...p1, h1, base + a1 - TAU / 4), ...on(...p3, h2, base + a2 + TAU / 4), ...p3);
    c.lineTo(...p4);
    c.bezierCurveTo(...on(...p4, h2, base - a2 - TAU / 4), ...on(...p2, h1, base - a1 + TAU / 4), ...p2);
    fill(color);
  }
  /** A ball that knows its way: it stretches with its speed and leaves a tail. */
  function ball(way, t, r, color, { tail = 0.1, squash = 0 } = {}) {
    if (r <= 0) return;
    const [x, y] = way(t);
    const [ox, oy] = way(t - 0.012);
    const speed = Math.hypot(x - ox, y - oy) / 0.012;
    if (tail && speed > 300) {
      for (let i = 40; i > 0; i--) {
        const [px, py] = way(t - (tail * i) / 40);
        dot(px, py, r * 0.88 * (1 - i / 41), color);
      }
    }
    const long = 1 + Math.min(0.45, speed / 7000);
    at(x, y + r * squash, () => {
      const turn = speed > 60 ? Math.atan2(y - oy, x - ox) : 0;
      c.rotate(turn);
      c.scale(long, 1 / long);
      c.rotate(-turn);
      dot(0, 0, r, color);
      dot(-r * 0.32, -r * 0.36, r * 0.2, 'rgba(255,255,255,0.55)');
    }, { sx: 1 + squash * 0.8, sy: 1 - squash });
  }

  // ---------- Bursts ----------
  function burst(x, y, t, from, { count = 14, near = 60, far = 260, colors = [P.white], size = 16, length = 0.7, seed = 0, shapes = true } = {}) {
    const p = (t - from) / length;
    if (p <= 0 || p >= 1) return;
    for (let i = 0; i < count; i++) {
      const a = ((i + noise(i + seed) * 0.7) / count) * TAU;
      const r = lerp(near, far * (0.55 + 0.6 * noise(i + seed + 9)), E.soft(p));
      const s = size * (0.5 + noise(i + seed + 5)) * (1 - E.in(p));
      const color = colors[i % colors.length];
      at(x + Math.cos(a) * r, y + Math.sin(a) * r, () => {
        const kind = shapes ? i % 4 : 0;
        if (kind === 0) {
          c.rotate(a);
          box(-s * 1.6 * (1 - p), -s * 0.22, s * 3.2 * (1 - p), s * 0.44, s * 0.22, color);
        } else if (kind === 1) dot(0, 0, s * 0.6, color);
        else if (kind === 2) ring(0, 0, s * 0.7, s * 0.3, color);
        else {
          c.rotate(p * 5 + i);
          c.beginPath();
          for (const q of [0, 1, 2]) c.lineTo(Math.cos((q * TAU) / 3) * s, Math.sin((q * TAU) / 3) * s);
          c.closePath();
          fill(color);
        }
      });
    }
  }
  function ripple(x, y, t, from, far, color, { thick = 40, length = 0.8 } = {}) {
    const p = (t - from) / length;
    if (p > 0 && p < 1) ring(x, y, far * E.soft(p), thick * (1 - p) ** 1.6, color);
  }

  // ---------- Text ----------
  function font({ size, weight = 700, mono, track = -0.035 }) {
    c.font = `${weight} ${size}px ${mono ? 'GeistMono' : 'Geist'}`;
    c.letterSpacing = `${mono ? 0 : size * track}px`;
    c.textBaseline = 'alphabetic';
  }
  const known = new Map();
  /** Where each letter starts, and the width of all. */
  function places(string, options) {
    const id = `${string}|${options.size}|${options.weight}|${options.mono}|${options.track}`;
    if (!known.has(id)) {
      c.save();
      font(options);
      c.textAlign = 'left';
      known.set(id, Array.from({ length: string.length + 1 }, (_, i) => c.measureText(string.slice(0, i)).width));
      c.restore();
    }
    return known.get(id);
  }
  const widthOf = (string, options) => places(string, options).at(-1);
  function text(string, x, y, options) {
    c.save();
    font(options);
    c.textAlign = options.align ?? 'left';
    c.fillStyle = options.color;
    c.globalAlpha *= options.alpha ?? 1;
    c.fillText(string, x, y);
    c.restore();
  }
  /** Letters that spring in one after the other, and are thrown out again. */
  function letters(string, x, y, options, t, from, until = Infinity, { step = 0.028, rise = 0.9, spin = 0.5 } = {}) {
    if (t < from) return;
    const spots = places(string, options);
    const left = x - (options.align === 'center' ? spots.at(-1) / 2 : 0);
    const { size } = options;
    [...string].forEach((letter, i) => {
      if (letter === ' ') return;
      const p = pop(t, from + i * step, 2, 9);
      const q = go(t, until + i * step * 0.5, 0.28, E.in);
      if (p <= 0 || q >= 1) return;
      const half = (spots[i + 1] - spots[i]) / 2;
      at(left + spots[i] + half, y + size * rise * (1 - p) - size * 1.1 * q - size * 0.35, () => text(letter, -half, size * 0.35, { ...options, align: 'left' }), {
        sx: Math.max(0, lerp(0.4, 1, p) * (1 - q)),
        sy: Math.max(0, lerp(0.2, 1, p) * (1 - q)),
        r: spin * (1 - p) * (i % 2 ? 1 : -1) - q * 0.5,
        a: p * 4,
      });
    });
  }

  // ---------- The mark, from apps/web/src/components/mark.tsx ----------
  const BLADE = new Path2D('M13.8 3.6 18.2 -0.4V21H13.8Z');
  const NICKS = new Path2D('M13.2 8.9 18.8 3.8M13.2 14.2 18.8 9.1');
  const GRIP = new Path2D('M12 21H20V23.4H17.8V30.6H14.2V23.4H12Z');
  function sword(x, y, scale, side, angle, away = 0, ghost) {
    c.save();
    c.translate(x, y - 1.4 * scale);
    c.scale(scale * side, scale);
    c.rotate((angle * Math.PI) / 180);
    c.translate(-16, -13.6 + away);
    if (ghost) {
      c.fillStyle = ghost;
      c.fill(BLADE);
      c.fill(GRIP);
    } else {
      c.strokeStyle = P.cape;
      c.lineWidth = 1.3;
      c.fillStyle = P.white;
      c.fill(BLADE);
      c.stroke(BLADE);
      c.lineWidth = 1.2;
      c.stroke(NICKS);
      c.lineWidth = 1.3;
      c.fillStyle = P.grip;
      c.fill(GRIP);
      c.stroke(GRIP);
    }
    c.restore();
  }

  // ---------- From one scene to the next ----------
  /** Coloured waves run over the picture. The last one carries the next scene. */
  function flood(t, from, length, turn, colors, next) {
    [...colors, null].forEach((color, i) => {
      const p = go(t, from + i * 0.075, length, E.io);
      if (p <= 0) return;
      const swell = 150 * Math.sin(Math.PI * p);
      c.save();
      c.translate(W / 2, H / 2);
      c.rotate(turn);
      c.beginPath();
      c.moveTo(-2400, -1500);
      for (let y = -1500; y <= 1500; y += 15) c.lineTo(lerp(-1350, 1350, p) + swell * (Math.sin(y / 210 + t * 4 + i) + 0.45 * Math.sin(y / 95 - t * 6 + i * 2)), y);
      c.lineTo(-2400, 1500);
      c.closePath();
      c.rotate(-turn);
      c.translate(-W / 2, -H / 2);
      if (color) fill(color);
      else {
        c.clip();
        next();
      }
      c.restore();
    });
  }
  /** The same, but growing from a point. */
  function iris(t, from, length, x, y, colors, next, ease = E.io) {
    [...colors, null].forEach((color, i) => {
      const p = go(t, from + i * 0.075, length, ease);
      if (p <= 0) return;
      const r = lerp(0.1, 2300, p);
      c.save();
      drop(x, y, r, r, { wobble: 0.16 * (1 - p), t: t * 1.6, seed: i });
      if (color) fill(color);
      else {
        c.clip();
        next();
      }
      c.restore();
    });
  }
  return { TALL, W, H, TAU, P, clamp, lerp, E, go, pop, jolt, keys, noise, sway, mix, use, at, turned, fill, paint, dot, ring, box, drop, bond, ball, burst, ripple, places, widthOf, text, letters, sword, flood, iris };
})();
