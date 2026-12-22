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

const server = http.createServer((request, response) => {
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
