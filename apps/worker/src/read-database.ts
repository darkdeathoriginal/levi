// Reads one page of a SQLite table and prints it as JSON. The file comes from an app, so this never runs in the
// worker itself, but in a container without a network that has nothing except the app's folders in /data.
import { type Cell, type DatabaseQuery, type DatabaseView, ROWS_PER_PAGE } from '@levi/core';
import { spawnSync } from 'node:child_process';
import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA = '/data';
const MAX_ENTRIES = 20_000;
const MAX_FILES = 200;
const MAX_COLUMNS = 500;
const MAX_TEXT = 2_000;
/** While a file is read, the app may have to wait before it can write. */
const READ_MS = 4_000;

function isDatabase(file: string): boolean {
  const start = Buffer.alloc(16);
  const handle = openSync(file, 'r');
  try {
    return readSync(handle, start) === 16 && start.toString('latin1') === 'SQLite format 3\0';
  } finally {
    closeSync(handle);
  }
}

function findDatabases(): DatabaseView['files'] {
  const files: DatabaseView['files'] = [];
  const folders = [''];
  let entries = 0;
  for (let folder = folders.shift(); folder !== undefined; folder = folders.shift()) {
    for (const entry of readdirSync(path.join(DATA, folder), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (++entries > MAX_ENTRIES || files.length >= MAX_FILES) return files;
      const name = path.posix.join(folder, entry.name);
      try {
        if (entry.isDirectory()) folders.push(name);
        else if (entry.isFile() && isDatabase(path.join(DATA, name))) files.push({ path: name, bytes: statSync(path.join(DATA, name)).size });
      } catch {
        // The app may delete a file at any time.
      }
    }
  }
  return files;
}

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;
/** Printed piece by piece, so that what is known counts even if the rest takes too long. */
const print = (part: Partial<DatabaseView>) => process.stdout.write(`${JSON.stringify(part)}\n`);

function read(query: DatabaseQuery): void {
  const db = new DatabaseSync(path.join(DATA, query.file!), { readOnly: true });
  // The container has no place for temporary files.
  db.exec('pragma busy_timeout = 2000; pragma temp_store = memory');

  const tables = db
    .prepare(`select name, type from sqlite_schema where type in ('table', 'view') and name not like 'sqlite\\_%' escape '\\' order by type, name collate nocase`)
    .all()
    .map((t) => ({ name: String(t.name), isView: t.type === 'view' }));
  print({ tables });
  const table = query.table ?? tables[0]?.name;
  if (table === undefined) return;
  if (!tables.some((t) => t.name === table)) return void print({ problem: `There is no table "${table}" in this database.` });

  const columns = db
    .prepare('select name, type, pk from pragma_table_xinfo($table) where hidden <> 1')
    .all({ table })
    .slice(0, MAX_COLUMNS)
    .map((c) => ({ name: String(c.name), type: String(c.type), isKey: Number(c.pk) > 0 }));
  print({ table, columns });

  const names = columns.map((c) => quoted(c.name));
  const parameters: Record<string, string> = query.search ? { search: query.search } : {};
  const where = query.search
    ? ` where ${names.map((c) => `(typeof(${c}) <> 'blob' and instr(lower(cast(${c} as text)), lower($search)) > 0)`).join(' or ')}`
    : '';
  const sort = columns.find((c) => c.name === query.sort);
  const order = sort ? ` order by ${quoted(sort.name)} ${query.descending ? 'desc' : 'asc'}` : '';
  const cells = names.map(
    (c, i) => `typeof(${c}) as t${i}, length(${c}) as l${i}, case typeof(${c}) when 'blob' then null when 'text' then substr(${c}, 1, ${MAX_TEXT}) else ${c} end as v${i}`,
  );
  const first = (Math.max(1, Math.trunc(Number(query.page) || 1)) - 1) * ROWS_PER_PAGE;
  const page = db.prepare(`select ${cells.join(', ')} from ${quoted(table)}${where}${order} limit ${ROWS_PER_PAGE} offset ${first}`);
  // SQLite has whole numbers that JavaScript would round.
  page.setReadBigInts(true);
  const rows = page.all(parameters).map((row) =>
    columns.map((_, i): Cell => ({ type: row[`t${i}`] as Cell['type'], text: row[`v${i}`] === null ? '' : String(row[`v${i}`]), length: Number(row[`l${i}`] ?? 0) })),
  );
  print({ rows });
  print({ total: Number(db.prepare(`select count(*) as n from ${quoted(table)}${where}`).get(parameters)!.n) });
}

const query = JSON.parse(process.argv[2]!) as DatabaseQuery;
if (process.argv[3] === 'read') {
  try {
    read(query);
  } catch (error) {
    print({ problem: `SQLite says: ${(error as Error).message}.` });
  }
} else {
  const files = findDatabases();
  const file = query.file ?? files[0]?.path;
  const view: DatabaseView = { files, file };
  if (file !== undefined && !files.some((f) => f.path === file)) {
    view.problem = `There is no database "${file}" any more.`;
  } else if (file !== undefined) {
    // SQLite cannot be interrupted from the same process, only from outside.
    const child = spawnSync(process.execPath, [process.argv[1]!, JSON.stringify({ ...query, file }), 'read'], {
      timeout: READ_MS,
      killSignal: 'SIGKILL',
      maxBuffer: 64 * 1024 * 1024,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    // The last piece may be cut off.
    for (const line of child.stdout.split('\n').slice(0, -1)) Object.assign(view, JSON.parse(line));
    if (child.signal && !view.rows) view.problem = `Reading took longer than ${READ_MS / 1000} seconds. Levi stopped it, so that the app does not have to wait.`;
    else if (child.status && !view.problem) view.problem = 'This database could not be read.';
  }
  process.stdout.write(JSON.stringify(view));
}
