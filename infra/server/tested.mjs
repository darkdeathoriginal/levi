// Asks GitHub whether a version of Levi passed its tests, and waits while they run. Runs in a container, because a server
// needs no Node of its own. Ends with 0 if update.sh may go on.
import { setTimeout as sleep } from 'node:timers/promises';

const [api, repository, commit, pollSeconds] = process.argv.slice(2);
const WAIT_MS = 5 * 60_000;
const url = `${api}/repos/${repository}/actions/workflows/test.yml/runs?head_sha=${commit}&event=push&per_page=1`;

function end(code, message) {
  console.log(message);
  process.exit(code);
}

/** The newest run of the tests, or undefined if there is none. */
async function look() {
  const response = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'levi' },
    signal: AbortSignal.timeout(15_000),
  });
  // A repository that is private or has no such tests.
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`GitHub answers with status ${response.status}`);
  return (await response.json()).workflow_runs[0];
}

const deadline = Date.now() + WAIT_MS;
let missing = 0;
let failed = 0;
let isWaiting = false;
while (true) {
  try {
    const run = await look();
    failed = 0;
    if (run?.status === 'completed') {
      if (run.conclusion === 'success') end(0, 'It passed its tests');
      end(1, `Its tests did not pass (${run.conclusion}): ${run.html_url}`);
    }
    if (Date.now() > deadline) end(1, `Its tests are still not finished: ${run?.html_url ?? url}`);
    // Right after a push, it takes GitHub a moment to start them.
    if (!run && ++missing === 2) end(0, 'GitHub shows no tests for it, so nobody knows whether it works. Going on');
    if (run && !isWaiting) console.log('Its tests are still running. Waiting for them');
    isWaiting = Boolean(run);
  } catch (error) {
    if (++failed === 3) end(1, `GitHub did not say whether it passed its tests: ${error.message}`);
  }
  await sleep(Number(pollSeconds) * 1_000);
}
