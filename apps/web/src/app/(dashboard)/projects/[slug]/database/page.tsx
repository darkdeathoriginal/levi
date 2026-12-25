import { type DatabaseQuery, type DatabaseView, ROWS_PER_PAGE } from '@levi/core';
import { ArrowDown, ArrowUp } from 'lucide-react';
import Form from 'next/form';
import Link from 'next/link';
import { PageHeader } from '../../../../../components/page-header.tsx';
import { fileSize } from '../../../../../lib/format.ts';
import { loadProject } from '../../../../../lib/load.ts';
import { server } from '../../../../../lib/server.ts';
import { FileSelect } from './file-select.tsx';
import { Rows } from './rows.tsx';

interface Search {
  file?: string;
  table?: string;
  search?: string;
  sort?: string;
  order?: string;
  page?: string;
}
interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<keyof Search, string | string[] | undefined>>;
}

const count = (n: number, one: string) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`;

export default async function DatabasePage({ params, searchParams }: Props) {
  const project = await loadProject((await params).slug);
  const asked: Search = Object.fromEntries(Object.entries(await searchParams).filter(([, value]) => typeof value === 'string' && value));
  const page = /^[1-9]\d{0,8}$/.test(asked.page ?? '') ? Number(asked.page) : 1;
  const descending = asked.order === 'desc';
  const settings = (
    <Link href={`/projects/${project.slug}/settings`} className="link">
      settings
    </Link>
  );

  let view: DatabaseView | undefined;
  if (project.storage.length) {
    const { file, table, search, sort } = asked;
    const query: DatabaseQuery = { projectId: project.id, file, table, search, sort, descending, page };
    view = await server()
      .readDatabase(query)
      .catch((error: unknown) => {
        console.error('Reading a database failed:', error);
        return undefined;
      });
  }

  const { file, table, tables = [], columns = [], rows, total, problem } = view ?? {};
  /** The address of this page with some things changed. A change of what is shown starts at the first page again. */
  const link = (change: Search) => {
    const next = { file, table, search: asked.search, sort: asked.sort, order: asked.order, ...change };
    return `/projects/${project.slug}/database?${new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => !!e[1]))}`;
  };
  const first = (page - 1) * ROWS_PER_PAGE;
  const hasNext = rows !== undefined && (total === undefined ? rows.length === ROWS_PER_PAGE : first + rows.length < total);

  return (
    <>
      <PageHeader title="Database" note="The SQLite data of the live version. You can look at it here, but not change it." />
      {!project.storage.length ? (
        <p className="panel p-5 text-muted">
          This project keeps no files, so there is no database to show. If your app uses SQLite, name the folder of its database under “Lasting folders” in the {settings}.
        </p>
      ) : !view ? (
        <p role="alert" className="panel p-5 text-bad">
          The database cannot be read right now. Your app is not affected. Try again in a moment.
        </p>
      ) : !view.files.length ? (
        <p className="panel p-5 text-muted">
          There is no SQLite database in <span className="font-mono text-ink">{project.storage.join(', ')}</span> yet. If your app has one somewhere else, name its folder under “Lasting folders” in the {settings}.
        </p>
      ) : (
        <div className="grid gap-4">
          <FileSelect value={file ?? ''} files={view.files.map((f) => ({ path: f.path, name: `${f.path} (${fileSize(f.bytes)})` }))} />
          {tables.length > 0 && (
            <nav aria-label="Tables" className="flex max-h-40 flex-wrap gap-1 overflow-y-auto">
              {tables.map((t) => (
                <Link
                  key={t.name}
                  href={link({ table: t.name, search: undefined, sort: undefined, order: undefined })}
                  prefetch={false}
                  aria-current={t.name === table ? 'page' : undefined}
                  className="rounded-md border border-transparent px-2.5 py-1 hover:border-line aria-[current]:border-line aria-[current]:bg-panel aria-[current]:font-medium"
                >
                  {t.name}
                  {t.isView && <span className="text-muted"> (view)</span>}
                </Link>
              ))}
            </nav>
          )}
          {table && (
            <Form action={`/projects/${project.slug}/database`} className="flex flex-wrap gap-2">
              <input type="hidden" name="file" value={file} />
              <input type="hidden" name="table" value={table} />
              {asked.sort && <input type="hidden" name="sort" value={asked.sort} />}
              {descending && <input type="hidden" name="order" value="desc" />}
              <input key={asked.search} className="input w-64" type="search" name="search" defaultValue={asked.search} placeholder="Search every column" aria-label={`Search in ${table}`} />
              <button className="button">Search</button>
              {asked.search && (
                <Link href={link({ search: undefined })} prefetch={false} className="button border-transparent bg-transparent text-muted">
                  Clear
                </Link>
              )}
            </Form>
          )}
          {problem && (
            <p role="alert" className="panel p-5 text-bad">
              {problem}
            </p>
          )}
          {!problem && !tables.length && <p className="panel p-5 text-muted">This database has no tables yet.</p>}
          {rows && (
            <section aria-label={table} className="grid gap-3">
              <Rows
                columns={columns}
                rows={rows}
                empty={asked.search ? `Nothing in ${table} contains “${asked.search}”.` : first ? 'There are no rows on this page.' : 'This table is empty.'}
                headers={columns.map(({ name, isKey }) => {
                  const sorted = asked.sort === name;
                  const Arrow = descending ? ArrowDown : ArrowUp;
                  return (
                    <Link key={name} href={link({ sort: name, order: sorted && !descending ? 'desc' : undefined })} prefetch={false} className="inline-flex items-center gap-1 hover:text-ink">
                      <span>
                        {name}
                        {isKey && <span className="font-normal"> (key)</span>}
                      </span>
                      {sorted && <Arrow aria-hidden className="size-3.5" />}
                    </Link>
                  );
                })}
                sorted={columns.map(({ name }) => (asked.sort !== name ? undefined : descending ? 'descending' : 'ascending'))}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-muted">
                  {rows.length > 0 && `${(first + 1).toLocaleString('en')} to ${(first + rows.length).toLocaleString('en')}${total === undefined ? '' : ` of ${count(total, 'row')}`}`}
                </p>
                {(page > 1 || hasNext) && (
                  <nav aria-label="Pages" className="flex gap-2">
                    {page > 1 && (
                      <Link href={link({ page: page > 2 ? String(page - 1) : undefined })} prefetch={false} className="button">
                        Previous
                      </Link>
                    )}
                    {hasNext && (
                      <Link href={link({ page: String(page + 1) })} prefetch={false} className="button">
                        Next
                      </Link>
                    )}
                  </nav>
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
