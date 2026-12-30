/* 49 to 62 s. All of it fits on one server, and the server becomes the mark. */
(() => {
  const { go, spring, kick, lerp, E, h, set, place, show, words, mixColor, mixRect } = M;
  const { icon } = UI;
  const S = T.server;
  const BOX = { x: 480, y: 290, w: 960, h: 580, r: 26 };
  const CY = 400;
  const TILE = 236;

  FILM.scene({
    name: 'server',
    from: S.from,
    to: T.end.from,
    build(root) {
      const center = { width: '1920px', justifyContent: 'center', top: '100px' };
      const one = words('All of it runs on one server.', 'mid', center);
      const two = words('Yours.', 'mid', { ...center, fontSize: '132px', top: '76px' });
      const note = words('HTTPS, nightly backups, and alerts when something is down.', 'sub', { width: '1920px', justifyContent: 'center', top: '930px', fontSize: '38px' });
      const inside = h('div.fill');
      const box = h('div.abs', { style: { border: '2px solid var(--line-strong)', background: '#0a0a0a', overflow: 'visible' } }, inside);
      const lamp = h('span.dot', { style: { background: 'var(--good)' } });
      const head = h('div.row.between.ui', { style: { position: 'absolute', left: '30px', right: '30px', top: '20px', height: '50px', fontSize: '27px' } },
        h('span.state', {}, lamp, h('span.medium', {}, 'your-server')), h('span', { html: Array.from({ length: 9 }, () => '<i style="display:inline-block;width:3px;height:26px;margin-left:11px;background:#404040;transform:skewX(-40deg)"></i>').join('') }));
      const APPS = [['globe', 'shop', true], ['globe', 'blog', true], ['globe', 'api', true], ['hammer', 'Builds'], ['logs', 'Logs'], ['chart', 'Metrics'], ['users', 'Analytics'], ['archive', 'Backups'], ['bell', 'Alerts']];
      const cells = APPS.map(([name, label, app], i) => {
        const cell = h('div.box.ui', { style: { position: 'absolute', width: '286px', height: '142px', left: `${30 + (i % 3) * 306}px`, top: `${90 + Math.floor(i / 3) * 158}px`, padding: '0.8em 0.9em', fontSize: '28px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', borderRadius: '14px', background: app ? '#141414' : '#0a0a0a' } },
          h('div.row.between', { style: { color: app ? 'var(--ink)' : 'var(--muted)' } }, icon(name), app ? h('span.dot', { style: { background: 'var(--good)' } }) : undefined), h('span.medium', {}, label));
        return cell;
      });
      inside.append(head, ...cells);
      root.append(box, one, two, note);
      return (t) => {
        one.move(t, S.line, S.yours - 0.15);
        two.move(t, S.yours, S.out - 0.1, { length: 0.8 });
        note.move(t, S.yours + 0.4, S.out - 0.15, { step: 0.035 });
        const up = spring(t, S.from + 0.05, 1.2, 0.8);
        const out = go(t, S.out - 0.02, 0.5, E.io);
        const land = S.slots.reduce((sum, at) => sum + kick(t, at + 0.2, 16), 0);
        const tile = { x: 960 - TILE / 2, y: CY - TILE / 2, w: TILE, h: TILE, r: TILE * 0.22 };
        const rect = mixRect({ ...BOX, y: BOX.y + (1 - up) * 700 + 3 * land }, tile, out);
        place(box, rect, { s: 1 + 0.02 * kick(t, S.yours, 6) });
        box.style.background = mixColor('#0a0a0a', '#2f4a3c', out);
        box.style.borderColor = `rgb(${lerp(64, 47, out)} ${lerp(64, 74, out)} ${lerp(64, 60, out)})`;
        set(inside, { o: 1 - go(t, S.out - 0.05, 0.16, E.sine) });
        cells.forEach((cell, i) => {
          // From all around, each into its own place.
          const p = spring(t, S.slots[i] - 0.12, 1.5, 0.84);
          const a = (i * 2.4 + 0.6) % (Math.PI * 2);
          set(cell, { x: Math.cos(a) * 1500 * (1 - p), y: Math.sin(a) * 1000 * (1 - p), r: (1 - p) * (i % 2 ? 24 : -24), s: 1 + (1 - p) * 0.6 });
        });
      };
    },
  });

  FILM.scene({
    name: 'end',
    from: T.end.from,
    to: T.length + 1,
    build(root) {
      root.style.setProperty('--glow', '50% 40%');
      const draw = lockup(root, { cy: CY, text: 'Fast, precise and spotless.' });
      const button = h('div.abs.button.primary', { style: { fontSize: '36px', height: '88px', width: '880px', borderRadius: '16px', gap: '18px', left: '520px', top: '742px', letterSpacing: '-0.02em' } }, h('span', {}, 'Get it at github.com/darkdeathoriginal/levi'), icon('arrow'));
      const small = words('Open source. For React, Next.js and Node apps.', 'sub', { width: '1920px', justifyContent: 'center', top: '866px', fontSize: '30px' });
      const dark = h('div.fill', { style: { background: '#000' } });
      root.append(button, small, dark);
      const E_ = T.end;
      return (t) => {
        const from = { x: 960 - TILE / 2, y: CY - TILE / 2, w: TILE, h: TILE, r: TILE * 0.22 };
        const at = Math.min(1, go(t, E_.from, 0.5, E.io));
        draw(t, { ...E_, tile: E_.from - 5, out: undefined }, { rect: from, color: '#2f4a3c' });
        root.style.opacity = 1;
        const p = spring(t, E_.button, 1.5, 0.74);
        set(button, { y: (1 - p) * 70, s: lerp(0.9, 1, p), o: Math.min(1, p * 2) });
        set(button.lastChild, { x: 8 * Math.max(0, Math.sin((t - E_.button - 0.8) * Math.PI)) * (t > E_.button + 0.8 ? 1 : 0) });
        small.move(t, E_.small, undefined, { step: 0.04 });
        set(dark, { o: go(t, E_.fade, 0.5, E.sine) });
      };
    },
  });
})();
