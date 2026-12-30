/* The film: scenes, one after the other, and how one becomes the next. FILM.seek(t) shows the picture at second t. */
globalThis.FILM = (() => {
  const { h, go, E, lerp, show, slice, reveal, SLANT } = M;
  const [W, H] = [1920, 1080];
  const scenes = [];
  const wipes = { back: 'under', previews: 'wipe', hero: 'wipe', logs: 'wipe', metrics: 'wipe', visitors: 'wipe', server: 'wipe' };
  const WIPE = 0.55;
  const sweep = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
  let blade;
  let edge;

  /** scene({ name, from, to, copies, build(root) }): build returns a function that draws a moment. */
  const scene = (options) => scenes.push(options);
  function mount(stage) {
    // A scene that is cut in two needs two copies of itself, and lies above the one that follows.
    const layer = (s) => (s.copies === 2 ? s.to : s.from);
    const order = [...scenes].sort((a, b) => layer(a) - layer(b));
    for (const s of order) {
      s.roots = Array.from({ length: s.copies ?? 1 }, () => {
        const root = h('div.scene');
        root.style.visibility = 'hidden';
        stage.append(root);
        return root;
      });
      s.draws = s.roots.map((root) => s.build(root));
    }
    blade = h('div.fill.blade');
    edge = h('div.fill.blade');
    stage.append(edge, blade);
  }
  function seek(t) {
    show(edge, false);
    show(blade, false);
    for (const s of scenes) {
      const on = t >= s.from && t < s.to;
      s.roots.forEach((root, i) => {
        const cut = s.copies === 2 && i > 0 && t < T.back.from;
        show(root, on && !cut);
        if (on && !cut) s.draws[i](t);
      });
      if (!on) continue;
      if (s.copies === 2) slice(t, T.back.from, { halves: s.roots, blade, cx: W / 2, cy: H / 2, slip: 26, hold: 0.09, length: 0.5, far: 1700 });
      if (wipes[s.name] === 'wipe') {
        const p = go(t, s.from, WIPE, sweep);
        reveal(s.roots[0], W, H, p, 'left', 20);
        if (p > 0 && p < 1) {
          // The next picture comes in behind a bright edge.
          const lean = H * SLANT;
          const x = lerp(-20, W + lean + 20, p);
          const thick = 16 * Math.sin(Math.PI * p);
          show(edge, true);
          edge.style.clipPath = `polygon(${x}px 0px,${x + thick}px 0px,${x + thick - lean}px ${H}px,${x - lean}px ${H}px)`;
        }
      }
    }
  }
  /** How many pixels the fastest thing moves in a while from t on. A wipe crosses the whole picture, so it counts as fast. */
  function distance(t, length) {
    const wiping = scenes.some((s) => wipes[s.name] === 'wipe' && t + length > s.from && t < s.from + WIPE);
    return Math.max(wiping ? 100 : 0, M.distance(() => seek(t), () => seek(t + length)));
  }
  return { W, H, scene, mount, seek, distance };
})();
