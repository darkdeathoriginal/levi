import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer } from 'ws';

const read = (name) => readFileSync(`dist/${name}.txt`, 'utf8');
if (process.env.CRASH) {
  console.error('fixture: crashing on purpose');
  process.exit(9);
}

// A database that stays open, and a list that shows whether two versions ever used the folder at once.
mkdirSync('data', { recursive: true });
const note = (event) => appendFileSync('data/events.txt', `${event}\n`);
note('start');
const db = new DatabaseSync('data/visits.db');
db.exec('pragma journal_mode = wal; create table if not exists visits (at text)');
process.on('SIGTERM', () => {
  note('stop');
  process.exit();
});

// "/job?status=500&ms=2000" answers with that status after that time. "/jobs" shows how these requests looked.
const jobs = [];
const server = http.createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://localhost');
  if (pathname === '/job') {
    jobs.push({ url: request.url, method: request.method, headers: request.headers });
    if (searchParams.has('break')) return request.socket.destroy();
    response.statusCode = Number(searchParams.get('status') ?? 200);
    response.setHeader('location', '/');
    return setTimeout(() => response.end('done'), Number(searchParams.get('ms') ?? 0));
  }
  // Gives back what was sent, to see that it arrived.
  if (pathname === '/echo') return request.pipe(response);
  if (pathname === '/jobs') return response.end(JSON.stringify(jobs));
  if (request.url === '/visit') db.exec("insert into visits values ('now')");
  response.setHeader('content-type', 'application/json');
  response.end(
    JSON.stringify({
      label: read('label'),
      prepared: read('prepared'),
      mode: process.env.MODE,
      greeting: process.env.GREETING,
      // Process 1 passes on the signal to stop, but only to its own child.
      getsSignals: process.ppid === 1,
      version: process.env.VERSION,
      visits: db.prepare('select count(*) as n from visits').get().n,
      events: readFileSync('data/events.txt', 'utf8').trim().split('\n'),
    }),
  );
});
new WebSocketServer({ server }).on('connection', (socket) => socket.send('hello over a socket'));
setTimeout(() => server.listen(process.env.PORT), Number(process.env.START_MS ?? 0));
