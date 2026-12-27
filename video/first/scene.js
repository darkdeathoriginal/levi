/* The whole film as one function: draw(ctx, t) paints the picture at second t and keeps nothing in between. */
(() => {
  const C = globalThis.CUES;
  const W = 1920;
  const H = 1080;

  // The dashboard's own colours, from apps/web/src/app/globals.css. As there, a colour only ever means a state.
  const LIGHT = { page: '#fafafa', panel: '#ffffff', hover: '#f1f1f1', line: '#e6e6e6', strong: '#cfcfcf', ink: '#171717', muted: '#5f5f5f', link: '#0060c7', good: '#17753a', wait: '#9a4a00', bad: '#c2222b', s1: '#257de0', s2: '#f47230' };
  const DARK = { page: '#000000', panel: '#0a0a0a', hover: '#1c1c1c', line: '#2a2a2a', strong: '#404040', ink: '#ededed', muted: '#a0a0a0', link: '#5cabff', good: '#5fc77d', wait: '#f2ad4b', bad: '#ff7078', s1: '#338ced', s2: '#e76624' };
  const CAPE = '#2f4a3c';

  // ---------- Movement ----------
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, p) => a + (b - a) * p;
  const E = {
    line: (x) => x,
    out: (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x)),
    soft: (x) => 1 - (1 - x) ** 3,
    in: (x) => x ** 3,
    io: (x) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2),
    back: (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2,
  };
  /** 0 before `from`, 1 after `from + length`. */
  const go = (t, from, length, ease = E.out) => ease(clamp((t - from) / length));
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (a, b, p) => {
    const [x, y] = [rgb(a), rgb(b)];
    return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], clamp(p)))).join(',')})`;
  };
  const noise = (n) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  // ---------- Drawing ----------
  let c;
  const saved = (draw) => {
    c.save();
    draw();
    c.restore();
  };
  const font = ({ size, weight = 500, mono }) => {
    c.font = `${weight} ${size}px ${mono ? 'GeistMono' : 'Geist'}`;
    c.letterSpacing = `${mono ? 0 : size > 40 ? -size * 0.035 : -size * 0.01}px`;
  };
  function text(string, x, y, options) {
    const { color, align = 'left', alpha = 1 } = options;
    if (alpha <= 0) return;
    saved(() => {
      font(options);
      c.textAlign = align;
      c.fillStyle = color;
      c.globalAlpha *= alpha;
      c.fillText(string, x, y);
    });
  }
  const widthOf = (string, options) => {
    c.save();
    font(options);
    const { width } = c.measureText(string);
    c.restore();
    return width;
  };
  /** Text that rises out of a line and leaves over it. shown: 0 is below, 1 is there. gone: 1 is above. */
  function rise(string, x, y, options, shown, gone = 0) {
    if (shown <= 0 || gone >= 1) return;
    const { size } = options;
    saved(() => {
      c.beginPath();
      c.rect(-W, y - size * 1.02, W * 4, size * 1.32);
      c.clip();
      text(string, x, y + size * 1.35 * (1 - shown) - size * 1.35 * gone, options);
    });
  }
  /** The same, one word after the other. */
  function words(string, x, y, options, t, from, until = Infinity) {
    const parts = string.split(' ');
    let before = '';
    parts.forEach((word, i) => {
      const left = x + widthOf(before, options);
      rise(word, left, y, options, go(t, from + i * 0.06, 0.6), go(t, until + i * 0.025, 0.3, E.in));
      before += `${word} `;
    });
  }
  function box(x, y, w, h, r, fill, stroke, thick = 2) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = thick;
      c.stroke();
    }
  }
  function dot(x, y, r, color) {
    if (r <= 0) return;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
  }
  function icon(path, x, y, size, color) {
    saved(() => {
      c.translate(x, y);
      c.scale(size / 24, size / 24);
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.lineCap = c.lineJoin = 'round';
      c.stroke(path);
    });
  }
  const ring = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  // From Lucide, as in the dashboard.
  const BRANCH = new Path2D(`M15 6a9 9 0 0 0-9 9V3${ring(18, 6, 3)}${ring(6, 18, 3)}`);
  const PULL = new Path2D(`${ring(18, 18, 3)}${ring(6, 6, 3)}M13 6h3a2 2 0 0 1 2 2v7M6 9v12`);
  const SEARCH = new Path2D(`m21 21-4.34-4.34${ring(11, 11, 8)}`);

  // The mark, from apps/web/src/components/mark.tsx.
  const BLADE = new Path2D('M13.8 3.6 18.2 -0.4V21H13.8Z');
  const NICKS = new Path2D('M13.2 8.9 18.8 3.8M13.2 14.2 18.8 9.1');
  const GRIP = new Path2D('M12 21H20V23.4H17.8V30.6H14.2V23.4H12Z');
  /** side: -1 or 1. away: how far the sword still is from its place, along its blade. */
  function sword(x, y, scale, side, angle, away) {
    saved(() => {
      c.translate(x, y - 1.4 * scale);
      c.scale(scale * side, scale);
      c.rotate((angle * Math.PI) / 180);
      c.translate(-16, -13.6 + away);
      c.strokeStyle = CAPE;
      c.fillStyle = '#ffffff';
      c.lineWidth = 1.3;
      c.fill(BLADE);
      c.stroke(BLADE);
      c.lineWidth = 1.2;
      c.stroke(NICKS);
      c.lineWidth = 1.3;
      c.fillStyle = '#c9d6cd';
      c.fill(GRIP);
      c.stroke(GRIP);
    });
  }
  function mark(x, y, size, angle = 40) {
    box(x - size / 2, y - size / 2, size, size, (size * 7) / 32, CAPE);
    sword(x, y, size / 32, -1, angle, 0);
    sword(x, y, size / 32, 1, angle, 0);
  }
  /** Two swords fly in over the whole picture, cross, and the green shrinks to the mark around them. */
  function forge(t, [first, second], shrink, place) {
    const p = go(t, shrink, 0.75, E.io);
    const hit = Math.max(0, 1 - Math.abs(t - second) / 0.25) * (t >= second ? 1 : 0);
    const x = lerp(W / 2, place.x, p) + Math.sin(t * 190) * 9 * hit;
    const y = lerp(H / 2, place.y, p) + Math.cos(t * 160) * 9 * hit;
    const scale = lerp(31, place.size / 32, p);
    const [w, h] = [lerp(W + 60, place.size, p), lerp(H + 60, place.size, p)];
    box(x - w / 2, y - h / 2, w, h, lerp(0, (place.size * 7) / 32, p), CAPE);
    saved(() => {
      c.beginPath();
      c.roundRect(x - w / 2, y - h / 2, w, h, lerp(0, (place.size * 7) / 32, p));
      c.clip();
      [first, second].forEach((at, i) => {
        const near = go(t, at - 0.22, 0.22, E.soft);
        const angle = lerp(58, 40, go(t, at - 0.1, 0.4, E.back));
        if (near > 0) sword(x, y, scale, i ? 1 : -1, angle, lerp(50, 0, near));
      });
      // Sparks where the blades meet.
      const age = (t - second) / 0.45;
      if (age > 0 && age < 1) {
        c.strokeStyle = '#ffffff';
        c.lineCap = 'round';
        for (let i = 0; i < 18; i++) {
          const angle = noise(i) * Math.PI * 2;
          const [near, far] = [60 + 620 * E.soft(age) * (0.4 + noise(i + 40)), 60 + 760 * E.out(age) * (0.4 + noise(i + 40))];
          c.lineWidth = 6 * (1 - age);
          c.beginPath();
          c.moveTo(x + Math.cos(angle) * near, y + Math.sin(angle) * near);
          c.lineTo(x + Math.cos(angle) * far, y + Math.sin(angle) * far);
          c.stroke();
        }
      }
    });
  }
  const pulse = (t) => 0.55 + 0.45 * Math.cos(t * Math.PI * 4);

  // ---------- 1. git push ----------
  function push(t) {
    c.fillStyle = DARK.page;
    c.fillRect(-W, -H, W * 3, H * 3);
    const o = { size: 230, weight: 500, mono: true, color: DARK.ink };
    const full = 'git push';
    const typed = C.type.filter((at) => t >= at).length;
    const letter = widthOf('m', o);
    const zoom = 1 + 0.05 * go(t, 0, 3.2, E.line);
    const pressed = go(t, C.enter, 0.12, E.soft) - go(t, C.enter + 0.12, 0.3, E.soft);
    saved(() => {
      c.translate(W / 2, H / 2);
      c.scale(zoom - pressed * 0.03, zoom - pressed * 0.03);
      const left = (-full.length * letter) / 2;
      text(full.slice(0, typed), left, 75, o);
      const blink = t < C.type[0] ? t % 0.5 < 0.3 : true;
      if (t < C.enter && blink) {
        c.fillStyle = DARK.ink;
        c.fillRect(left + typed * letter + 14, -108, letter * 0.86, 210);
      }
    });
  }

  // ---------- 2. The name, then one deployment ----------
  const LOG = [
    ['Fetching https://github.com/you/shop (4f2a91c)'],
    ['Commit 4f2a91c: Faster checkout'],
    ['Detected Next.js with pnpm, Node 22'],
    ['$ pnpm install --frozen-lockfile', 'muted'],
    ['Done in 6.2s'],
    ['$ pnpm run build', 'muted'],
    ['▲ Next.js 16.5.3'],
    ['✓ Compiled successfully'],
    ['✓ Generating static pages (24/24)'],
    ['Packing the image'],
    ['Starting the app'],
    ['Ready at shop-k3f9a2b7.example.com'],
    ['Live at shop.example.com', 'good'],
  ];
  const CAPTIONS = [
    [8.0, 'Levi fetches the exact commit,'],
    [9.0, 'finds the framework and builds it,'],
    [11.5, 'then checks that it answers.'],
    [12.75, 'And the new version is live.'],
  ];
  function deploy(t) {
    const T = LIGHT;
    c.fillStyle = T.page;
    c.fillRect(-W, -H, W * 3, H * 3);

    const small = go(t, 7.0, 0.8, E.io);
    const name = { size: 270, weight: 600, color: T.ink };
    const nameWidth = widthOf('Levi', name);
    const start = (W - 250 - 60 - nameWidth) / 2;
    const place = { x: lerp(start + 125, 146, small), y: lerp(440, 98, small), size: lerp(250, 52, small) };

    // The name slides out from behind the mark.
    const out = go(t, 4.45, 0.8);
    if (out > 0) {
      const scale = lerp(1, 50 / 270, small);
      saved(() => {
        c.beginPath();
        c.rect(place.x, 0, W, H);
        c.clip();
        c.translate(lerp(start + 310, 188, small) - (1 - out) * nameWidth * 1.3, lerp(535, 115, small));
        c.scale(scale, scale);
        text('Levi', 0, 0, name);
      });
    }
    if (small < 1) {
      const a = { size: 66, weight: 500, color: T.ink };
      const b = { size: 44, weight: 400, color: T.muted };
      const [one, two] = ['Deploys your apps to your own server.', 'React, Next.js and Node.'];
      words(one, (W - widthOf(one, a)) / 2, 745, a, t, 5.0, 6.8);
      words(two, (W - widthOf(two, b)) / 2, 830, b, t, 5.6, 6.85);
    }
    if (t < 5) forge(t, C.swords, C.tile, place);
    else mark(place.x, place.y, place.size);
    if (t < 7.4) return;

    // The deployment.
    text('/', 304, 115, { size: 44, weight: 300, color: T.strong, alpha: go(t, 7.6, 0.4) });
    rise('shop', 336, 115, { size: 44, weight: 500, color: T.ink }, go(t, 7.65, 0.6));

    const commit = go(t, 7.75, 0.6);
    saved(() => {
      c.globalAlpha = commit;
      c.translate((1 - commit) * -40, 0);
      icon(BRANCH, 120, 346, 36, T.muted);
      text('main', 170, 376, { size: 36, color: T.ink });
      text('4f2a91c', 268, 376, { size: 33, mono: true, weight: 400, color: T.muted });
      text('Faster checkout', 428, 376, { size: 36, color: T.ink });
    });

    const now = C.states.filter(([, at]) => t >= at).length - 1;
    const colors = [T.muted, T.wait, T.wait, T.good];
    if (now >= 0) {
      const at = C.states[now][1];
      const color = mix(colors[Math.max(0, now - 1)], colors[now], go(t, at, 0.25));
      const born = go(t, C.states[0][1], 0.5, E.back);
      const done = t - C.states[3][1];
      if (done > 0 && done < 0.9) {
        saved(() => {
          c.globalAlpha = (1 - done / 0.9) * 0.6;
          c.lineWidth = 6;
          c.strokeStyle = T.good;
          c.beginPath();
          c.arc(154, 520, 34 + 30 * E.soft(done / 0.9), 0, 7);
          c.stroke();
        });
      }
      saved(() => {
        if (now === 1 || now === 2) c.globalAlpha = lerp(0.4, 1, pulse(t));
        dot(154, 520, 34 * born, color);
      });
      C.states.forEach(([label, from], i) => {
        const next = C.states[i + 1]?.[1] ?? Infinity;
        rise(label, 222, 576, { size: 160, weight: 600, color: T.ink }, go(t, from, 0.55), go(t, next, 0.28, E.soft));
      });
    }
    CAPTIONS.forEach(([from, line], i) => {
      words(line, 120, 730, { size: 46, weight: 400, color: T.muted }, t, from + 0.1, (CAPTIONS[i + 1]?.[0] ?? Infinity) - 0.15);
    });

    // The build log.
    const panel = go(t, 7.75, 0.8);
    saved(() => {
      c.globalAlpha = clamp(panel * 1.5);
      c.translate((1 - panel) * 220, 0);
      box(940, 200, 860, 740, 16, T.panel, T.line);
      text('Build log', 980, 262, { size: 32, weight: 600, color: T.ink });
      const seconds = Math.round(48 * clamp((t - 8) / 4.5));
      text(`0:${String(seconds).padStart(2, '0')}`, 1760, 262, { size: 30, mono: true, weight: 400, align: 'right', color: T.muted });
      c.fillStyle = T.line;
      c.fillRect(941, 294, 858, 2);
      LOG.forEach(([line, tone], i) => {
        const p = go(t, C.log[i], 0.35);
        if (!p) return;
        const y = 346 + i * 46;
        text(line, 980 + (1 - p) * 30, y, { size: 26, mono: true, weight: tone === 'good' ? 600 : 400, color: tone ? T[tone] : T.ink, alpha: p });
      });
    });

    // The app itself.
    const up = go(t, C.browser, 0.8);
    if (up > 0) saved(() => shopWindow(860, lerp(1120, 300, up), T));
  }

  /** An app someone could deploy. It has colours of its own, because it is not a part of Levi. */
  function shopWindow(x, y, T) {
    const [w, h] = [1000, 660];
    saved(() => {
      c.shadowColor = 'rgba(0,0,0,0.22)';
      c.shadowBlur = 70;
      c.shadowOffsetY = 30;
      box(x, y, w, h, 18, T.panel);
    });
    box(x, y, w, h, 18, T.panel, T.strong);
    saved(() => {
      c.beginPath();
      c.roundRect(x + 1, y + 1, w - 2, h - 2, 17);
      c.clip();
      c.fillStyle = '#efe6d6';
      c.fillRect(x, y + 72, w, h);
      c.fillStyle = T.line;
      c.fillRect(x, y + 71, w, 2);
      box(x + 200, y + 15, 600, 42, 21, T.hover);
      text('shop.example.com', x + 500, y + 45, { size: 25, align: 'center', color: T.ink });
      for (let i = 0; i < 3; i++) dot(x + 36 + i * 28, y + 36, 8, T.strong);

      text('Clay & Co.', x + 50, y + 138, { size: 34, weight: 700, color: '#3d2b22' });
      box(x + 806, y + 102, 144, 50, 25, '#3d2b22');
      text('Checkout', x + 878, y + 136, { size: 25, weight: 600, align: 'center', color: '#efe6d6' });
      const goods = [
        ['Vase', '$48', '#d9a441', '#b4492f'],
        ['Bowl', '$32', '#8fa79a', '#efe6d6'],
        ['Cup', '$18', '#c9765a', '#33475b'],
      ];
      goods.forEach(([label, price, back, front], i) => {
        const gx = x + 50 + i * 315;
        box(gx, y + 186, 270, 348, 12, back);
        c.fillStyle = front;
        c.beginPath();
        const [mx, my] = [gx + 135, y + 370];
        if (i === 0) {
          c.moveTo(mx - 26, my - 120);
          c.lineTo(mx + 26, my - 120);
          c.bezierCurveTo(mx + 16, my - 50, mx + 86, my - 30, mx + 70, my + 40);
          c.bezierCurveTo(mx + 62, my + 90, mx + 40, my + 108, mx + 34, my + 112);
          c.lineTo(mx - 34, my + 112);
          c.bezierCurveTo(mx - 40, my + 108, mx - 62, my + 90, mx - 70, my + 40);
          c.bezierCurveTo(mx - 86, my - 30, mx - 16, my - 50, mx - 26, my - 120);
          c.fill();
        } else if (i === 1) {
          c.arc(mx, my, 100, 0, Math.PI);
          c.fill();
          c.fillRect(mx - 34, my + 88, 68, 24);
        } else {
          c.roundRect(mx - 70, my - 60, 120, 150, [4, 4, 40, 40]);
          c.fill();
          c.lineWidth = 18;
          c.strokeStyle = front;
          c.beginPath();
          c.arc(mx + 52, my + 4, 34, -1.5, 1.5);
          c.stroke();
        }
        text(label, gx, y + 588, { size: 30, weight: 600, color: '#3d2b22' });
        text(price, gx + 270, y + 588, { size: 30, align: 'right', weight: 400, color: '#3d2b22' });
      });
    });
  }

  // ---------- 3. The switch ----------
  const GATE = { x: 700, y: 690, w: 400 };
  const SLOT = { x: 1290, w: 510, h: 190, top: 500, bottom: 880 };
  /** Where a visitor is on the way: along the line to the gate, then along a curve to a version. */
  function wayTo(target, p) {
    const share = 0.55;
    if (p < share) return [lerp(-30, GATE.x, p / share), GATE.y];
    const q = (p - share) / (1 - share);
    const [x0, x1] = [GATE.x + GATE.w / 2 - 20, SLOT.x];
    if (q < 0.25) return [lerp(GATE.x, x0, q / 0.25), GATE.y];
    const s = (q - 0.25) / 0.75;
    const bend = (a, b, d, e) => (1 - s) ** 3 * a + 3 * (1 - s) ** 2 * s * b + 3 * (1 - s) * s ** 2 * d + s ** 3 * e;
    return [bend(x0, x0 + 230, x1 - 230, x1), bend(GATE.y, GATE.y, target, target)];
  }
  function route(target, color, thick, dash, alpha = 1) {
    const [x0, x1] = [GATE.x + GATE.w / 2, SLOT.x];
    saved(() => {
      c.globalAlpha *= alpha;
      c.strokeStyle = color;
      c.lineWidth = thick;
      if (dash) c.setLineDash(dash);
      c.beginPath();
      c.moveTo(x0, GATE.y);
      c.bezierCurveTo(x0 + 210, GATE.y, x1 - 230, target, x1, target);
      c.stroke();
    });
  }
  function version(x, y, name, sha, state, T, { color, dim = 0, moving, t = 0, border } = {}) {
    saved(() => {
      c.globalAlpha *= 1 - dim * 0.6;
      box(x, y - SLOT.h / 2, SLOT.w, SLOT.h, 18, T.panel, border ?? T.strong, 2.5);
      text(name, x + 36, y - 22, { size: 44, weight: 600, color: T.ink });
      text(sha, x + SLOT.w - 36, y - 24, { size: 28, mono: true, weight: 400, align: 'right', color: T.muted });
      saved(() => {
        if (moving) c.globalAlpha *= lerp(0.35, 1, pulse(t));
        dot(x + 48, y + 43, 12, color);
      });
      text(state, x + 76, y + 55, { size: 36, color: T.ink });
    });
  }
  function livePill(x, y, T, scale = 1) {
    saved(() => {
      c.translate(x, y);
      c.scale(scale, scale);
      box(-54, -27, 108, 54, 27, T.page, T.good, 3);
      text('Live', 0, 12, { size: 34, weight: 600, align: 'center', color: T.good });
    });
  }
  function swap(t) {
    const T = DARK;
    c.fillStyle = T.page;
    c.fillRect(-W, -H, W * 3, H * 3);
    const big = { size: 92, weight: 600, color: T.ink };
    const quiet = { ...big, color: T.muted };
    words('The old version stays live', 120, 178, big, t, 15.25, 18.6);
    words('until the new one answers.', 120, 286, quiet, t, 16.25, 18.5);
    words('Then Levi switches.', 120, 178, big, t, 19.05, 20.6);
    words('A version that fails', 120, 178, big, t, 20.85);
    words('never goes live.', 120, 286, quiet, t, 21.75);

    const inAt = go(t, 15.1, 0.7);
    const turn = go(t, C.switch, 0.35, E.io);
    const live = lerp(SLOT.top, SLOT.bottom, turn);

    // Lines.
    c.fillStyle = T.strong;
    c.fillRect(-10, GATE.y - 2, (GATE.x + 10) * inAt, 4);
    route(live, T.strong, 4, null, inAt);

    // The next version is only asked whether it is well.
    const asks = (target, start, end) => {
      const a = go(t, start, 0.3) * (1 - go(t, end, 0.2));
      if (a > 0) route(target, T.line, 3, [10, 12], a);
    };
    asks(SLOT.bottom, 16.4, C.switch);
    asks(SLOT.top, 21.0, 22.2);

    // Visitors.
    const [each, travel] = [0.105, 1.5];
    const flow = 14.6;
    for (let i = Math.max(0, Math.floor((t - flow - travel) / each)); ; i++) {
      const born = flow + i * each;
      if (born > t) break;
      const p = (t - born) / travel;
      if (p > 1) continue;
      const chosen = born + travel * 0.66 >= C.switch + 0.12 ? SLOT.bottom : SLOT.top;
      const [x, y] = wayTo(chosen, p);
      dot(x, y + (noise(i) - 0.5) * 30, 8, T.ink);
    }

    // Versions.
    const leave = go(t, 19.8, 0.6, E.in);
    if (leave < 1) {
      const stopped = go(t, C.switch + 0.35, 0.3);
      version(lerp(W + 60, SLOT.x, go(t, 15.0, 0.8)) + leave * 800, SLOT.top, 'Version 1', '9b1d7e0', stopped > 0.5 ? 'Stopped' : 'Ready', T, { color: stopped > 0.5 ? T.muted : T.good, dim: stopped });
    }
    if (t > 15.9) {
      const well = t >= C.pings[1] + 0.45;
      version(lerp(W + 60, SLOT.x, go(t, 15.9, 0.7)), SLOT.bottom, 'Version 2', '4f2a91c', well ? 'Ready' : 'Starting', T, { color: well ? T.good : T.wait, moving: !well, t });
    }
    if (t > 20.6) {
      const failed = t >= C.fail;
      const shake = failed ? Math.sin((t - C.fail) * 70) * 16 * Math.exp(-(t - C.fail) * 9) : 0;
      const x = lerp(W + 60, SLOT.x, go(t, 20.6, 0.7)) + shake;
      const look = () => version(x, SLOT.top, 'Version 3', 'c83f5a2', failed ? 'Failed' : 'Starting', T, { color: failed ? T.bad : T.wait, moving: !failed, t, border: failed ? T.bad : undefined });
      sliced(look, t, { slash: C.failCut, apart: C.failCut + 0.25, dir: 1 }, { x: SLOT.x + SLOT.w / 2, y: SLOT.top, reach: 210, far: 260, fade: 0.5, color: T.ink });
    }

    // Questions to a new version, and its answers.
    const ask = (target, at, color) => {
      const there = go(t, at, 0.35, E.io);
      const back = go(t, at + 0.35, 0.3, E.io);
      if (there <= 0 || back >= 1) return;
      const p = lerp(0.67, 1, there * (1 - back));
      const [x, y] = wayTo(target, p);
      dot(x, y, 13, back > 0 ? color : T.wait);
    };
    ask(SLOT.bottom, C.pings[0], T.muted);
    ask(SLOT.bottom, C.pings[1], T.good);
    ask(SLOT.top, C.failPing, T.bad);
    const say = (words, y, from, until, color) => {
      const p = go(t, from, 0.4, E.back) * (1 - go(t, until, 0.2));
      if (p <= 0) return;
      saved(() => {
        c.globalAlpha = clamp(p);
        c.translate(1090, y);
        c.scale(p, p);
        text(words, 0, 0, { size: 32, mono: true, align: 'center', color });
      });
    };
    say('no answer yet', 890, C.pings[0] + 0.45, C.pings[1], T.muted);
    say('200 OK', 890, C.pings[1] + 0.45, C.switch + 0.5, T.good);
    say('500', 505, C.fail - 0.1, C.failCut + 0.4, T.bad);

    // The gate stands over the line, so visitors pass behind it.
    saved(() => {
      const p = go(t, 15.2, 0.6, E.back);
      if (p <= 0) return;
      c.translate(GATE.x, GATE.y);
      c.scale(p, p);
      box(-GATE.w / 2, -46, GATE.w, 92, 46, T.ink);
      text('shop.example.com', 0, 13, { size: 38, weight: 600, align: 'center', color: '#0a0a0a' });
    });

    // One sign, always on exactly one version.
    const pill = go(t, 15.5, 0.5, E.back);
    if (pill > 0) livePill(SLOT.x + SLOT.w - 86, lerp(SLOT.top, SLOT.bottom, turn) + 42 , T, pill * (1 + 0.35 * Math.sin(turn * Math.PI)));
  }

  // ---------- 4. Pull requests, and back ----------
  const LEAN = Math.tan((40 * Math.PI) / 180);
  const MAIN = 850;
  const PULLS = [
    { x: 150, y: 400, number: 12, title: 'New cart', branch: 'new-cart' },
    { x: 720, y: 555, number: 13, title: 'Dark theme', branch: 'dark-theme' },
    { x: 1040, y: 710, number: 14, title: 'Search', branch: 'search' },
  ];
  const HISTORY = [
    ['e07d94b', 'Search'],
    ['2c6b0fa', 'Gift cards'],
    ['a91e3d5', 'New footer'],
    ['51ac6f8', 'New prices'],
  ];
  const PAN = 1690;
  const nodeX = (i) => PAN + 200 + i * 500;
  function previews(t) {
    const T = LIGHT;
    c.fillStyle = T.page;
    c.fillRect(-W, -H, W * 3, H * 3);
    const pan = go(t, C.pan, 1.1, E.io);
    const big = { size: 92, weight: 600, color: T.ink };
    words('Every pull request', 120, 178, big, t, 24.2, 27.6);
    words('gets a preview.', 120, 286, { ...big, color: T.muted }, t, 24.55, 27.65);
    words('Roll back in seconds.', 120, 178, big, t, 28.6);
    words('No new build needed.', 120, 286, { ...big, color: T.muted }, t, 30.0);

    saved(() => {
      c.translate(-PAN * pan, -190 * pan);
      const drawn = lerp(0, 1920, go(t, 24.1, 1.0, E.io)) + go(t, 27.0, 1.4, E.io) * 2400;
      c.fillStyle = T.ink;
      c.fillRect(-20, MAIN - 3, drawn + 20, 6);

      PULLS.forEach((pull, i) => {
        const at = C.cards[i];
        const merged = i === 2 ? go(t, C.merge, 0.5, E.io) : 0;
        const p = go(t, at - 0.4, 0.55, E.io);
        if (p <= 0) return;
        const height = MAIN - pull.y;
        const across = height * LEAN;
        const corner = pull.x + across;
        const cardX = corner + 110;
        saved(() => {
          c.strokeStyle = T.strong;
          c.lineWidth = 6;
          c.lineJoin = 'round';
          const length = Math.hypot(across, height) + 110;
          c.setLineDash([length * p, 9999]);
          c.beginPath();
          c.moveTo(pull.x, MAIN);
          c.arcTo(corner, pull.y, cardX, pull.y, 40);
          c.lineTo(cardX, pull.y);
          c.stroke();
        });
        dot(pull.x, MAIN, 15 * go(t, at - 0.45, 0.3, E.back), T.ink);

        const shown = go(t, at, 0.5, E.back);
        if (shown <= 0) return;
        const [w, h] = [580, 128];
        if (merged < 1) {
          const ready = t >= at + 0.75;
          saved(() => {
            c.globalAlpha = clamp(shown) * (1 - merged);
            const s = lerp(0.8, 1, shown) * (1 - merged * 0.9);
            c.translate(cardX, pull.y);
            c.scale(s, s);
            box(0, -h / 2, w, h, 16, T.panel, T.strong, 2.5);
            icon(PULL, 26, -44, 32, T.muted);
            text(`#${pull.number}`, 70, -16, { size: 33, color: T.link });
            text(pull.title, 70 + widthOf(`#${pull.number} `, { size: 33 }) + 4, -16, { size: 33, weight: 600, color: T.ink });
            text(`shop-git-${pull.branch}.example.com`, 28, 38, { size: 26, mono: true, weight: 400, color: T.muted });
            saved(() => {
              if (!ready) c.globalAlpha *= lerp(0.35, 1, pulse(t));
              dot(w - 36, -28, 11, ready ? T.good : T.wait);
            });
            text(ready ? 'Ready' : 'Building', w - 58, -17, { size: 30, align: 'right', color: T.ink });
          });
        }
      });

      // The merged pull request becomes the next commit on main.
      const fall = go(t, C.merge + 0.3, 0.7, E.io);
      if (fall > 0) {
        const [from, turn, to] = [PULLS[2].x + 140 * LEAN + 110, nodeX(0) - 140 * LEAN, nodeX(0)];
        const [flat, down] = [clamp(fall / 0.7), clamp((fall - 0.7) / 0.3)];
        const [x, y] = down ? [lerp(turn, to, down), lerp(710, MAIN, down)] : [lerp(from, turn, flat), 710];
        saved(() => {
          c.strokeStyle = T.strong;
          c.lineWidth = 6;
          c.beginPath();
          c.moveTo(from - 4, 710);
          if (down) c.arcTo(turn, 710, to, MAIN, 40 * down);
          c.lineTo(x, y);
          c.stroke();
        });
        dot(x, y, 15, T.ink);
      }

      // History. Production is a pointer to one of these.
      const jump = go(t, C.rollback, 0.55, E.io);
      HISTORY.forEach(([sha, title], i) => {
        const p = go(t, 27.95 + i * 0.12, 0.5, E.back);
        if (p <= 0) return;
        const x = nodeX(i);
        const live = i === 3 ? 1 - go(t, C.rollback, 0.2) : i === 2 ? go(t, C.rollback + 0.45, 0.2) : 0;
        const landed = i === 2 ? Math.max(0, 1 - Math.abs(t - C.rollback - 0.6) / 0.25) : 0;
        dot(x, MAIN, (34 + landed * 10) * p, T.page);
        dot(x, MAIN, (26 + landed * 10) * p, mix(T.strong, T.good, live));
        saved(() => {
          c.globalAlpha = clamp(p);
          text(title, x, MAIN + 92, { size: 38, weight: 600, align: 'center', color: mix(T.muted, T.ink, live) });
          text(sha, x, MAIN + 138, { size: 28, mono: true, weight: 400, align: 'center', color: T.muted });
        });
      });
      const sign = go(t, 28.7, 0.5, E.back);
      if (sign > 0) {
        const x = lerp(nodeX(3), nodeX(2), jump);
        const y = MAIN - 96 - Math.sin(jump * Math.PI) * 120;
        livePill(x, y, T, sign * 1.25);
        c.fillStyle = T.good;
        c.beginPath();
        c.moveTo(x - 12, y + 42);
        c.lineTo(x + 12, y + 42);
        c.lineTo(x, y + 56);
        c.fill();
      }
    });
  }

  // ---------- 5. Watching over it ----------
  const TOPICS = [
    ['Logs', 'What your app prints, seconds later.'],
    ['Metrics', 'How busy it is, and how fast it answers.'],
    ['Analytics', 'Who visits. No cookies.'],
    ['Alerts', 'When something breaks, and when it is fixed.'],
  ];
  const PRINTS = ['GET / 200 in 12ms', 'GET /sale 200 in 18ms', 'cart c_81 updated, 3 items', 'GET /api/stock 200 in 9ms', 'mail sent to customer', 'GET /vase 200 in 14ms', 'cart c_82 created', 'GET /cup 200 in 11ms', 'POST /api/checkout 200 in 96ms', 'cart c_81 paid', 'GET /bowl 200 in 13ms', 'cache refreshed, 24 pages'];
  function logsBody(t, T) {
    const found = go(t, 32.75, 0.4, E.io);
    const word = 'cart'.slice(0, Math.floor(clamp((t - 32.3) / 0.36) * 4.001));
    box(1230, 118, 570, 82, 14, T.panel, word ? T.link : T.strong, 3);
    icon(SEARCH, 1254, 141, 36, T.muted);
    text(word || 'Search', 1310, 171, { size: 36, color: word ? T.ink : T.muted });
    const o = { size: 32, mono: true, weight: 400 };
    const letter = widthOf('m', o);
    const scroll = (Math.min(t, 32.75) - 31.2) * 13;
    const first = Math.floor(scroll);
    let hit = 0;
    c.beginPath();
    c.rect(0, 356, W, H);
    c.clip();
    for (let k = 0; k <= 13; k++) {
      const i = first + k;
      if (i < 0) continue;
      const line = PRINTS[i % PRINTS.length];
      const at = line.indexOf('cart');
      const y = 418 + (k - (scroll - first)) * 52;
      if (at < 0) {
        text(line, 420, y, { ...o, color: T.ink, alpha: 1 - found });
        text(clock(i), 120, y, { ...o, color: T.muted, alpha: 1 - found });
        continue;
      }
      const to = lerp(y, 440 + hit++ * 78, found);
      if (found > 0) {
        saved(() => {
          c.globalAlpha = found;
          box(420 + at * letter - 6, to - 33, letter * 4 + 12, 46, 6, mix(T.page, T.wait, 0.38));
        });
      }
      text(clock(i), 120, to, { ...o, color: T.muted });
      text(line, 420, to, { ...o, color: T.ink });
    }
  }
  const clock = (i) => `14:${String(20 + Math.floor((i * 7) / 60)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`;

  const curve = (seed, base, size, days = 1) =>
    Array.from({ length: 90 }, (_, i) => {
      const x = i / 89;
      return base + size * (0.5 - 0.5 * Math.cos(x * Math.PI * 2 * days)) + size * 0.16 * (noise(seed + Math.floor(i / 2)) - 0.5) + size * 0.1 * Math.sin(x * 23 + seed);
    });
  const BUSY = curve(3, 90, 380, 1.5);
  const HALF = curve(9, 38, 26, 1.5);
  const MOST = curve(21, 110, 90, 1.5);
  function chart(x, y, w, h, title, unit, top, series, p, T, area) {
    box(x, y, w, h, 16, T.panel, T.line);
    text(title, x + 36, y + 58, { size: 34, weight: 600, color: T.ink });
    if (unit) text(unit, x + 36 + widthOf(`${title} `, { size: 34, weight: 600 }) + 4, y + 58, { size: 34, weight: 400, color: T.muted });
    if (series.length > 1) {
      let right = x + w - 36;
      series.toReversed().forEach(({ name, color }) => {
        text(name, right, y + 56, { size: 26, weight: 400, align: 'right', color: T.muted });
        right -= widthOf(name, { size: 26, weight: 400 }) + 14;
        c.fillStyle = color;
        c.fillRect(right - 30, y + 45, 30, 5);
        right -= 56;
      });
    }
    const [left, right, high, low] = [x + 104, x + w - 36, y + 108, y + h - 40];
    for (let i = 0; i <= 4; i++) {
      const ty = lerp(low, high, i / 4);
      c.fillStyle = T.line;
      c.fillRect(left, ty - 1, right - left, 2);
      text(String((top / 4) * i), left - 18, ty + 9, { size: 25, weight: 400, align: 'right', color: T.muted });
    }
    saved(() => {
      c.beginPath();
      c.rect(left - 5, y, (right - left) * p + 5, h);
      c.clip();
      for (const { points, color } of series) {
        const line = () => points.forEach((v, i) => c.lineTo(lerp(left, right, i / (points.length - 1)), lerp(low, high, v / top)));
        if (area) {
          c.beginPath();
          c.moveTo(left, low);
          line();
          c.lineTo(right, low);
          c.fillStyle = color;
          c.globalAlpha = 0.16;
          c.fill();
          c.globalAlpha = 1;
        }
        c.beginPath();
        line();
        c.strokeStyle = color;
        c.lineWidth = 5;
        c.lineJoin = 'round';
        c.stroke();
      }
    });
    if (p > 0 && p < 1) {
      for (const { points, color } of series) {
        const at = p * (points.length - 1);
        const v = lerp(points[Math.floor(at)], points[Math.min(points.length - 1, Math.ceil(at))], at % 1);
        dot(lerp(left, right, p), lerp(low, high, v / top), 11, color);
      }
    }
  }
  function metricsBody(t, T) {
    const p = go(t, 33.6, 1.5, E.io);
    chart(120, 400, 1000, 580, 'Requests per minute', '', 600, [{ points: BUSY, color: T.s1 }], p, T, true);
    chart(1160, 400, 640, 580, 'Response time', '(ms)', 240, [{ name: '50%', points: HALF, color: T.s1 }, { name: '95%', points: MOST, color: T.s2 }], go(t, 33.85, 1.4, E.io), T);
  }
  function analyticsBody(t, T) {
    const count = Math.round(128 * go(t, 35.6, 1.3, E.soft));
    text(String(count), 106, 850, { size: 460, weight: 600, color: T.ink });
    dot(134, 940, 13 + 3 * pulse(t), T.good);
    text('here right now', 166, 953, { size: 44, color: T.muted });
    const rows = [
      ['/', 1284],
      ['/sale', 911],
      ['/vase', 540],
      ['/bowl', 402],
      ['/cup', 266],
    ];
    text('Pages', 1100, 440, { size: 34, weight: 600, color: T.ink });
    text('Visitors', 1800, 440, { size: 30, weight: 400, align: 'right', color: T.muted });
    rows.forEach(([name, n], i) => {
      const p = go(t, 35.6 + i * 0.09, 0.8);
      const y = 474 + i * 102;
      box(1100, y, Math.max(1, 560 * (n / 1284) * p), 82, 10, mix(T.page, T.s1, 0.42));
      text(name, 1126, y + 54, { size: 38, color: T.ink, alpha: p });
      text(Math.round(n * p).toLocaleString('en'), 1800, y + 54, { size: 38, align: 'right', color: T.ink, alpha: p });
    });
  }
  function alertsBody(t, T) {
    const notes = [
      [C.alerts[0], T.bad, 'shop is down: it does not answer', 'Levi warns after 2 minutes'],
      [C.alerts[1], T.good, 'Solved after 3 minutes', 'It was: shop is down: it does not answer'],
    ];
    notes.forEach(([at, color, title, more], i) => {
      const p = go(t, at, 0.5, E.back);
      if (p <= 0) return;
      const y = 430 + i * 270;
      saved(() => {
        c.globalAlpha = clamp(p * 1.4);
        c.translate(120, y + 115);
        c.scale(lerp(0.86, 1, p), lerp(0.86, 1, p));
        box(0, -115, 1300, 230, 32, T.hover);
        mark(100, 0, 112);
        dot(150, 50, 24, T.hover);
        dot(150, 50, 17, color);
        text(title, 200, -8, { size: 54, weight: 600, color: T.ink });
        text(more, 200, 56, { size: 38, weight: 400, color: T.muted });
      });
    });
  }
  const BODIES = [logsBody, metricsBody, analyticsBody, alertsBody];
  function watch(t) {
    const T = { ...DARK, page: '#0a0a0a', panel: '#111111' };
    c.fillStyle = T.page;
    c.fillRect(-W, -H, W * 3, H * 3);
    TOPICS.forEach(([name, note], i) => {
      const [from, next] = [C.topics[i], C.topics[i + 1] ?? Infinity];
      if (t < from - 0.3 || t > next + 0.5) return;
      rise(name, 112, 220, { size: 150, weight: 600, color: T.ink }, go(t, from, 0.5), go(t, next - 0.02, 0.26, E.soft));
      rise(note, 120, 306, { size: 46, weight: 400, color: T.muted }, go(t, from + 0.12, 0.5), go(t, next - 0.25, 0.22, E.soft));
      // Each picture is wiped away along the angle of the blades.
      const [open, close] = [i ? go(t, from - 0.12, 0.45, E.io) : 1, go(t, next - 0.12, 0.45, E.io)];
      const edge = (p) => lerp(-100, W + H * LEAN + 100, p);
      saved(() => {
        c.beginPath();
        const [a, b] = [edge(close), edge(open)];
        c.moveTo(a, 0);
        c.lineTo(b, 0);
        c.lineTo(b - H * LEAN, H);
        c.lineTo(a - H * LEAN, H);
        c.clip();
        if (close < 1) BODIES[i](t, T);
      });
      if (close > 0 && close < 1) {
        const a = edge(close);
        c.strokeStyle = T.ink;
        c.lineWidth = 12;
        c.beginPath();
        c.moveTo(a - 330 * LEAN, 330);
        c.lineTo(a - H * LEAN, H);
        c.stroke();
      }
    });
  }

  // ---------- 6. The end ----------
  function end(t) {
    const T = DARK;
    c.fillStyle = T.page;
    c.fillRect(-W, -H, W * 3, H * 3);
    const name = { size: 270, weight: 600, color: T.ink };
    const nameWidth = widthOf('Levi', name);
    const start = (W - 250 - 60 - nameWidth) / 2;
    const place = { x: start + 125, y: 420, size: 250 };
    const out = go(t, C.endTile + 0.45, 0.8);
    if (out > 0) {
      saved(() => {
        c.beginPath();
        c.rect(place.x, 0, W, H);
        c.clip();
        text('Levi', start + 310 - (1 - out) * nameWidth * 1.3, 515, name);
      });
      const a = { size: 66, weight: 500, color: T.ink };
      const one = 'Your apps. Your server.';
      words(one, (W - widthOf(one, a)) / 2, 725, a, t, C.endTile + 1.0);
      const m = { size: 40, mono: true, weight: 400, color: T.muted };
      const command = 'pnpm stack:up';
      const typed = Math.floor(clamp((t - C.endTile - 1.75) / 0.8) * command.length);
      const left = (W - widthOf(command, m)) / 2;
      text(command.slice(0, typed), left, 850, m);
      if (t > C.endTile + 1.6 && (typed < command.length || (t * 2) % 1 < 0.6)) {
        c.fillStyle = T.muted;
        c.fillRect(left + widthOf(command.slice(0, typed), m) + 5, 817, 20, 42);
      }
    }
    forge(t, C.endSwords, C.endTile, place);
    const lines = ['Fast.', 'Precise.', 'Clean.'];
    lines.forEach((word, i) => {
      rise(word, 130, 350 + i * 290, { size: 300, weight: 700, color: '#ffffff' }, go(t, C.words[i], 0.45), go(t, C.endSwords[0] - 0.32 + i * 0.03, 0.24, E.in));
    });
  }

  // ---------- Cuts ----------
  const REACH = Math.hypot(W, H) / 2 + 40;
  /** Draws something as two halves that slide along a cut and then fall apart. */
  function sliced(look, t, cut, { x = W / 2, y = H / 2, reach = REACH, far = 1500, fade = 0, color = '#ffffff' } = {}) {
    if (t < cut.slash) return look();
    const angle = ((40 * Math.PI) / 180) * cut.dir;
    const [ax, ay] = [Math.sin(angle), -Math.cos(angle)]; // Along the blade.
    const [nx, ny] = [-ay, ax]; // Away from it.
    const passed = go(t, cut.slash + 0.05, 0.12);
    const apart = clamp((t - cut.apart) / 0.62);
    const away = far * (0.35 * apart ** 2 + 0.65 * E.io(apart));
    if (apart < 1) {
      for (const side of [-1, 1]) {
        saved(() => {
          if (fade) c.globalAlpha *= 1 - E.in(apart);
          c.translate(nx * side * away + ax * side * (passed * reach * 0.022 + away * 0.25), ny * side * away + ay * side * (passed * reach * 0.022 + away * 0.25));
          const [r, q] = [reach * 3, reach * 3];
          c.beginPath();
          c.moveTo(x + ax * r, y + ay * r);
          c.lineTo(x + ax * r + nx * side * q, y + ay * r + ny * side * q);
          c.lineTo(x - ax * r + nx * side * q, y - ay * r + ny * side * q);
          c.lineTo(x - ax * r, y - ay * r);
          c.clip();
          look();
        });
      }
    }
    blade(t, cut.slash, { x, y, ax, ay, nx, ny, reach, color });
  }
  /** The trace of the blade: thin, and gone in a moment. */
  function blade(t, at, { x, y, ax, ay, nx, ny, reach, color }) {
    const [tip, tail] = [go(t, at, 0.13, E.soft), go(t, at + 0.08, 0.3, E.io)];
    if (tip <= 0 || tail >= 1) return;
    const point = (p) => lerp(-reach, reach, p);
    const wide = Math.min(11, reach * 0.028);
    const [a, b] = [point(tail), point(tip)];
    const m = lerp(a, b, 0.6);
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(x + ax * a, y + ay * a);
    c.quadraticCurveTo(x + ax * m + nx * wide * 2, y + ay * m + ny * wide * 2, x + ax * b, y + ay * b);
    c.quadraticCurveTo(x + ax * m - nx * wide * 2, y + ay * m - ny * wide * 2, x + ax * a, y + ay * a);
    c.fill();
  }

  const SCENES = [push, deploy, swap, previews, watch, end];
  const TRACE = ['#ffffff', LIGHT.ink, '#ffffff', LIGHT.ink, '#ffffff'];
  function draw(context, t) {
    c = context;
    const i = C.cuts.filter((cut) => t >= cut.slash).length;
    const cut = C.cuts[i - 1];
    if (!cut || t > cut.apart + 0.65) return SCENES[i](t);
    SCENES[i](t);
    if (cut.second && t >= cut.second) {
      // The second blade crosses the first, and four pieces fall.
      sliced(() => sliced(() => SCENES[i - 1](t), t, cut, { color: TRACE[i - 1] }), t, { ...cut, slash: cut.second, dir: -cut.dir }, { color: TRACE[i - 1] });
    } else sliced(() => SCENES[i - 1](t), t, cut, { color: TRACE[i - 1], x: cut.x, reach: REACH + 100 });
  }

  /** Paints frame `t` as a camera would see it: the average of moments while the shutter is open. */
  function expose(context, buffer, t, { shutter = 1 / 120, moments = 1 } = {}) {
    for (let k = 0; k < moments; k++) {
      const b = buffer.getContext('2d');
      b.save();
      b.scale(buffer.width / W, buffer.height / H);
      draw(b, Math.max(0, t + shutter * (k / moments - 0.5)));
      b.restore();
      context.globalAlpha = 1 / (k + 1);
      context.drawImage(buffer, 0, 0);
    }
    context.globalAlpha = 1;
  }
  globalThis.FILM = { W, H, length: C.length, draw, expose };
})();
