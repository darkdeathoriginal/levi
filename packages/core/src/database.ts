import { createHmac } from 'node:crypto';

/** What the dashboard asks the worker for: one page of one table in a SQLite file of an app. */
export interface DatabaseQuery {
  projectId: string;
  file?: string;
  table?: string;
  search?: string;
  sort?: string;
  descending?: boolean;
  /** The first page is 1. */
  page?: number;
}

export interface Cell {
  type: 'null' | 'integer' | 'real' | 'text' | 'blob';
  /** The beginning of a long text. Empty for binary data. */
  text: string;
  /** Characters of a text, or bytes of binary data. */
  length: number;
}

/** Everything after `files` is missing if there is no file, or if it could not be read that far. */
export interface DatabaseView {
  files: { path: string; bytes: number }[];
  file?: string;
  tables?: { name: string; isView: boolean }[];
  table?: string;
  columns?: { name: string; type: string; isKey: boolean }[];
  rows?: Cell[][];
  /** Rows on all pages together. */
  total?: number;
  problem?: string;
}

export const ROWS_PER_PAGE = 50;

/** Proves to the worker that the dashboard is asking. Both know the master key. */
export const databaseToken = (masterKey: Buffer) => createHmac('sha256', masterKey).update('database viewer').digest('hex');
