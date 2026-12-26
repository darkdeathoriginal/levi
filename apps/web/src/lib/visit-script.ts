import { VISIT_PATH } from '@levi/core';

/**
 * Runs in the browsers of visitors, as it is written here. It keeps nothing there: no cookies, no storage.
 * One page view is sent when it starts, every 45 seconds while it is visible, and when it is left.
 */
export const VISIT_SCRIPT = `(() => {
  if (window.__levi || navigator.webdriver) return;
  window.__levi = true;
  const request = window.fetch.bind(window);
  let view, seconds, since;
  const spent = () => seconds + (since === undefined ? 0 : (performance.now() - since) / 1000);
  const send = () => {
    const body = JSON.stringify({ ...view, seconds: Math.round(spent()) });
    request('${VISIT_PATH}', { method: 'POST', keepalive: true, credentials: 'omit', body }).catch(() => {});
  };
  const visible = () => document.visibilityState === 'visible';
  const start = (origin) => {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
    view = { id, path: location.pathname, ...origin };
    seconds = 0;
    since = visible() ? performance.now() : undefined;
    send();
  };
  const pause = () => {
    if (since === undefined) return;
    seconds = spent();
    since = undefined;
    send();
  };
  // Apps that change the page without loading a new one.
  const moved = () => {
    if (!view || location.pathname === view.path) return;
    send();
    start();
  };
  for (const name of ['pushState', 'replaceState']) {
    const original = history[name];
    history[name] = function (...args) {
      const result = original.apply(this, args);
      moved();
      return result;
    };
  }
  addEventListener('popstate', moved);
  document.addEventListener('visibilitychange', () => {
    if (!visible()) pause();
    else if (view && since === undefined) {
      since = performance.now();
      send();
    }
  });
  addEventListener('pagehide', pause);
  addEventListener('pageshow', (event) => event.persisted && start());
  setInterval(() => since !== undefined && send(), 45000);
  const begin = () =>
    start({
      referrer: document.referrer.split('/').slice(0, 3).join('/'),
      campaign: new URLSearchParams(location.search).get('utm_source') || undefined,
    });
  if (document.prerendering) document.addEventListener('prerenderingchange', begin, { once: true });
  else begin();
})();
`;
