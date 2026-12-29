import { pathInside, UNLOCK_PATH } from '@levi/core';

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

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface Options {
  project: string;
  /** The page someone wanted to see. */
  next: string;
  problem?: string;
  status?: number;
}

/** What visitors of a locked preview see. It needs nothing else from here, because every other address is locked too. */
export function passwordPage({ project, next, problem, status = 401 }: Options): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Password needed</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>This preview needs a password</h1>
<p>Ask the person who sent you the link for it.</p>
<form method="post" action="${UNLOCK_PATH}">
<input type="hidden" name="project" value="${escape(project)}">
<input type="hidden" name="next" value="${escape(pathInside(next))}">
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus${problem ? ' aria-invalid="true" aria-describedby="problem"' : ''}>
${problem ? `<p id="problem" class="problem" role="alert">${escape(problem)}</p>\n` : ''}<button type="submit">Open preview</button>
</form>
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
    },
  });
}
