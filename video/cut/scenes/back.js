/* 24 to 30 s. One idea: going back takes two clicks and a few seconds. The words in the menu are the product's own. */
(() => {
  const { go, spring, kick, lerp, E, h, set, show, words } = M;
  const { state, live, source, pointer, icon } = UI;
  const S = T.back;

  /** Where something is inside of something else, without transforms. */
  FILM.spot = (element, inside) => {
    let [x, y] = [element.offsetWidth / 2, element.offsetHeight / 2];
    for (let e = element; e && e !== inside; e = e.offsetParent) {
      x += e.offsetLeft;
      y += e.offsetTop;
    }
    return { x, y };
  };
  /** A hand on the mouse: path is [second it arrives, x, y]; it leaves the last place at `stay`. */
  FILM.hand = (t, path) => {
    let [, x, y] = path[0];
    for (let i = 1; i < path.length; i++) {
      const [at, nx, ny, takes = 0.5] = path[i];
      const p = go(t, at - takes, takes, E.io);
      // It moves on a slight curve.
      x = lerp(x, nx, p);
      y = lerp(y, ny, p) - Math.sin(Math.PI * p) * 26;
    }
    return { x, y };
  };

  FILM.scene({
    name: 'back',
    from: S.from,
    to: S.out + 0.5,
    build(root) {
      root.style.perspective = '2200px';
      root.style.setProperty('--glow', '66% 50%');
      const one = words('Roll back', 'big', { left: '140px', top: '392px' });
      const two = words('in seconds.', 'big', { left: '140px', top: '514px' });
      const note = words('No rebuild. The last five versions stay ready.', 'sub', { left: '144px', top: '668px', fontSize: '30px', width: '420px', flexWrap: 'wrap', gap: '0 0.26em', lineHeight: '1.35' });

      const button = h('span.button', {}, 'Roll back');
      const places = [];
      const row = (message, commit, time, ago) => {
        const slot = h('span', { style: { display: 'inline-block', width: '3.4em', height: '1.4em' } });
        places.push(slot);
        return h('div', { style: { gridTemplateColumns: 'minmax(0,1fr) 7em', padding: '1.05em 1.3em' } },
          h('div', {}, h('div.row', { style: { gap: '0.6em' } }, h('span.medium', {}, message), slot), source('main', commit)),
          h('div', {}, state('Ready'), h('div.muted.small', { style: { paddingLeft: '1.14em' } }, ago)));
      };
      const rows = [
        row('Show delivery dates in the cart', '4646303', '1m 6s', '3 hours ago'),
        row('Remember the chosen currency', 'beaad4a', '1m 11s', '7 hours ago'),
        row('Search products while typing', '4965415', '1m 4s', '23 hours ago'),
        row('Sort the sale by discount', 'c08d1e2', '1m 9s', '2 days ago'),
      ];
      const confirm = h('span.button', { style: { width: '100%' } });
      const menu = h('div.abs', { style: { width: '19em', border: '1.5px solid var(--line-strong)', borderRadius: '0.6em', background: 'var(--raised)', padding: '0.9em', boxShadow: '0 40px 80px #000c', transformOrigin: '82% 0' } },
        h('p', { html: 'Production goes back to <span class="mono" style="font-size:.93em">beaad4a</span> from 7 hours ago: Remember the chosen currency' }),
        h('p.muted', { style: { fontSize: '0.93em', margin: '0.8em 0' } }, 'It takes a few seconds, without a build.'), confirm);
      const chip = live();
      Object.assign(chip.style, { position: 'absolute', left: 0, top: 0 });
      const glow = h('div.abs', { style: { background: '#5fc77d', borderRadius: '0' } });
      const list = h('div.box.deploys', { style: { position: 'relative', marginTop: '1.5em', overflow: 'hidden' } }, glow, rows);
      const hand = pointer();
      const page = h('div.abs.ui', { style: { width: '1040px', height: '800px', left: '760px', top: '140px', fontSize: '29px' } },
        h('div.row.between', {}, h('div', {}, h('div.semi', { style: { fontSize: '1.5em', letterSpacing: '-0.03em' } }, 'shop'), h('div.muted', {}, 'Every push to main goes live by itself.')),
          h('div.row', { style: { gap: '0.57em' } }, button, h('span.button', {}, 'Deploy'), h('span.button.primary', {}, 'Visit', icon('external')))),
        list, chip, menu, hand);
      root.append(one, two, note, page);
      let at;

      return (t) => {
        if (!at) {
          at = { button: FILM.spot(button, page), slots: places.map((p) => FILM.spot(p, page)), rows: rows.map((r) => [r.offsetTop, r.offsetHeight]), chip: [chip.offsetWidth, chip.offsetHeight] };
          menu.style.left = `${at.button.x - menu.offsetWidth * 0.82}px`;
          menu.style.top = `${at.button.y + 66}px`;
          at.confirm = FILM.spot(confirm, page);
        }
        const enter = spring(t, S.from + 0.1, 1.1, 0.85);
        const leave = go(t, S.out, 0.45, E.in);
        set(page, { x: (1 - enter) * 160 - leave * 500, ry: (1 - enter) * -14 + 1.6 * Math.sin((t - 24) * 0.7), rx: (1 - enter) * 8, s: 1 });
        one.move(t, S.line, S.out);
        two.move(t, S.line + 0.12, S.out + 0.04);
        note.move(t, S.note, S.out, { step: 0.04 });

        const p = FILM.hand(t, [[0, 900, 900], [S.open - 0.05, at.button.x + 6, at.button.y + 4, 0.75], [S.confirm - 0.05, at.confirm.x + 40, at.confirm.y + 4, 0.6], [S.live + 0.6, 860, 860, 0.7]]);
        const click = kick(t, S.open, 14) + kick(t, S.confirm, 14);
        set(hand, { x: p.x - 8, y: p.y - 4, s: 1 - 0.16 * Math.min(1, click), o: go(t, S.from + 0.45, 0.25) });
        set(button, { s: 1 - 0.05 * kick(t, S.open, 12) });
        button.style.background = t > S.open - 0.25 && t < S.live ? 'var(--hover)' : 'var(--panel)';

        const open = spring(t, S.open + 0.02, 2, 0.75);
        const shut = go(t, S.live - 0.12, 0.2, E.sine);
        set(menu, { s: lerp(0.86, 1, open) - 0.04 * shut, y: (1 - open) * -12, o: Math.min(1, open * 1.6) * (1 - shut) });
        const label = t < S.confirm ? 'Roll back to this' : 'Going live\u2026';
        if (confirm.textContent !== label) confirm.textContent = label;
        confirm.style.background = t > S.confirm - 0.2 ? 'var(--hover)' : 'var(--panel)';
        confirm.style.color = t < S.confirm ? 'var(--ink)' : 'var(--muted)';
        set(confirm, { s: 1 - 0.03 * kick(t, S.confirm, 12) });

        // "Live" jumps to the version before.
        const jump = spring(t, S.live, 1.7, 0.66);
        const [a, b] = at.slots;
        const [w, height] = at.chip;
        set(chip, { x: lerp(a.x, b.x, jump) - w / 2 + 22 * Math.sin(Math.PI * M.clamp(jump)), y: lerp(a.y, b.y, jump) - height / 2, s: 1 + 0.25 * kick(t, S.live, 5) });
        chip.style.background = 'var(--panel)';
        glow.style.width = '100%';
        glow.style.height = `${at.rows[1][1]}px`;
        set(glow, { y: at.rows[1][0], o: 0.14 * kick(t, S.live + 0.12, 2.2) });
      };
    },
  });
})();
