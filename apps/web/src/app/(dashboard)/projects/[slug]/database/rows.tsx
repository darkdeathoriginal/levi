'use client';

import type { Cell, DatabaseView } from '@levi/core';
import { Maximize2, X } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { fileSize } from '../../../../../lib/format.ts';

function Value({ cell, whole }: { cell: Cell; whole?: boolean }) {
  if (cell.type === 'null') return <span className="text-muted">NULL</span>;
  if (cell.type === 'blob') return <span className="text-muted">Binary data, {fileSize(cell.length)}</span>;
  if (!cell.text) return <span className="text-muted">Empty text</span>;
  if (!whole) return cell.text.slice(0, 200);
  const shown = [...cell.text].length;
  return (
    <>
      {cell.text}
      {cell.type === 'text' && cell.length > shown && (
        <span className="block pt-1 font-sans text-muted">
          The first {shown.toLocaleString('en')} of {cell.length.toLocaleString('en')} characters
        </span>
      )}
    </>
  );
}

interface Props {
  columns: NonNullable<DatabaseView['columns']>;
  headers: ReactNode[];
  sorted: ('ascending' | 'descending' | undefined)[];
  rows: Cell[][];
  empty: string;
}

export function Rows({ columns, headers, sorted, rows, empty }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<Cell[]>();
  return (
    <>
      {/* Wide tables scroll by themselves, also with the keyboard. */}
      <div className="panel overflow-x-auto" tabIndex={0} role="group" aria-label="Rows">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr>
              <th className="w-10 px-2">
                <span className="sr-only">Whole row</span>
              </th>
              {headers.map((header, i) => (
                <th key={i} scope="col" aria-sort={sorted[i]} title={columns[i]!.type || undefined} className="px-3 py-2 font-medium whitespace-nowrap text-muted">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className="border-t border-line hover:bg-hover/50">
                <td className="px-2">
                  <button
                    type="button"
                    className="button-icon size-6"
                    aria-label={`Show row ${i + 1} in full`}
                    title="Show the whole row"
                    onClick={() => {
                      setOpen(row);
                      dialog.current?.showModal();
                    }}
                  >
                    <Maximize2 aria-hidden className="size-3.5" />
                  </button>
                </td>
                {row.map((cell, j) => (
                  <td key={j} className="max-w-72 truncate px-3 py-1.5 font-mono text-[13px]">
                    <Value cell={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="ruled px-4 py-5 text-muted">{empty}</p>}
      </div>
      <dialog
        ref={dialog}
        aria-label="Whole row"
        className="m-auto max-h-[85dvh] w-[min(42rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-line-strong bg-raised p-0 text-ink shadow-lg backdrop:bg-black/50"
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      >
        <div className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">Row</h2>
            <button type="button" className="button-icon" aria-label="Close" onClick={() => dialog.current?.close()}>
              <X aria-hidden className="size-4" />
            </button>
          </div>
          <dl className="grid gap-3">
            {open?.map((cell, i) => (
              <div key={i}>
                <dt className="text-muted">
                  {columns[i]?.name} {columns[i]?.type && <span className="text-xs">{columns[i].type}</span>}
                </dt>
                <dd className="font-mono text-[13px] whitespace-pre-wrap [overflow-wrap:anywhere]">
                  <Value cell={cell} whole />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </dialog>
    </>
  );
}
