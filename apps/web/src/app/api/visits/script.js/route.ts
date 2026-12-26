import { VISIT_SCRIPT } from '../../../../lib/visit-script.ts';

/** Browsers ask for this at "/_levi/script.js" of an app. */
export const GET = () =>
  new Response(VISIT_SCRIPT, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
