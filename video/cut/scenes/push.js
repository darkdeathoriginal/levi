/* 8 to 16 s. One idea: you push, and it is live. The cursor opens into the build, and the build into the shop. */
(() => {
  const { go, spring, kick, lerp, E, h, set, place, show, words, mixColor, mixRect } = M;
  const { state, source, lines, shop, browser } = UI;

  // The text starts here, and the block cursor after "$ ".
  const TYPE = { x: 560, y: 456, size: 120, letter: 72 };
  FILM.CURSOR = { x: TYPE.x + 2 * TYPE.letter, y: TYPE.y + 14, w: 66, h: 136 };
  /** Where the panel is, and how it floats. The next scene goes on from here. */
  FILM.PANEL = { x: 790, y: 150, w: 990, h: 780, r: 16 };
  FILM.float = (t) => ({ ry: -2.2 * Math.sin((t - 9) * 0.55), rx: 1.1 * Math.sin((t - 9) * 0.8) });

  /** The page of one deployment: its state, and the build log. steps: [second, line, kind]. */
  globalThis.buildPanel = ({ title, branch, commit, error }) => {
    const status = state('Queued');
    const clock = h('div.muted.num.small', { style: { textAlign: 'right' } });
    const bar = h('div', { style: { height: '3px', background: 'var(--wait)', transformOrigin: '0 0' } });
    const alarm = error && h('div', { style: { overflow: 'hidden' } }, h('div', { style: { padding: '0.9em 1.3em', borderBottom: '1.5px solid var(--line)' } }, h('div.medium', { style: { color: 'var(--bad)' } }, error[0]), h('div.muted', {}, error[1])));
    const log = h('div.log', { style: { padding: '1em 1.4em', fontSize: '0.9em', lineHeight: '1.6' } });
    const element = h('div.fill.ui', { style: { background: 'var(--panel)', fontSize: '28px' } },
      h('div.row.between', { style: { padding: '1.15em 1.3em', height: '5.4em' } },
        h('div', {}, h('div.semi', { style: { fontSize: '1.15em', letterSpacing: '-0.02em' } }, title), source(branch, commit)),
        h('div', { style: { minWidth: '6em', textAlign: 'right' } }, status, clock)),
      h('div', { style: { height: '3px', background: 'var(--line)' } }, bar), alarm, log);
    let rows;
    element.draw = (t, { steps, now, seconds, progress, failed = 0 }) => {
      rows ??= steps.map(([, line, kind]) => {
        const row = h('div', { style: { color: kind === 'bad' ? 'var(--bad)' : kind === 'good' ? 'var(--good)' : kind === 'run' ? '#fff' : 'var(--muted)' } }, line);
        log.append(row);
        return row;
      });
      status.to(now, t);
      clock.textContent = seconds < 0 ? '\u00a0' : lines(seconds);
      bar.style.background = now === 'Ready' ? 'var(--good)' : failed ? 'var(--bad)' : 'var(--wait)';
      set(bar, { sx: Math.max(0.0001, progress) });
      steps.forEach(([at], i) => {
        const p = go(t, at, 0.3);
        set(rows[i], { x: (1 - p) * -14, o: p });
      });
      if (alarm) alarm.style.height = `${(failed * alarm.firstChild.offsetHeight).toFixed(2)}px`;
    };
    return element;
  };

  const S = T.push;
  const STEPS = [
    [9.85, 'Fetching https://github.com/you/shop (4646303)'],
    [10.05, 'Commit 4646303: Show delivery dates in the cart'],
    [10.25, 'Detected next with pnpm, Node 22'],
    [10.5, '$ pnpm install --frozen-lockfile', 'run'],
    [10.95, 'Done in 4.1s'],
    [11.25, '$ pnpm run build', 'run'],
    [11.75, '\u2713 Compiled successfully in 18.4s'],
    [12.0, '\u2713 Generating static pages (24/24)'],
    [12.25, 'Packing the image'],
    [12.5, 'Starting the app', 'run'],
    [13.25, 'Ready at shop-k3f9a2b7.apps.example.com'],
    [13.5, 'Live at shop.example.com', 'good'],
  ];

  FILM.scene({
    name: 'push',
    from: S.from,
    to: T.fail.from,
    build(root) {
      root.style.perspective = '2200px';
      root.style.setProperty('--glow', '66% 50%');
      const prompt = h('div.abs.mono', { style: { fontSize: `${TYPE.size}px`, lineHeight: '160px', whiteSpace: 'pre', transformOrigin: '0 0' } });
      const dollar = h('span', { style: { color: 'var(--muted)' } }, '$ ');
      const letters = [...'git push'].map((l) => h('span', { style: { color: '#fff' } }, l));
      prompt.append(dollar, ...letters);
      const first = words('Levi does', 'big', { left: '140px', top: '432px' });
      const second = words('the rest.', 'big', { left: '140px', top: '554px' });
      const done = words("It's live.", 'big', { left: '140px', top: '484px', fontSize: '132px' });
      const cursor = h('div.panel.lift');
      const content = buildPanel({ title: 'Show delivery dates in the cart', branch: 'main', commit: '4646303' });
      cursor.append(content);
      const site = shop();
      const page = browser('shop.example.com', site, { badge: true });
      root.append(prompt, first, second, done, cursor, page);

      return (t) => {
        // Typing
        const typed = S.type.filter((at) => t >= at).length;
        letters.forEach((l, i) => show(l, i < typed));
        const up = go(t, S.enter + 0.05, 0.7, E.io);
        set(prompt, { x: lerp(TYPE.x, 140, up), y: lerp(TYPE.y, 336, up), s: lerp(1, 0.42, up), o: go(t, S.from, 0.2) * (1 - go(t, S.live - 0.5, 0.25, E.sine)) });

        // The cursor becomes the panel.
        const at = { ...FILM.CURSOR, x: TYPE.x + (2 + typed) * TYPE.letter + 4, r: 4 };
        const push = kick(t, S.enter, 16);
        const open = go(t, S.enter + 0.08, 0.72, E.io);
        const rect = mixRect({ ...at, h: at.h * (1 - 0.18 * push), y: at.y + at.h * 0.09 * push }, FILM.PANEL, open);
        const float = FILM.float(t);
        const settle = 1 - spring(t, S.enter + 0.45, 1, 0.8);
        const pose = open > 0 ? { ry: (float.ry - 16 * settle) * open, rx: float.rx * open } : {};
        place(cursor, rect, pose);
        cursor.style.background = mixColor('#ffffff', '#0a0a0a', go(t, S.enter + 0.2, 0.4, E.sine));
        cursor.style.borderColor = `rgb(42 42 42 / ${open})`;
        content.style.width = `${FILM.PANEL.w - 3}px`;
        set(content, { o: go(t, S.enter + 0.55, 0.35, E.sine) });

        const seconds = t < S.building ? -1 : lerp(0, 66, go(t, S.building, S.ready - S.building, E.line));
        content.draw(t, {
          steps: STEPS,
          now: t < S.building ? 'Queued' : t < S.starting ? 'Building' : t < S.ready ? 'Starting' : 'Ready',
          seconds,
          progress: go(t, S.building, S.ready - S.building, E.sine),
        });

        first.move(t, S.line, S.live - 0.5);
        second.move(t, S.line + 0.12, S.live - 0.45);
        done.move(t, S.live + 0.05);

        // The shop is uncovered where its log was.
        const seen = go(t, S.live - 0.05, 0.6, E.io);
        show(page, seen > 0);
        place(page, FILM.PANEL, { ...float, s: 1 + 0.02 * Math.sin(Math.PI * seen) });
        M.reveal(page, FILM.PANEL.w, FILM.PANEL.h, seen, 'left', 60);
        show(cursor, seen < 1);
        set(page.chip, { s: spring(t, S.live + 0.45, 2.2, 0.55) });
        set(site.note, { s: spring(t, S.live + 0.6, 2, 0.6) });
        site.note.style.transformOrigin = '0 50%';
      };
    },
  });
})();
