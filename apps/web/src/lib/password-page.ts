import { pathInside, UNLOCK_PATH } from '@levi/core';
import { plainPage } from './plain-page.ts';

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface Options {
  project: string;
  /** The page someone wanted to see. */
  next: string;
  problem?: string;
  status?: number;
}

/** What visitors of a locked preview see. Every other address is locked too. */
export function passwordPage({ project, next, problem, status = 401 }: Options): Response {
  const body = `<h1>This preview needs a password</h1>
<p>Ask the person who sent you the link for it.</p>
<form method="post" action="${UNLOCK_PATH}">
<input type="hidden" name="project" value="${escape(project)}">
<input type="hidden" name="next" value="${escape(pathInside(next))}">
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus${problem ? ' aria-invalid="true" aria-describedby="problem"' : ''}>
${problem ? `<p id="problem" class="problem" role="alert">${escape(problem)}</p>\n` : ''}<button type="submit">Open preview</button>
</form>`;
  return plainPage({ title: 'Password needed', body, status });
}
