/* The parts that the scenes are made of: pieces of the real dashboard, the mark, a browser and the app inside it. */
globalThis.UI = (() => {
  const { h, clamp, reveal } = globalThis.M;

  // Icons that the dashboard uses, from Lucide (ISC licence).
  const ICONS = {
    branch: '<path d="M15 6a9 9 0 0 0-9 9V3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/>',
    house: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/>',
    logs: '<path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/>',
    chart: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="m19 9-5 5-4-4-3 3"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    settings: '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    updown: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
    sidebar: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/>',
    user: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
    hammer: '<path d="m15 12-9.373 9.373a1 1 0 0 1-3.001-3L12 9"/><path d="m18 15 4-4"/><path d="m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172v-.344a2 2 0 0 0-.586-1.414l-1.657-1.657A6 6 0 0 0 12.516 3H9l1.243 1.243A6 6 0 0 1 12 8.485V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5"/>',
    archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
    bell: '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    search: '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
    arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    truck: '<path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>',
  };
  function svg(inside, props = {}) {
    const holder = document.createElement('div');
    holder.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" ${Object.entries(props).map(([k, v]) => `${k}="${v}"`).join(' ')}>${inside}</svg>`;
    return holder.firstChild;
  }
  const icon = (name) => svg(ICONS[name], { viewBox: '0 0 24 24', class: 'icon' });

  // ---------- The mark, from apps/web/src/components/mark.tsx ----------
  const SWORD = `<g stroke="#2f4a3c" stroke-width="1.3"><path d="M13.8 3.6 18.2 -0.4V21H13.8Z" fill="#fff"/><path d="M13.2 8.9 18.8 3.8M13.2 14.2 18.8 9.1" fill="none" stroke-width="1.2"/><path d="M12 21H20V23.4H17.8V30.6H14.2V23.4H12Z" fill="#c9d6cd"/></g>`;
  /** The swords alone, on 32 by 32. pose(side, away, turn): side 0 or 1, how far out along the blade, how much it is turned. */
  function swords() {
    const element = svg('<g></g><g></g>', { viewBox: '0 0 32 32', style: 'position:absolute;inset:0;width:100%;height:100%;overflow:visible' });
    const groups = [...element.children];
    groups.forEach((g) => (g.innerHTML = SWORD));
    element.pose = (side, away = 0, turn = 0) =>
      groups[side].setAttribute('transform', `translate(16 14.6)${side ? '' : ' scale(-1 1)'} rotate(${40 + turn}) translate(-16 ${-13.6 + away})`);
    element.pose(0);
    element.pose(1);
    return element;
  }
  const mark = (style = {}) => {
    const element = h('div', { style: { position: 'relative', width: '1.43em', height: '1.43em', borderRadius: '22%', background: 'var(--cape)', overflow: 'hidden', flex: 'none', ...style } }, swords());
    return element;
  };

  // ---------- Parts ----------
  const STATES = { Queued: '--muted', Building: '--wait', Starting: '--wait', Ready: '--good', Failed: '--bad' };
  function state(first) {
    const dot = h('span.dot');
    const label = h('span');
    const element = h('span.state', {}, dot, label);
    element.dot = dot;
    element.to = (name, t = 0) => {
      if (label.textContent !== name) label.textContent = name;
      dot.style.background = `var(${STATES[name]})`;
      dot.style.opacity = name === 'Building' || name === 'Starting' ? (0.75 + 0.25 * Math.cos(t * Math.PI * 2)).toFixed(3) : 1;
    };
    element.to(first);
    return element;
  }
  const live = () => h('span.live', {}, 'Live');
  const source = (branch, commit) => h('div.source', {}, icon('branch'), h('span', {}, branch), h('span.mono', {}, commit));
  const pointer = () => svg('<path d="M5 3 5 19.5 9.2 15.6 11.9 21.8 14.9 20.5 12.2 14.4 18 14.2Z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/>', { viewBox: '0 0 24 24', class: 'pointer' });
  const figure = (name, value, unit, note) => h('div.figure', {}, h('div.muted', {}, name), h('b.num', { html: `${value}${unit ? ` <small>${unit}</small>` : ''}` }), note ? h('div.muted.small', {}, note) : undefined);
  const lines = (seconds) => (seconds < 60 ? `${Math.floor(seconds)}s` : `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`);

  // ---------- The shop ----------
  const ART = {
    scarf: '<path d="M66 44 88 41 94 100 72 103Z" fill="#a84322"/><path d="M69.3 62 91 59.500M71 76 92.5 73.500M72 88 93.5 85.5" stroke="#f0a57f" stroke-width="4"/><path d="M75 103v8M81 102.500v8M87 102v8M92 101v8" stroke="#a84322" stroke-width="3.4" stroke-linecap="round"/><ellipse cx="58" cy="38" rx="31" ry="15" fill="none" stroke="#a84322" stroke-width="17"/><path d="M26.5 40c4 11 17 16 31.5 16s28-5 31.5-16" fill="none" stroke="#c4532d" stroke-width="18" stroke-linecap="round"/><path d="M36 47l-5 10M47 51l-3 11M59 52.500v12M71 51l3 11M81 47l5 9" stroke="#f0a57f" stroke-width="4"/>',
    beanie: '<circle cx="60" cy="24" r="11" fill="#e9d9b8"/><path d="M24 80c0-32 16-48 36-48s36 16 36 48Z" fill="#3e5c76"/><path d="M42 78c0-22 5-36 11-44M78 78c0-22-5-36-11-44M60 78V34" stroke="#5f82a0" stroke-width="4" fill="none"/><rect x="18" y="74" width="84" height="22" rx="9" fill="#2c4358"/>',
    mug: '<path d="M82 46h9a13 13 0 0 1 13 13v6a13 13 0 0 1-13 13h-9" fill="none" stroke="#d9a441" stroke-width="8"/><path d="M26 32h60v52a14 14 0 0 1-14 14H40a14 14 0 0 1-14-14Z" fill="#d9a441"/><path d="M26 52h60v12H26Z" fill="#f0c66d"/>',
    socks: '<path d="M34 18h24v44l22 20a12 12 0 0 1-16 18L37 80a10 10 0 0 1-3-7Z" fill="#5d7a5b"/><path d="M34 18h24v12H34Z" fill="#c9d6b8"/><path d="M34 40h24M34 50h24" stroke="#86a383" stroke-width="4"/>',
    card: '<g transform="rotate(-7 60 60)"><rect x="14" y="30" width="92" height="60" rx="8" fill="#c4532d"/><path d="M14 56h92v11H14Z" fill="#f3d9a6"/><path d="M34 30h11v60H34Z" fill="#f3d9a6"/><path d="M39 59c-15-3-19-19-9-20 7 0 9 11 9 20Zm1 0c15-3 19-19 9-20-7 0-9 11-9 20Z" fill="none" stroke="#fff3da" stroke-width="4.5" stroke-linejoin="round"/></g>',
    candle: '<path d="M60 14c8 10 8 18 0 22-8-4-8-12 0-22Z" fill="#e8a23c"/><path d="M60 34v10" stroke="#3a332a" stroke-width="3"/><rect x="36" y="44" width="48" height="58" rx="7" fill="#b98a9e"/><rect x="36" y="62" width="48" height="22" fill="#f3e6ea"/>',
  };
  const art = (name) => svg(ART[name], { viewBox: '0 0 120 120' });
  /** note: a feature that a branch adds. */
  function shop({ night = false, item = 'scarf', title = 'Wool scarf', price = '$48', note = ['truck', 'Arrives Thursday'], buy = 'Add to cart', grid = true } = {}) {
    const extra = h('div.note', {}, icon(note[0]), note[1]);
    const element = h(`div.shop${night ? '.night' : ''}`, {},
      h('nav', {}, h('b', {}, 'shop'), h('div', {}, h('span', {}, 'New'), h('span', {}, 'Sale'), h('span', {}, 'Cart'))),
      h('div.hero', {}, h('div.tile', {}, art(item)), h('div.about', {}, h('h3', {}, title), h('p', {}, price), extra, h('span.buy', {}, buy))),
      grid ? h('div.grid', {}, ['beanie', 'mug', 'socks', 'candle'].map((name) => h('div.tile', {}, art(name)))) : undefined,
    );
    element.note = extra;
    return element;
  }
  function browser(address, page, { badge = false } = {}) {
    const chip = badge ? live() : undefined;
    const element = h('div.window.ui.lift', {},
      h('div.bar', {}, h('div.lights', {}, h('i'), h('i'), h('i')), h('div.address', {}, icon('lock'), address), chip),
      h('div.page', {}, page));
    element.chip = chip;
    return element;
  }

  // ---------- Charts, drawn as the dashboard draws them ----------
  /** series: [{ values, color }]. grow(p) uncovers it from the left; it returns the points at the edge. */
  function chart({ width, height, top, series, ticks, labels, size = 20, pad = { top: 14, right: 14, bottom: 40, left: 64 }, thick = 3.5 }) {
    const x = (k) => pad.left + k * (width - pad.left - pad.right);
    const y = (v) => height - pad.bottom - (v / top) * (height - pad.top - pad.bottom);
    const id = `c${(chart.count = (chart.count ?? 0) + 1)}`;
    const path = ({ values }) => values.map((v, i) => `${x(i / (values.length - 1)).toFixed(1)},${y(v).toFixed(1)}`).join(' L');
    const element = svg(
      `<clipPath id="${id}"><rect x="0" y="0" width="0" height="${height}"/></clipPath>` +
        ticks.map((v) => `<line x1="${pad.left}" x2="${width - pad.right}" y1="${y(v)}" y2="${y(v)}" stroke="#2a2a2a" stroke-width="1.5"/><text x="${pad.left - 14}" y="${y(v)}" dy="0.34em" text-anchor="end" fill="#a0a0a0" font-size="${size}">${v}</text>`).join('') +
        labels.map((l, i) => `<text x="${x(i / (labels.length - 1))}" y="${height - 8}" text-anchor="${i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle'}" fill="#a0a0a0" font-size="${size}">${l}</text>`).join('') +
        `<g clip-path="url(#${id})">${series.map((s) => `<path d="M${x(0)},${y(0)} L${path(s)} L${x(1)},${y(0)} Z" fill="${s.color}" opacity="0.13"/><path d="M${path(s)}" fill="none" stroke="${s.color}" stroke-width="${thick}" stroke-linejoin="round" stroke-linecap="round"/>`).join('')}</g>` +
        series.map((s) => `<circle r="${thick * 2.2}" fill="${s.color}" stroke="#0a0a0a" stroke-width="3" visibility="hidden"/>`).join(''),
      { width, height, viewBox: `0 0 ${width} ${height}`, style: 'display:block;overflow:visible' },
    );
    const cover = element.querySelector('rect');
    const heads = [...element.querySelectorAll('circle')];
    element.grow = (p) => {
      cover.setAttribute('width', x(p).toFixed(2));
      return series.map((s, i) => {
        const at = clamp(p) * (s.values.length - 1);
        const k = Math.min(s.values.length - 2, Math.floor(at));
        const value = s.values[k] + (s.values[k + 1] - s.values[k]) * (at - k);
        heads[i].setAttribute('visibility', p > 0 ? 'inherit' : 'hidden');
        heads[i].setAttribute('cx', x(p).toFixed(2));
        heads[i].setAttribute('cy', y(value).toFixed(2));
        return { x: x(p), y: y(value), value };
      });
    };
    element.grow(0);
    return element;
  }
  const random = (n) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  // A day of traffic, as in docs/screenshots/metrics-dark.png.
  const TRAFFIC = Array.from({ length: 110 }, (_, i) => {
    const k = i / 109;
    const base = k < 0.13 ? 165 : k < 0.42 ? 165 - 110 * ((k - 0.13) / 0.29) ** 0.85 : k < 0.66 ? 52 : 52 + 105 * ((k - 0.66) / 0.34) ** 1.5;
    return base + (random(i) - 0.5) * base * 0.2;
  });
  const VISITS = [130, 67, 49, 82, 132, 66, 45, 81, 150, 68, 46, 86, 135, 68, 43, 78, 138, 80, 47, 84, 141, 73, 47, 90, 133, 71, 50, 83];
  const VIEWS = [297, 151, 115, 180, 290, 148, 96, 184, 353, 145, 97, 207, 306, 144, 102, 171, 323, 180, 111, 184, 323, 158, 103, 208, 291, 165, 112, 196];

  // ---------- The dashboard with a project in it ----------
  function dashboard() {
    const item = (name, label, on) => h(`div.item${on ? '.on' : ''}`, {}, icon(name), label);
    const deploy = (message, branch, commit, time, kind, ago, isLive) =>
      h('div', {},
        h('div', {}, h('div.row', { style: { gap: '0.57em' } }, h('span.medium', {}, message), isLive ? live() : undefined), source(branch, commit)),
        h('div', {}, state('Ready'), h('div.muted', { style: { paddingLeft: '1.14em' } }, time)),
        h('div.muted', {}, kind, h('div', {}, ago)), icon('more'));
    return h('div.dash.ui.lift', {},
      h('aside', {},
        h('div.row.between', { style: { height: '2.29em', paddingLeft: '0.57em' } }, h('div.row.semi', { style: { gap: '0.57em', fontSize: '1.14em' } }, mark(), 'Levi'), h('span.muted.row', { style: { paddingRight: '0.6em' } }, icon('sidebar'))),
        h('div.input.between', {}, h('span.row.medium', { style: { gap: '0.6em' } }, h('span.dot', { style: { background: 'var(--good)' } }), 'shop'), h('span.muted.row', {}, icon('updown'))),
        h('div', {}, item('house', 'Overview', true), item('layers', 'Deployments'), item('logs', 'Logs'), item('chart', 'Metrics'), item('users', 'Analytics'), item('settings', 'Settings')),
        h('div.item', { style: { marginTop: 'auto', color: 'var(--ink)' } }, icon('user'), 'you@example.com')),
      h('main', {},
        h('div.crumbs', {}, h('span.muted', {}, 'Projects'), h('span.muted', {}, '/'), h('span.medium', {}, 'shop')),
        h('div.body', {},
          h('div.row.between', {},
            h('div', {}, h('div.semi', { style: { fontSize: '1.43em' } }, 'shop'), h('div.muted', {}, 'Every push to main goes live by itself.')),
            h('div.row', { style: { gap: '0.57em' } }, h('span.button', {}, 'you/shop'), h('span.button', {}, 'Roll back'), h('span.button', {}, 'Deploy'), h('span.button.primary', {}, 'Visit', icon('external')))),
          h('div.box', { style: { marginTop: '1.4em', padding: '1.3em 1.43em' } },
            h('div.row.between', {}, h('span.semi', { style: { fontSize: '1.14em' } }, 'Production'), h('span.muted', {}, 'Build log')),
            h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', marginTop: '1em' } },
              h('div', {}, h('div.muted', {}, 'Address'), h('div.medium', {}, 'shop.example.com'), h('div.muted', {}, 'shop.apps.example.com')),
              h('div', {}, h('div.muted', {}, 'State'), h('div.row', { style: { gap: '0.57em' } }, state('Ready'), h('span.muted', {}, '3 hours ago, took 1m 6s')))),
            h('div.muted', { style: { marginTop: '0.9em' } }, 'Source'),
            h('div.row', { style: { gap: '0.5em' } }, source('main', '4646303'), 'Show delivery dates in the cart')),
          h('div.box.figures', { style: { marginTop: '1.4em' } },
            figure('Requests', '37,181', '', 'Last 24 hours'), figure('Server errors', '0.0', '%', 'Of all requests'), figure('Response time', '210', 'ms', '95% are faster'), figure('Memory', '240', 'MB', 'Now, of 512 MB')),
          h('div.semi', { style: { fontSize: '1.14em', margin: '1.4em 0 0.7em' } }, 'Recent deployments'),
          h('div.box.deploys', {},
            deploy('Let customers pay with gift cards', 'gift-cards', '9157889', '58s', 'Preview', '9 minutes ago'),
            deploy('Show delivery dates in the cart', 'main', '4646303', '1m 6s', 'Production', '3 hours ago', true),
            deploy('Remember the chosen currency', 'main', 'beaad4a', '1m 11s', 'Production', '7 hours ago')))));
  }
  return { svg, icon, swords, mark, state, live, source, pointer, figure, lines, shop, browser, chart, random, TRAFFIC, VISITS, VIEWS, dashboard, reveal };
})();
