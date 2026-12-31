// The parts of GitHub that Levi uses, for the tests: app creation, the API, webhooks and cloning.
// It is strict where a mistake would matter: tokens are checked for signature, lifetime and scope.
import { spawn } from 'node:child_process';
import { createHmac, createPublicKey, createVerify, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';

const PORT = 4010;
const INSTALLATION = 77;

const state = {
  manifest: null,
  app: null,
  codes: new Set(),
  tokens: new Map(),
  repos: [],
  pulls: [],
  comments: [],
  deployments: [],
  deliveries: [],
  nextId: 1000,
};
const id = () => state.nextId++;

class Reply extends Error {
  constructor(status, body) {
    super(String(status));
    this.status = status;
    this.body = body;
  }
}
const fail = (status, message) => {
  throw new Reply(status, { message });
};

function requireApp(request) {
  const [head, body, signature] = (request.headers.authorization ?? '').replace('Bearer ', '').split('.');
  if (!state.app || !signature) fail(401, 'A JSON web token could not be decoded');
  const valid = createVerify('RSA-SHA256').update(`${head}.${body}`).verify(createPublicKey(state.app.pem), signature, 'base64url');
  const claims = JSON.parse(Buffer.from(body, 'base64url'));
  const now = Date.now() / 1000;
  if (!valid || claims.iss !== String(state.app.id)) fail(401, 'Bad credentials');
  if (claims.exp < now || claims.exp - claims.iat > 600) fail(401, "'Expiration time' claim ('exp') is too far in the future");
}

function requireToken(request, needs) {
  const token = state.tokens.get((request.headers.authorization ?? '').replace('Bearer ', ''));
  if (!token) fail(401, 'Bad credentials');
  if (token.permissions && needs && token.permissions[needs[0]] !== needs[1]) fail(403, 'Resource not accessible by integration');
  return token;
}

const repoOf = (owner, name) =>
  state.repos.find((r) => r.full_name.toLowerCase() === `${owner}/${name}`.toLowerCase() && r.installed) ?? fail(404, 'Not Found');
const publicRepo = ({ id, full_name, private: isPrivate, default_branch, pushed_at = null }) => ({
  id,
  full_name,
  private: isPrivate,
  default_branch,
  pushed_at,
  html_url: `http://fake-github:${PORT}/${full_name}`,
});

function git(args) {
  return new Promise((resolve) => {
    const child = spawn('git', args);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', (code) => resolve(code === 0 ? out.trim() : undefined));
  });
}

async function api(request, method, path, query, body) {
  let m;
  if (method === 'POST' && (m = /^\/app-manifests\/([^/]+)\/conversions$/.exec(path))) {
    if (!state.codes.delete(m[1])) fail(404, 'Not Found');
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    state.app = {
      id: id(),
      slug: 'levi-test',
      client_id: 'Iv1.test',
      client_secret: 'client-secret',
      pem: privateKey,
      webhook_secret: randomBytes(16).toString('hex'),
    };
    return [201, state.app];
  }
  if (path === '/app/installations') {
    requireApp(request);
    return [200, [{ id: INSTALLATION, suspended_at: null }]];
  }
  if (method === 'POST' && path === `/app/installations/${INSTALLATION}/access_tokens`) {
    requireApp(request);
    const token = `ghs_${randomBytes(18).toString('hex')}`;
    state.tokens.set(token, { permissions: body?.permissions, repositories: body?.repository_ids });
    return [201, { token, expires_at: new Date(Date.now() + 3_600_000).toISOString() }];
  }
  if (path === '/app/hook/deliveries') {
    requireApp(request);
    return [200, state.deliveries.toReversed().map(({ payload, ...d }) => d).slice(0, Number(query.get('per_page') ?? 30))];
  }
  if ((m = /^\/app\/hook\/deliveries\/(\d+)$/.exec(path))) {
    requireApp(request);
    const d = state.deliveries.find((x) => x.id === Number(m[1])) ?? fail(404, 'Not Found');
    return [200, { ...d, payload: undefined, request: { headers: {}, payload: d.payload } }];
  }
  if (path === '/installation/repositories') {
    requireToken(request);
    const installed = state.repos.filter((r) => r.installed).map(publicRepo);
    const size = Math.min(Number(query.get('per_page') ?? 30), 100);
    const start = (Number(query.get('page') ?? 1) - 1) * size;
    return [200, { total_count: installed.length, repositories: installed.slice(start, start + size) }];
  }

  m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(path) ?? fail(404, 'Not Found');
  const repo = repoOf(m[1], m[2]);
  const rest = m[3] ?? '';
  if (rest === '/installation') {
    requireApp(request);
    return [200, { id: INSTALLATION, suspended_at: null }];
  }
  if (rest === '') {
    requireToken(request);
    return [200, publicRepo(repo)];
  }
  if ((m = /^\/branches\/(.+)$/.exec(rest))) {
    requireToken(request, ['contents', 'read']);
    const found = await git(['-C', `/repos/${repo.full_name}.git`, 'log', '-1', '--format=%H%n%B', `refs/heads/${decodeURIComponent(m[1])}`, '--']);
    if (!found) fail(404, 'Branch not found');
    const [sha, ...message] = found.split('\n');
    return [200, { commit: { sha, commit: { message: message.join('\n') } } }];
  }
  if ((m = /^\/pulls\/(\d+)$/.exec(rest))) {
    requireToken(request, ['pull_requests', 'write']);
    return [200, state.pulls.find((p) => p.repo === repo.id && p.number === Number(m[1])) ?? fail(404, 'Not Found')];
  }
  if (rest === '/deployments' && method === 'POST') {
    requireToken(request, ['deployments', 'write']);
    if (body.auto_merge !== false || !Array.isArray(body.required_contexts)) fail(409, 'Conflict');
    const deployment = { id: id(), ...body, statuses: [] };
    state.deployments.push(deployment);
    return [201, deployment];
  }
  if ((m = /^\/deployments\/(\d+)\/statuses$/.exec(rest))) {
    requireToken(request, ['deployments', 'write']);
    const deployment = state.deployments.find((d) => d.id === Number(m[1])) ?? fail(404, 'Not Found');
    if (!['error', 'failure', 'inactive', 'in_progress', 'queued', 'pending', 'success'].includes(body.state)) fail(422, 'Validation Failed');
    deployment.statuses.push(body);
    return [201, { id: id() }];
  }
  if ((m = /^\/issues\/(\d+)\/comments$/.exec(rest))) {
    requireToken(request, ['pull_requests', 'write']);
    if (method === 'GET') return [200, state.comments.filter((c) => c.issue === Number(m[1]))];
    const comment = { id: id(), issue: Number(m[1]), body: body.body, edits: 0, performed_via_github_app: { id: state.app.id } };
    state.comments.push(comment);
    return [201, comment];
  }
  if ((m = /^\/issues\/comments\/(\d+)$/.exec(rest)) && method === 'PATCH') {
    requireToken(request, ['pull_requests', 'write']);
    const comment = state.comments.find((c) => c.id === Number(m[1])) ?? fail(404, 'Not Found');
    comment.body = body.body;
    comment.edits++;
    return [200, comment];
  }
  return fail(404, 'Not Found');
}

/** What a test does from outside. */
async function control(path, body) {
  if (path === '/_test/state') {
    return { ...state, codes: undefined, tokens: [...state.tokens.values()], app: state.app && { id: state.app.id, secret: state.app.webhook_secret } };
  }
  if (path === '/_test/repo') {
    const known = state.repos.find((r) => r.full_name === body.full_name);
    if (known) Object.assign(known, body);
    else state.repos.push({ id: id(), installed: true, ...body });
    return {};
  }
  if (path === '/_test/pull') {
    const repo = state.repos.find((r) => r.full_name === body.repo);
    const pull = { ...body, repo: repo.id, user: { login: 'someone' }, base: { repo: { id: repo.id } } };
    pull.head = { ...body.head, repo: { id: body.fork ? 999_999 : repo.id } };
    state.pulls = [...state.pulls.filter((p) => p.number !== body.number), pull];
    return {};
  }
  if (path === '/_test/comment') {
    state.comments.push({ id: id(), edits: 0, performed_via_github_app: null, ...body });
    return {};
  }
  if (path === '/_test/event') {
    const repo = state.repos.find((r) => r.full_name === body.repo);
    const payload = { ...body.payload, ...(repo ? { repository: publicRepo(repo) } : {}) };
    const delivery = { id: id(), guid: body.guid ?? randomUUID(), event: body.event, delivered_at: new Date().toISOString(), status_code: 0, payload };
    if (!body.hidden) state.deliveries.push(delivery);
    if (!body.send) return { guid: delivery.guid };
    const text = JSON.stringify(payload);
    const response = await fetch('http://web:3000/api/github/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GitHub-Delivery': delivery.guid,
        'X-GitHub-Event': body.event,
        'X-Hub-Signature-256': `sha256=${createHmac('sha256', body.secret ?? state.app.webhook_secret).update(text).digest('hex')}`,
      },
      body: text,
    });
    return { guid: delivery.guid, status: response.status };
  }
  return fail(404, 'Unknown');
}

