/* Movement. Everything is worked out from the time alone, so any frame can be drawn at any moment, in any order. */
globalThis.M = (() => {
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, p) => a + (b - a) * p;

  // ---------- Curves ----------
  const E = {
    out: (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x)),
    soft: (x) => 1 - (1 - x) ** 3,
    in: (x) => x ** 3,
    io: (x) => (x < 0.5 ? 16 * x ** 5 : 1 - (-2 * x + 2) ** 5 / 2),
    sine: (x) => 0.5 - 0.5 * Math.cos(Math.PI * x),
    line: (x) => x,
  };
  /** From 0 to 1, starting at a second and taking a while. */
  const go = (t, from, length, ease = E.out) => ease(clamp((t - from) / length));
  /** A spring from 0 to 1. swings: how many a second. calm: 1 does not overshoot at all. */
  function spring(t, from, swings = 1.8, calm = 0.72) {
    const u = t - from;
    if (u <= 0) return 0;
    const w = Math.PI * 2 * swings;
    if (calm >= 1) return 1 - Math.exp(-w * u) * (1 + w * u);
    const wd = w * Math.sqrt(1 - calm * calm);
    return 1 - Math.exp(-calm * w * u) * (Math.cos(wd * u) + ((calm * w) / wd) * Math.sin(wd * u));
  }
  /** A bump that jumps up at a second and dies away. */
  const kick = (t, at, fade = 6) => (t < at ? 0 : Math.exp(-fade * (t - at)));
  const shake = (t, at, swings = 11, fade = 9) => kick(t, at, fade) * Math.sin((t - at) * Math.PI * 2 * swings);

  function mixColor(a, b, p) {
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const [x, y] = [rgb(a), rgb(b)];
    return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], clamp(p)))).join(' ')})`;
  }
  const mixRect = (a, b, p) => Object.fromEntries(Object.keys(a).map((k) => [k, lerp(a[k], b[k], p)]));

  // ---------- Elements ----------
  /** h('div.panel', { style }, child, 'text') */
  function h(name, props = {}, ...children) {
    const [tag, ...classes] = name.split('.');
    const element = document.createElement(tag || 'div');
    element.className = classes.join(' ');
    const { style, html, ...rest } = props;
    if (style) Object.assign(element.style, style);
    if (html !== undefined) element.innerHTML = html;
    for (const [key, value] of Object.entries(rest)) element.setAttribute(key, value);
    element.append(...children.flat().filter((c) => c !== undefined && c !== null));
    return element;
  }
  // Everything that has ever moved. The renderer asks how far these go while the shutter is open.
  const moving = new Set();
  function set(element, { x = 0, y = 0, z = 0, s = 1, sx = s, sy = s, r = 0, rx = 0, ry = 0, o } = {}) {
    let value = `translate3d(${x.toFixed(3)}px,${y.toFixed(3)}px,${z.toFixed(3)}px)`;
    if (r) value += ` rotate(${r.toFixed(4)}deg)`;
    if (rx) value += ` rotateX(${rx.toFixed(4)}deg)`;
    if (ry) value += ` rotateY(${ry.toFixed(4)}deg)`;
    if (sx !== 1 || sy !== 1) value += ` scale(${sx.toFixed(5)},${sy.toFixed(5)})`;
    element.style.transform = value;
    if (o !== undefined) {
      element.style.opacity = clamp(o).toFixed(4);
      element.style.visibility = o <= 0.001 ? 'hidden' : 'inherit';
    }
    moving.add(element);
  }
  function place(element, { x, y, w, h: height, r }, more = {}) {
    Object.assign(element.style, { width: `${w.toFixed(3)}px`, height: `${height.toFixed(3)}px` });
    if (r !== undefined) element.style.borderRadius = `${r.toFixed(3)}px`;
    set(element, { x, y, ...more });
  }
  const show = (element, on) => (element.style.visibility = on ? 'inherit' : 'hidden');

  // ---------- The cut: everything is sliced at the angle of the swords in the mark ----------
  const ANGLE = (40 * Math.PI) / 180;
  const ALONG = [Math.sin(ANGLE), -Math.cos(ANGLE)];
  const ACROSS = [Math.cos(ANGLE), Math.sin(ANGLE)];
  const SLANT = Math.tan(ANGLE);

  /** Shows an element up to a slanted edge. p: how much is shown. from: the side it starts at. */
  function reveal(element, w, height, p, from = 'left', bleed = 0) {
    if (p >= 1) return void (element.style.clipPath = 'none');
    const lean = height * SLANT;
    const edge = lerp(-bleed, w + lean + bleed, p);
    const [top, low, b] = [-bleed, height + bleed, bleed + 1];
    const points = from === 'left'
      ? [[-b, top], [edge, top], [edge - lean, low], [-b, low]]
      : [[w + b, top], [w - edge + lean, top], [w - edge, low], [w + b, low]];
    element.style.clipPath = `polygon(${points.map(([x, y]) => `${x.toFixed(2)}px ${y.toFixed(2)}px`).join(',')})`;
  }

  /**
   * Slices something in two. halves: two copies of it, on top of each other. It is cut through (cx, cy) in its own space.
   * The blade passes just before `at`; then the halves slip along the edge and fall apart.
   */
  function slice(t, at, { halves, blade, cx, cy, reach = 2600, far = 1500, slip = 10, hold = 0.1, length = 0.5, drop = 0, turn = 0 }) {
    const p = go(t, at + hold, length, E.in);
    const shift = slip * go(t, at, 0.12);
    halves.forEach((half, i) => {
      const side = i ? 1 : -1;
      if (t < at) {
        half.style.clipPath = 'none';
        set(half, { o: i ? 0 : 1 });
        return;
      }
      const corner = (a, b) => `${(cx + ALONG[0] * a + ACROSS[0] * b).toFixed(2)}px ${(cy + ALONG[1] * a + ACROSS[1] * b).toFixed(2)}px`;
      half.style.clipPath = `polygon(${[corner(-reach, 0), corner(reach, 0), corner(reach, side * reach), corner(-reach, side * reach)].join(',')})`;
      half.style.transformOrigin = `${cx}px ${cy}px`;
      set(half, {
        x: side * (ACROSS[0] * p * far - ALONG[0] * (shift + p * far * 0.25)),
        y: side * (ACROSS[1] * p * far - ALONG[1] * (shift + p * far * 0.25)) + p * drop,
        r: side * p * turn,
        o: p >= 1 ? 0 : 1,
      });
    });
    if (blade) {
      // A sliver of light that runs along the edge.
      const run = go(t, at - 0.1, 0.16, E.soft);
      const thin = 1 - go(t, at, 0.22, E.soft);
      const on = t > at - 0.1 && thin > 0;
      show(blade, on);
      if (on) {
        const [a, b] = [-reach, lerp(-reach, reach, run)];
        const mid = lerp(a, b, 0.7);
        const point = (k, wide) => `${(cx + ALONG[0] * k + ACROSS[0] * wide).toFixed(2)}px ${(cy + ALONG[1] * k + ACROSS[1] * wide).toFixed(2)}px`;
        blade.style.clipPath = `polygon(${[point(b, 0), point(mid, 7 * thin), point(a, 0), point(mid, -7 * thin)].join(',')})`;
      }
    }
  }

  // ---------- Words ----------
  /** A line of type whose words are uncovered one after the other by a slanted edge. */
  function words(text, className = '', style = {}) {
    const parts = text.split(' ').map((word) => h('span.word', {}, word));
    const element = h(`div.line${className ? `.${className}` : ''}`, { style }, parts);
    let sizes;
    element.move = (t, from, until = Infinity, { step = 0.07, length = 0.6 } = {}) => {
      const on = t >= [from].flat()[0] && t < until + 0.5 + parts.length * step;
      show(element, on);
      if (!on) return;
      sizes ??= parts.map((p) => [p.offsetWidth, p.offsetHeight]);
      parts.forEach((part, i) => {
        const [w, height] = sizes[i];
        const start = Array.isArray(from) ? from[i] : from + i * step;
        const p = go(t, start, length);
        const q = go(t, until + i * step * 0.4, 0.34, E.in);
        if (q > 0) reveal(part, w, height, 1 - q, 'right', 10);
        else reveal(part, w, height, p, 'left', 10);
        set(part, { x: height * (-0.35 * (1 - p) + 0.3 * q) });
      });
    };
    return element;
  }

  /** How many pixels the fastest thing moves between two moments. */
  function distance(first, second) {
    const look = () => {
      const all = new Map();
      for (const element of moving) {
        if (!element.isConnected || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        const r = element.getBoundingClientRect();
        if (r.right < 0 || r.bottom < 0 || r.left > 1920 || r.top > 1080) continue;
        all.set(element, r);
      }
      return all;
    };
    first();
    const a = look();
    second();
    let most = 0;
    for (const [element, r] of look()) {
      const o = a.get(element);
      if (!o) continue;
      const d = (k, l) => Math.abs(r[k] - o[k]) + Math.abs(r[l] - o[l]);
      // Things that grow far beyond the frame move fast where nobody sees it.
      most = Math.max(most, Math.min(d('left', 'top'), 90), Math.min(d('right', 'bottom'), 90));
    }
    return most;
  }
  return { clamp, lerp, E, go, spring, kick, shake, mixColor, mixRect, h, set, place, show, reveal, slice, words, distance, ANGLE, ALONG, ACROSS, SLANT };
})();
