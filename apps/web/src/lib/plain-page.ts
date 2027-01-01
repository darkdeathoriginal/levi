const STYLE = `
:root { color-scheme: light dark; --page: light-dark(#fafafa, #000); --ink: light-dark(#171717, #ededed); --on-ink: light-dark(#fff, #0a0a0a);
  --muted: light-dark(#5f5f5f, #a0a0a0); --line: light-dark(#8a8a8a, #707070); --focus: light-dark(#0060c7, #5cabff); --bad: light-dark(#c2222b, #ff7078); }
body { margin: 0; min-height: 100dvh; display: grid; place-items: center; background: var(--page); color: var(--ink); font: 14px/1.5 system-ui, sans-serif; }
main { box-sizing: border-box; width: min(100%, 340px); padding: 24px; }
h1 { margin: 0; font-size: 20px; line-height: 1.3; letter-spacing: -0.02em; }
p { margin: 6px 0 0; color: var(--muted); }
.problem { color: var(--bad); }
form { display: grid; margin-top: 20px; }
label { font-weight: 500; }
input, button { box-sizing: border-box; height: 40px; border-radius: 6px; font: inherit; font-size: 16px; }
input { margin-top: 4px; padding: 0 12px; border: 1px solid var(--line); background: transparent; color: inherit; }
button { margin-top: 12px; border: 0; background: var(--ink); color: var(--on-ink); font-weight: 500; cursor: pointer; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }`;

interface Options {
  title: string;
  /** Finished HTML: whatever comes from elsewhere has to be escaped already. */
  body: string;
  status: number;
  headers?: Record<string, string>;
}

/** A page that needs nothing else from here. At the address of an app, only the page itself would arrive. */
export function plainPage({ title, body, status, headers = {} }: Options): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      ...headers,
    },
  });
}
