// Writes the files in /data to the output as a tar archive. Runs in a container, as the user of the app.
// A database that is in use cannot simply be copied, so SQLite itself makes the copy.
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readdirSync, readSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA = '/data';
const WORK = '/tmp/levi';
const COPIES = `${WORK}/copies`;

function isDatabase(file) {
  const start = Buffer.alloc(16);
  const handle = openSync(file, 'r');
  try {
    return readSync(handle, start) === 16 && start.toString('latin1') === 'SQLite format 3\0';
  } finally {
    closeSync(handle);
  }
}

const plain = [];
const databases = [];
function walk(folder) {
  const entries = readdirSync(path.join(DATA, folder), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const entry of entries) {
    const name = `${folder}/${entry.name}`;
    if (entry.isFile() && isDatabase(path.join(DATA, name))) databases.push(name);
    else plain.push(name);
    if (entry.isDirectory()) walk(name);
  }
}
walk('.');

const time = (file) => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
mkdirSync(COPIES, { recursive: true });
for (const name of databases) {
  const source = path.join(DATA, name);
  const copy = path.join(COPIES, name);
  mkdirSync(path.dirname(copy), { recursive: true });
  const changed = Math.max(time(source), time(`${source}-wal`)) / 1000;
  const from = new DatabaseSync(source, { readOnly: true });
  from.exec('pragma busy_timeout = 30000');
  const { journal_mode: mode } = from.prepare('pragma journal_mode').get();
  from.exec(`vacuum into '${copy.replaceAll("'", "''")}'`);
  from.close();
  if (mode === 'wal') {
    const to = new DatabaseSync(copy);
    to.exec('pragma journal_mode = wal');
    to.close();
  }
  // The time of the original, so that the archive only changes when the data does.
  utimesSync(copy, changed, changed);
}

// Their contents are in the copy already.
const helpers = new Set(databases.flatMap((name) => ['-wal', '-shm', '-journal'].map((end) => name + end)));
const list = (file, names) => (writeFileSync(file, names.map((n) => `${n}\0`).join('')), file);
const tar = spawn(
  'tar',
  [
    ...['--create', '--no-recursion', '--null', '--ignore-failed-read', '--warning=no-file-changed'],
    ...['-C', DATA, '-T', list(`${WORK}/plain`, plain.filter((name) => !helpers.has(name)))],
    ...['-C', COPIES, '-T', list(`${WORK}/databases`, databases)],
  ],
  { stdio: ['ignore', 'inherit', 'inherit'] },
);
// 1: a file changed while it was read. Apps that write a file in place can cause that.
tar.on('close', (code) => process.exit(code === 1 ? 0 : (code ?? 1)));
