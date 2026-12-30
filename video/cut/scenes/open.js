/* 0 to 8 s. The hook, and the name. The full stop of the first sentence is a state, as in the dashboard: red, then green. */
(() => {
  const { go, spring, kick, shake, lerp, E, h, set, place, show, slice, words, mixColor, mixRect } = M;
  const { swords } = UI;
  const CY = 470;
  const TILE = 236;

  /** The mark and the name. Used at the start and at the end. */
  globalThis.lockup = (root, { cy = CY, text }) => {
    const pair = swords();
    const tile = h('div.abs', { style: { overflow: 'hidden' } }, pair);
    const name = words('Levi', '', { fontSize: '290px', letterSpacing: '-0.055em', lineHeight: '1' });
    const line = words(text, '', { fontSize: '62px', fontWeight: 400, letterSpacing: '-0.03em', width: '1920px', justifyContent: 'center', color: 'var(--ink)' });
    root.append(name, tile, line);
    let width;
    /** from: the rectangle that turns into the tile, and its colour. to: what the tile turns into in the end. */
    return (t, at, from, to) => {
      width ??= name.offsetWidth;
      const left = 960 - (TILE + 58 + width) / 2;
      const aside = spring(t, at.name - 0.08, 1.5, 0.82);
      const home = { x: lerp(960 - TILE / 2, left, aside), y: cy - TILE / 2, w: TILE, h: TILE, r: TILE * 0.22 };
      const p = spring(t, at.tile, 1.7, 0.7);
      let rect = mixRect(from.rect, home, p);
      let color = mixColor(from.color, '#2f4a3c', go(t, at.tile, 0.35, E.sine));
      const q = to ? go(t, at.out + 0.05, 0.42, E.io) : 0;
      if (q > 0) {
        rect = mixRect(rect, to.rect, q);
        color = mixColor('#2f4a3c', to.color, q);
      }
      rect.r = Math.min(rect.r, rect.w / 2, rect.h / 2);
      // The tile gives way a little when the blades meet.
      const hit = kick(t, at.swords[1], 9) * 0.07 * Math.cos((t - at.swords[1]) * 26);
      show(tile, t >= at.tile);
      place(tile, rect, { s: 1 + hit });
      tile.style.background = color;
      [0, 1].forEach((side) => {
        const k = go(t, at.swords[side] - 0.32, 0.32, E.in);
        const after = shake(t, at.swords[1], 9, 9) * 7;
        pair.pose(side, lerp(-46, 0, k), lerp(-14, 0, k) + after);
        show(pair.children[side], k > 0 && q < 0.35);
      });
      pair.style.opacity = 1 - go(t, (at.out ?? 1e9) + 0.02, 0.16, E.line);
      Object.assign(name.style, { left: `${left + TILE + 58 - 10}px`, top: `${cy - 157}px` });
      name.move(t, at.name, at.out, { length: 0.7 });
      line.style.top = `${cy + 178}px`;
      line.move(t, at.line, at.out ? at.out - 0.1 : undefined, { step: 0.05 });
    };
  };

  FILM.scene({
    name: 'open',
    from: 0,
    to: T.push.from + 0.05,
    build(root) {
      const { hook, reveal } = T;
      const style = { fontSize: '178px', width: '1920px', top: '432px', justifyContent: 'center', paddingRight: '52px' };
      const halves = [0, 1].map(() => h('div.fill'));
      const loud = halves.map((half) => {
        const line = words('You broke the build', '', style);
        half.append(line);
        return line;
      });
      const calm = words('Nobody noticed', '', { ...style, fontWeight: 500 });
      const blade = h('div.fill.blade');
      const ring = h('div.abs', { style: { borderRadius: '50%', border: '3px solid var(--good)', width: '200px', height: '200px' } });
      const dot = h('div.abs', { style: { borderRadius: '50%' } });
      root.append(calm, ...halves, blade, ring, dot);
      const draw = lockup(root, { text: 'Push to deploy, on your own server.' });
      let ends;
      const R = 19;

      return (t) => {
        ends ??= [loud[0], calm].map((line) => line.lastChild.offsetLeft + line.lastChild.offsetWidth + 12 + R);
        loud.forEach((line) => line.move(t, hook.words, Infinity, { length: 0.3 }));
        slice(t, hook.crack, { halves, blade, cx: 770, cy: 540, slip: 17, hold: hook.slash - hook.crack, length: 0.5, far: 1900 });
        halves.forEach((half) => t > hook.slash + 0.5 && show(half, false));
        calm.move(t, hook.calm, reveal.gather - 0.2, { step: 0.16, length: 0.8 });

        // The full stop.
        const base = 584;
        const drop = spring(t, hook.dot, 2.4, 0.5);
        const along = spring(t, hook.slash + 0.05, 1.3, 0.85);
        const home = go(t, reveal.gather, 0.46, E.io);
        const x = lerp(lerp(ends[0], ends[1], along), 960, home);
        const y = lerp(base - R, CY, home) + shake(t, hook.crack, 12, 8) * 16;
        const calmed = go(t, hook.green, 0.3, E.sine);
        const beat = 1 + 0.55 * kick(t, hook.green, 7) - 0.3 * go(t, reveal.tile - 0.14, 0.14, E.sine);
        const r = R * drop * beat;
        const color = mixColor('#ff7078', '#5fc77d', calmed);
        show(dot, t >= hook.dot && t < reveal.tile);
        place(dot, { x: x - r, y: y - r, w: r * 2, h: r * 2 });
        dot.style.background = color;
        const wave = go(t, hook.green, 0.9, E.soft);
        set(ring, { x: ends[1] - 100, y: base - R - 100, s: 0.2 + wave * 0.9, o: t < hook.green ? 0 : (1 - wave) * 0.8 });

        const small = R * 0.7;
        draw(t, reveal, { rect: { x: 960 - small, y: CY - small, w: small * 2, h: small * 2, r: small }, color: '#5fc77d' }, { rect: { ...FILM.CURSOR, r: 4 }, color: '#ffffff' });
      };
    },
  });
})();
