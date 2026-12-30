/* 30 to 38 s. One idea: a pull request has an address of its own, for as long as it is open. */
(() => {
  const { go, spring, kick, lerp, E, h, set, show, words } = M;
  const { svg, icon, mark, state, shop, browser, pointer } = UI;
  const S = T.previews;
  const [W, H, SMALL] = [760, 570, 540 / 760];
  const TOP = 236;
  const MAIN = 940;
  const PULLS = [
    { number: 42, branch: 'gift-cards', page: { item: 'card', title: 'Gift card', price: 'From $10', note: ['lock', 'Pay with a code'], buy: 'Send a gift', grid: false } },
    { number: 43, branch: 'new-cart', page: { item: 'mug', title: 'Stone mug', price: '$22', note: ['truck', 'Free over $40'], buy: 'Add to cart', grid: false } },
    { number: 44, branch: 'dark-theme', page: { item: 'beanie', title: 'Ribbed beanie', price: '$34', note: ['truck', 'Arrives Friday'], buy: 'Add to cart', grid: false, night: true } },
  ];

  FILM.scene({
    name: 'previews',
    from: S.from,
    to: S.out + 0.7,
    build(root) {
      const center = { width: '1920px', justifyContent: 'center', top: '76px', fontSize: '82px' };
      const one = words('Every pull request gets its own address.', 'mid', center);
      const two = words('Merge it, and the preview cleans itself up.', 'mid', center);

      // The comment on the pull request.
      const status = state('Building');
      const link = h('span.link', { style: { display: 'inline-block' } }, 'Open the preview');
      const cell = (width, ...inside) => h('div', { style: { width } }, ...inside);
      const comment = h('div.panel.ui.lift', { style: { width: '1180px', fontSize: '30px', left: '370px', top: '330px' } },
        h('div.row', { style: { gap: '0.6em', padding: '0.85em 1.2em', borderBottom: '1.5px solid var(--line)', color: 'var(--ink)' } }, h('span', { style: { color: 'var(--good)', display: 'flex' } }, UI.icon('branch')), h('span.semi', {}, 'Let customers pay with gift cards'), h('span.muted', {}, '#42')),
        h('div.row', { style: { gap: '0.6em', padding: '1em 1.2em 0.4em' } }, mark({ width: '1.7em', height: '1.7em' }), h('span.semi', {}, 'levi'), h('span.muted.small', { style: { border: '1.5px solid var(--line-strong)', borderRadius: '99em', padding: '0 0.6em', fontSize: '0.75em' } }, 'bot'), h('span.muted', {}, 'commented just now')),
        h('div', { style: { padding: '0.6em 1.2em 1.4em' } },
          h('div.box', {},
            h('div.row.muted.small', { style: { padding: '0.5em 1em', borderBottom: '1.5px solid var(--line)' } }, cell('21%', 'Project'), cell('25%', 'Status'), cell('35%', 'Preview'), cell('19%', 'Commit')),
            h('div.row', { style: { padding: '0.75em 1em' } }, cell('21%', h('b.semi', {}, 'shop')), cell('25%', status), cell('35%', link), cell('19%', h('span.mono', { style: { fontSize: '0.9em' } }, '9157889'))))));
      const hand = pointer();

      // The branches under the windows.
      const graph = svg('', { width: 1920, height: 1080, viewBox: '0 0 1920 1080', style: 'position:absolute;inset:0' });
      const NS = graph.namespaceURI;
      const draw = (d, color, width) => {
        const path = document.createElementNS(NS, 'path');
        Object.entries({ d, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linecap': 'round', pathLength: 1, 'stroke-dasharray': '1 1' }).forEach(([k, v]) => path.setAttribute(k, v));
        graph.append(path);
        return path;
      };
      const trunk = draw(`M-20,${MAIN} L1940,${MAIN}`, '#404040', 4);
      const word = h('div.abs.mono.muted', { style: { left: '130px', top: `${MAIN + 22}px`, fontSize: '26px' } }, 'main');
      const pulls = PULLS.map(({ number, branch, page }, i) => {
        const cx = 400 + i * 560;
        const view = browser(`shop-git-${branch}.apps.example.com`, shop(page));
        view.style.transformOrigin = '50% 100%';
        view.style.boxShadow = 'none';
        const label = h('div.abs.row.ui', { style: { width: '540px', left: `${cx - 270}px`, top: `${TOP + H * SMALL + 26}px`, justifyContent: 'center', gap: '0.5em', fontSize: '26px' } }, h('span', { style: { color: 'var(--good)', display: 'flex' } }, icon('branch')), h('span.medium', {}, branch), h('span.muted', {}, `#${number}`));
        const top = TOP + H * SMALL + 88;
        const line = draw(`M${cx - 190},${MAIN} C${cx - 60},${MAIN} ${cx},${MAIN - 70} ${cx},${top}`, '#8a8a8a', 4);
        const node = h('div.abs', { style: { width: '22px', height: '22px', borderRadius: '50%', background: '#ededed', border: '5px solid #000', boxSizing: 'content-box' } });
        return { cx, view, label, line, node, top };
      });
      const merged = h('div.abs', { style: { width: '160px', height: '160px', borderRadius: '50%', border: '3px solid var(--good)' } });
      const chip = UI.live();
      Object.assign(chip.style, { position: 'absolute', left: `${pulls[0].cx - 190 - 34}px`, top: `${MAIN - 74}px`, fontSize: '28px' });
      root.append(chip, one, two, graph, word, ...pulls.flatMap((p) => [p.label, p.node, p.view]), merged, comment, hand);
      let at;

      return (t) => {
        at ??= FILM.spot(link, root);
        one.move(t, S.line, S.merge - 0.4, { step: 0.045 });
        two.move(t, S.merge + 0.1, undefined, { step: 0.045 });

        const enter = spring(t, S.from + 0.12, 1.2, 0.82);
        const gone = go(t, S.windows[0] - 0.12, 0.4, E.in);
        set(comment, { x: (1 - enter) * 900, y: gone * 40, s: 1 - 0.1 * gone, o: 1 - gone });
        const ready = t >= S.ready;
        status.to(ready ? 'Ready' : 'Building', t);
        set(status.dot, { s: 1 + 0.9 * kick(t, S.ready, 6) });
        const shown = go(t, S.ready + 0.08, 0.45);
        M.reveal(link, link.offsetWidth, link.offsetHeight, shown, 'left', 6);
        const p = FILM.hand(t, [[0, 1500, 1010], [S.click - 0.05, at.x + 30, at.y + 6, 0.75], [S.click + 1.1, 1240, 1160, 0.7]]);
        set(hand, { x: p.x - 8, y: p.y - 4, s: 1 - 0.16 * kick(t, S.click, 14), o: go(t, S.ready - 0.1, 0.2) * (1 - go(t, S.click + 0.9, 0.2)) });
        set(link, { s: 1 - 0.04 * kick(t, S.click, 12) });

        trunk.setAttribute('stroke-dashoffset', 1 - go(t, S.windows[0] - 0.1, 0.8, E.io));
        set(word, { o: go(t, S.windows[0] + 0.1, 0.4) });
        pulls.forEach(({ cx, view, label, line, node, top }, i) => {
          const start = S.windows[i];
          const grow = go(t, start, 0.55, E.io);
          const open = spring(t, start + (i ? 0.22 : 0.02), 1.5, 0.74);
          const closed = i ? 0 : go(t, S.merge, 0.42, E.in);
          const back = i ? 0 : go(t, S.merge + 0.3, S.gone - S.merge - 0.3 + 0.05, E.io);
          // The first one opens out of the link that was clicked.
          const from = i ? { x: cx, y: top } : { x: at.x, y: at.y + 200 };
          const s = SMALL * Math.max(0, open) * (1 - closed);
          view.style.width = `${W}px`;
          view.style.height = `${H}px`;
          set(view, { x: lerp(from.x, cx, open) - W / 2, y: lerp(from.y, TOP + H * SMALL, open) - H + closed * 80, s: Math.max(0.001, s), r: (1 - open) * (i ? 5 : -4), o: t < start ? 0 : Math.min(1, open * 3) * (1 - closed * closed) });
          set(label, { y: (1 - open) * 20, o: go(t, start + 0.4, 0.3) * (1 - go(t, S.merge, 0.25) * (i ? 0 : 1)) });
          line.setAttribute('stroke-dashoffset', (1 - grow * (1 - back)).toFixed(4));
          line.style.visibility = t < start || back >= 1 ? 'hidden' : 'inherit';
          const point = line.getPointAtLength(line.getTotalLength() * grow * (1 - back));
          set(node, { x: point.x - 16, y: point.y - 16, o: t < start ? 0 : 1 });
          node.style.background = back > 0 ? 'var(--good)' : '#ededed';
        });
        const born = spring(t, S.gone + 0.05, 1.9, 0.6);
        set(chip, { s: Math.max(0.001, born), y: (1 - born) * 40, o: Math.min(1, born * 3) });
        const wave = go(t, S.gone, 0.8, E.soft);
        set(merged, { x: pulls[0].cx - 190 - 80, y: MAIN - 80, s: 0.15 + wave, o: t < S.gone ? 0 : 1 - wave });
      };
    },
  });
})();
