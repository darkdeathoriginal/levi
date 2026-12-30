/* 16 to 24 s. One idea: a version that fails never gets near the one that is live. */
(() => {
  const { go, spring, kick, shake, lerp, E, h, set, place, show, words, slice } = M;
  const { shop, browser, random } = UI;
  const S = T.fail;
  const SMALL = 780 / FILM.PANEL.w;
  const STEPS = [
    [17.0, 'Detected next with pnpm, Node 22'],
    [17.25, '$ pnpm install --frozen-lockfile', 'run'],
    [17.5, 'Done in 3.8s'],
    [17.75, '$ pnpm run build', 'run'],
    [18.25, 'Creating an optimized production build ...'],
    [18.85, 'Failed to compile.', 'bad'],
    [18.95, './app/checkout/page.tsx:42:18', 'bad'],
    [19.0, "Type error: 'total' does not exist on type 'Order'.", 'bad'],
  ];

  FILM.scene({
    name: 'fail',
    from: S.from,
    to: T.back.from + 0.65,
    copies: 2,
    build(root) {
      root.style.perspective = '2200px';
      const one = words('Now push a bad one.', 'mid', { width: '1920px', justifyContent: 'center', top: '86px' });
      const two = words('The old one stays live.', 'mid', { width: '1920px', justifyContent: 'center', top: '86px' });
      const site = shop();
      const good = browser('shop.example.com', site, { badge: true });
      good.style.transformOrigin = '0 0';
      const ring = h('div.abs', { style: { border: '3px solid var(--good)', borderRadius: '20px' } });

      // The new version, twice, to be cut.
      const holder = h('div.abs', { style: { width: `${FILM.PANEL.w}px`, height: `${FILM.PANEL.h}px`, transformOrigin: '0 0' } });
      const halves = [0, 1].map(() => h('div.fill'));
      const bad = halves.map((half) => {
        const content = buildPanel({ title: 'Charge the card in one step', branch: 'main', commit: 'e17b3c4', error: ['The build command failed with exit code 1', 'Production was not touched.'] });
        const panel = h('div.panel', { style: { width: '100%', height: '100%' } }, content);
        half.append(panel);
        content.panel = panel;
        return content;
      });
      const blade = h('div.fill.blade');
      holder.append(...halves, blade);

      // What visitors do meanwhile: every line is a request.
      const count = h('b.num', { style: { fontSize: '44px', fontWeight: 600, letterSpacing: '-0.03em', color: '#fff' } });
      const left = h('div.abs.ui', { style: { left: '140px', top: '934px', fontSize: '24px', lineHeight: '1.3' } }, h('div.muted', {}, 'Requests'), count);
      const right = h('div.abs.ui', { style: { left: '1500px', top: '934px', width: '280px', textAlign: 'right', fontSize: '24px', lineHeight: '1.3' } }, h('div.muted', {}, 'Server errors'),
        h('b.num', { style: { fontSize: '44px', fontWeight: 600, letterSpacing: '-0.03em', color: '#fff' }, html: '0.0<small style="font-size:30px;font-weight:400;color:var(--muted)"> %</small>' }));
      const lane = h('div.abs', { style: { left: '420px', top: '930px', width: '1080px', height: '96px', overflow: 'hidden', maskImage: 'linear-gradient(90deg, transparent, #000 14%, #000 86%, transparent)' } });
      const STEP = 18;
      const ticks = Array.from({ length: 62 }, () => lane.appendChild(h('div.abs', { style: { width: '4px', height: '80px', top: '8px', borderRadius: '2px', background: '#ededed' } })));
      root.append(one, two, ring, good, left, lane, right, holder);

      return (t) => {
        const split = spring(t, S.split, 1.25, 0.86);
        const float = FILM.float(t);
        const middle = spring(t, S.center, 1.3, 0.8);
        const from = FILM.PANEL;
        const x = lerp(lerp(from.x, 140, split), 570, middle);
        const y = lerp(from.y, 240, split);
        const s = lerp(1, SMALL, split);
        place(good, FILM.PANEL, { x, y, s: s * (1 + 0.018 * kick(t, S.stays, 6)), ry: float.ry, rx: float.rx });
        const wave = go(t, S.stays, 0.9, E.soft);
        const grow = wave * 34;
        place(ring, { x: x - grow, y: y - grow, w: 780 + grow * 2, h: 614 + grow * 2, r: 14 + grow }, { o: t < S.stays ? 0 : (1 - wave) * 0.9 });

        const enter = spring(t, S.split + 0.12, 1.25, 0.86);
        set(holder, { x: lerp(2000, 1000, enter) + shake(t, S.error, 10, 9) * 16, y: 240, s: SMALL, ry: float.ry, rx: float.rx });
        const failed = go(t, S.error + 0.05, 0.4);
        bad.forEach((content) => {
          content.draw(t, { steps: STEPS, now: t < 16.75 ? 'Queued' : t < S.error ? 'Building' : 'Failed', seconds: t < 16.75 ? -1 : lerp(0, 41, go(t, 16.75, S.error - 16.75, E.line)), progress: t < S.error ? 0.72 * go(t, 16.75, S.error - 16.75, E.sine) : 0.72, failed });
          content.panel.style.borderColor = t < S.error ? 'var(--line)' : '#ff7078b0';
        });
        slice(t, S.slash, { halves, blade, cx: FILM.PANEL.w / 2, cy: FILM.PANEL.h / 2, reach: 1200, slip: 22, hold: 0.09, length: 0.55, far: 190, drop: 1500, turn: 14 });

        const here = go(t, S.split + 0.35, 0.6);
        const total = 37181 + Math.floor((t - 16) * 9);
        count.textContent = total.toLocaleString('en');
        set(left, { x: (1 - here) * -40, o: here });
        set(right, { x: (1 - here) * 40, o: here });
        const run = (t - 16) * 9;
        ticks.forEach((tick, i) => {
          const n = Math.floor(run) + i;
          const k = 0.25 + 0.75 * random(n);
          tick.style.opacity = 0.3 + 0.5 * random(n + 50);
          set(tick, { x: (i - (run % 1)) * STEP - 10, sy: k * here + 0.001 });
        });

        one.move(t, S.line, S.slash - 0.1, { step: 0.05 });
        two.move(t, S.stays, undefined);
      };
    },
  });
})();
