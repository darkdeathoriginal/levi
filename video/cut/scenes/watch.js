/* 38 to 49 s. The whole dashboard, and then three quick looks: logs, metrics, visitors. */
(() => {
  const { go, spring, kick, lerp, clamp, E, h, set, show, words } = M;
  const { icon, figure, chart, dashboard, TRAFFIC, VISITS, VIEWS } = UI;

  // ---------- Everything ----------
  FILM.scene({
    name: 'hero',
    from: T.hero.from,
    to: T.logs.from + 0.5,
    build(root) {
      root.style.perspective = '1900px';
      root.style.perspectiveOrigin = '50% 30%';
      root.style.setProperty('--glow', '50% 80%');
      const line = words('Then see how it runs.', 'big', { width: '1920px', justifyContent: 'center', top: '78px', fontSize: '96px' });
      const dash = dashboard();
      dash.style.fontSize = '17.5px';
      dash.style.transformOrigin = '50% 0';
      root.append(line, dash);
      return (t) => {
        line.move(t, T.hero.line, T.hero.dive);
        const up = spring(t, T.hero.from, 0.85, 0.95);
        const dive = go(t, T.hero.dive, 0.75, E.in);
        set(dash, { x: 160 + dive * 520, y: lerp(900, 262, up) - dive * 260, z: dive * 620, rx: lerp(62, 20, up) - 4 * (t - 38) * (1 - dive) - 14 * dive, s: 1 });
      };
    },
  });

  // ---------- Logs ----------
  const LINES = [
    ['11:51:33', 'GET / 200 in 41ms'],
    ['11:51:39', 'POST /api/cart 200 in 52ms'],
    ['11:51:45', 'Payment provider did not answer within 5s, trying again (1 of 3)', true],
    ['11:51:47', 'GET /products/wool-scarf 200 in 63ms'],
    ['11:51:59', 'GET / 200 in 41ms'],
    ['11:52:16', 'POST /api/cart 200 in 52ms'],
    ['11:52:27', 'GET /products?size=m 200 in 88ms'],
    ['11:52:34', 'Stock updated: 214 products'],
    ['11:52:55', 'Payment provider did not answer within 5s, trying again (2 of 3)', true],
    ['11:53:01', 'GET / 200 in 41ms'],
    ['11:53:12', 'Payment accepted for order 10482'],
    ['11:53:24', 'Receipt sent for order 10482'],
    ['11:53:31', 'GET /products?size=m 200 in 88ms'],
    ['11:53:40', 'GET /products/wool-scarf 200 in 63ms'],
  ];
  FILM.scene({
    name: 'logs',
    from: T.logs.from,
    to: T.metrics.from + 0.5,
    build(root) {
      const S = T.logs;
      root.style.setProperty('--glow', '66% 50%');
      const title = words('Logs.', 'big', { left: '140px', top: '400px', fontSize: '150px' });
      const sub = words('Search every line.', 'sub', { left: '148px', top: '590px', fontSize: '40px' });
      const typed = h('span.mono');
      const caret = h('span', { style: { display: 'inline-block', width: '3px', height: '1.2em', background: 'var(--link)', marginLeft: '3px' } });
      const hint = h('span.mono.muted', {}, 'Search the logs');
      const count = h('div.muted.num', { style: { padding: '0.6em 1em', borderBottom: '1.5px solid var(--line)', fontSize: '0.93em' } });
      const ROW = 41;
      const rows = LINES.map(([time, text, bad]) => {
        const hit = text.toLowerCase().startsWith('payment');
        const found = hit ? h('span', { style: { borderRadius: '4px', margin: '0 -3px', padding: '0 3px' } }, text.slice(0, 7)) : undefined;
        const row = h('div.log', { style: { position: 'absolute', left: 0, right: 0, height: `${ROW}px`, lineHeight: `${ROW}px`, paddingLeft: '26px', fontSize: '23px' } },
          bad ? h('div', { style: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '5px', background: 'var(--bad)' } }) : undefined,
          h('span.muted', {}, `${time}  `), found, hit ? text.slice(7) : text);
        return { row, hit, found };
      });
      const input = h('div.input', { style: { height: '2.6em' } }, hint, typed, caret);
      const box = h('div.box', { style: { position: 'relative', marginTop: '1em', height: '684px', overflow: 'hidden' } }, count, h('div', { style: { position: 'absolute', left: 0, right: 0, top: '66px', bottom: 0 } }, rows.map((r) => r.row)));
      const page = h('div.abs.ui', { style: { left: '690px', top: '150px', width: '1090px', height: '780px' } }, input, box);
      root.append(title, sub, page);
      return (t) => {
        title.move(t, S.from + 0.12);
        sub.move(t, S.from + 0.3);
        const enter = go(t, S.from, 0.9);
        const n = S.search.filter((at) => t >= at).length;
        typed.textContent = 'payment'.slice(0, n);
        hint.style.display = n ? 'none' : 'inline';
        input.style.borderColor = t > S.search[0] - 0.2 ? 'var(--link)' : 'var(--line-strong)';
        const p = spring(t, S.filter, 1.5, 0.86);
        // The box closes around what was found.
        box.style.height = `${lerp(684, 66 + 3 * ROW + 24, p).toFixed(2)}px`;
        set(page, { x: (1 - enter) * 120, y: 210 * p });
        count.textContent = t < S.filter ? `${70 + Math.floor((t - 40) * 3)} lines, following new ones` : '3 lines';
        let kept = 0;
        rows.forEach(({ row, hit, found }, i) => {
          const y = 10 + i * ROW;
          const on = go(t, S.from + 0.1 + i * 0.025, 0.4);
          const to = 10 + kept * ROW;
          if (hit) kept++;
          set(row, { y: lerp(y, hit ? to : to - 6, p), x: (1 - on) * 30 , o: hit ? on : on * (1 - go(t, S.filter, 0.16, E.sine)) });
          if (found) found.style.background = `rgb(92 171 255 / ${(0.28 * go(t, S.filter + 0.1, 0.3)).toFixed(3)})`;
        });
      };
    },
  });

  // ---------- Metrics ----------
  FILM.scene({
    name: 'metrics',
    from: T.metrics.from,
    to: T.visitors.from + 0.5,
    build(root) {
      const S = T.metrics;
      root.style.setProperty('--glow', '50% 100%');
      const title = words('Metrics.', 'big', { left: '140px', top: '100px', fontSize: '150px' });
      const sub = words('Traffic, speed, memory.', 'sub', { left: '148px', top: '290px', fontSize: '40px' });
      const FIGURES = [['Requests', 132.8, 1, 'K', 270], ['95% answered within', 121, 0, 'ms', 340], ['Memory now', 640, 0, 'MB', 286]];
      const tiles = FIGURES.map(([name, , , unit, wide]) => {
        const element = figure(name, '0', unit);
        element.classList.add('box');
        Object.assign(element.style, { padding: '0.9em 1.1em', width: `${wide}px`, whiteSpace: 'nowrap' });
        element.value = element.querySelector('b').firstChild;
        return element;
      });
      const strip = h('div.abs.row.ui', { style: { left: '848px', top: '128px', gap: '18px', fontSize: '27px' } }, tiles);
      const graph = chart({ width: 1700, height: 560, top: 200, ticks: [0, 50, 100, 150, 200], labels: ['11:50', '17:50', '23:50', '05:50', '11:50'], series: [{ values: TRAFFIC, color: '#338ced' }], size: 24, thick: 5, pad: { top: 14, right: 20, bottom: 52, left: 70 } });
      const holder = h('div.abs', { style: { left: '90px', top: '420px' } }, graph);
      const tag = h('div.abs.ui.num', { style: { background: 'var(--ink)', color: 'var(--on-ink)', borderRadius: '10px', padding: '0.25em 0.7em', fontWeight: 600, whiteSpace: 'nowrap', fontSize: '28px', width: '160px', textAlign: 'center' } });
      root.append(title, sub, strip, holder, tag);
      return (t) => {
        title.move(t, S.from + 0.1);
        sub.move(t, S.from + 0.28, undefined, { step: 0.04 });
        const p = go(t, S.draw, 2.3, (x) => 1 - (1 - x) ** 2.4);
        const [head] = graph.grow(p);
        tag.textContent = `${Math.round(head.value)} / min`;
        set(tag, { x: Math.min(1920 - 140 - 160, 90 + head.x - 80), y: 420 + head.y - 78, o: go(t, S.draw + 0.1, 0.2) });
        tiles.forEach((tile, i) => {
          const [, value, digits] = FIGURES[i];
          const on = spring(t, S.from + 0.2 + i * 0.09, 1.7, 0.75);
          set(tile, { y: (1 - on) * -60, o: Math.min(1, on * 2) });
          tile.value.textContent = `${(value * go(t, S.from + 0.25 + i * 0.09, 1.4)).toFixed(digits)} `;
        });
      };
    },
  });

  // ---------- Visitors ----------
  FILM.scene({
    name: 'visitors',
    from: T.visitors.from,
    to: T.server.from + 0.5,
    build(root) {
      const S = T.visitors;
      root.style.setProperty('--glow', '32% 50%');
      const title = words('Visitors.', 'big', { left: '1270px', top: '236px', fontSize: '132px' });
      const sub = words('Counted without cookies.', 'sub', { left: '1277px', top: '404px', fontSize: '38px' });
      const number = h('span.num', { style: { fontSize: '190px', fontWeight: 600, letterSpacing: '-0.05em', lineHeight: 1, color: '#fff', display: 'inline-block' } });
      const dot = h('span.dot', { style: { background: 'var(--good)', width: '20px', height: '20px' } });
      const now = h('div.abs', { style: { left: '1270px', top: '590px' } }, number, h('div.row', { style: { gap: '16px', fontSize: '38px', letterSpacing: '-0.02em', color: 'var(--ink)', marginTop: '18px', whiteSpace: 'nowrap' } }, dot, 'here right now'));
      const graph = chart({ width: 980, height: 390, top: 400, ticks: [0, 100, 200, 300, 400], labels: ['20 Dec', '22 Dec', '24 Dec', '27 Dec'], series: [{ values: VIEWS, color: '#e76624' }, { values: VISITS, color: '#338ced' }], size: 21, thick: 4 });
      const key = (name, color) => h('span.row.muted', { style: { gap: '0.5em' } }, h('span', { style: { width: '1.2em', height: '3px', borderRadius: '2px', background: color } }), name);
      const FROM = [['Google', 951], ['Direct or unknown', 623], ['Instagram', 249]];
      const bars = FROM.map(([name, value]) => {
        const bar = h('div', { style: { position: 'absolute', inset: '0 auto 0 0', width: `${(value / 951) * 84}%`, background: '#338ced30', borderRadius: '0.35em', transformOrigin: '0 0' } });
        const total = h('span.num.medium');
        return { bar, total, value, row: h('div', { style: { position: 'relative', height: '2em', marginTop: '0.35em' } }, bar, h('div.row.between', { style: { position: 'relative', height: '100%', paddingLeft: '0.7em' } }, h('span', {}, name), total)) };
      });
      const panel = h('div.panel.ui.lift', { style: { width: '1050px', height: '780px', padding: '1.2em 1.3em', fontSize: '25px' } },
        h('div.row.between', { style: { marginBottom: '0.8em' } }, h('span.semi', {}, 'Visitors per 6 hours'), h('span.row.small', { style: { gap: '1.3em' } }, key('Visitors', 'var(--series-1)'), key('Page views', 'var(--series-2)'))),
        graph, h('div.semi', { style: { marginTop: '0.9em' } }, 'Came from'), bars.map((b) => b.row));
      root.append(title, sub, now, panel);
      return (t) => {
        title.move(t, S.from + 0.12);
        sub.move(t, S.from + 0.3, undefined, { step: 0.05 });
        const enter = go(t, S.from, 0.9);
        set(panel, { x: 140 - (1 - enter) * 120, y: 150 });
        graph.grow(go(t, S.draw, 1.7, (x) => 1 - (1 - x) ** 2.4));
        bars.forEach(({ bar, total, value }, i) => {
          const p = go(t, S.draw + 0.35 + i * 0.1, 0.9);
          set(bar, { sx: Math.max(0.001, p) });
          total.textContent = Math.round(value * p).toLocaleString('en');
        });
        // Somebody arrives on each beat.
        const beats = [46.5, 47, 47.5, 48, 48.5];
        const people = 7 + beats.filter((b) => t >= b).length;
        number.textContent = people;
        const hit = beats.reduce((sum, b) => sum + kick(t, b, 9), 0);
        set(number, { y: -10 * clamp(hit) });
        set(dot, { s: 1 + 0.5 * clamp(hit) });
        set(now, { o: go(t, S.from + 0.35, 0.35) });
      };
    },
  });
})();