/** Cloning. A private repository needs a token for exactly this repository that may read its contents. */
function serveGit(request, response, url, repo, body) {
  if (repo.private) {
    const [user, token] = Buffer.from((request.headers.authorization ?? '').replace('Basic ', ''), 'base64').toString().split(':');
    const grant = user === 'x-access-token' ? state.tokens.get(token) : undefined;
    if (grant?.permissions?.contents !== 'read' || !grant.repositories?.includes(repo.id)) {
      response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="GitHub"' }).end();
      return;
    }
  }
  const child = spawn('git', ['http-backend'], {
    env: {
      PATH: process.env.PATH,
      GIT_PROJECT_ROOT: '/repos',
      GIT_HTTP_EXPORT_ALL: '1',
      REQUEST_METHOD: request.method,
      PATH_INFO: url.pathname.replace(/^\/([^/]+\/[^/]+?)(?:\.git)?\//, '/$1.git/'),
      QUERY_STRING: url.search.slice(1),
      CONTENT_TYPE: request.headers['content-type'] ?? '',
      HTTP_CONTENT_ENCODING: request.headers['content-encoding'] ?? '',
      GIT_PROTOCOL: request.headers['git-protocol'] ?? '',
    },
  });
  const out = [];
  child.stdout.on('data', (d) => out.push(d));
  child.on('close', () => {
    const all = Buffer.concat(out);
    const split = all.indexOf('\r\n\r\n');
    const headers = Object.fromEntries(all.subarray(0, split).toString().split('\r\n').map((l) => l.split(/:\s*/, 2)));
    const status = Number.parseInt(headers.Status ?? '200', 10);
    delete headers.Status;
    response.writeHead(status, headers).end(all.subarray(split + 4));
  });
  child.stdin.end(body);
}

http
  .createServer(async (request, response) => {
    const url = new URL(request.url, `http://fake-github:${PORT}`);
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const json = (status, body) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    try {
      const gitPath = /^\/([^/]+\/[^/]+?)(?:\.git)?\/(?:info\/refs|git-upload-pack)$/.exec(url.pathname);
      if (gitPath) {
        const repo = state.repos.find((r) => r.full_name === gitPath[1]);
        if (!repo) response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="GitHub"' }).end();
        else serveGit(request, response, url, repo, raw);
      } else if (url.pathname === '/settings/apps/new' && request.method === 'POST') {
        state.manifest = JSON.parse(new URLSearchParams(raw.toString()).get('manifest'));
        const code = randomBytes(10).toString('hex');
        state.codes.add(code);
        const back = new URL(state.manifest.redirect_url);
        back.searchParams.set('code', code);
        back.searchParams.set('state', url.searchParams.get('state'));
        response.writeHead(302, { Location: back.href }).end();
      } else if (url.pathname.startsWith('/_test/')) {
        json(200, await control(url.pathname, raw.length ? JSON.parse(raw) : undefined));
      } else if (url.pathname.startsWith('/api/')) {
        const [status, body] = await api(request, request.method, url.pathname.slice(4), url.searchParams, raw.length ? JSON.parse(raw) : undefined);
        json(status, body);
      } else {
        json(404, { message: 'Not Found' });
      }
    } catch (error) {
      if (error instanceof Reply) json(error.status, error.body);
      else {
        console.error(error);
        json(500, { message: String(error) });
      }
    }
  })
  .listen(PORT, () => console.log('ready'));
