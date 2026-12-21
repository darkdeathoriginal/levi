import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { loadProject } from '../../../../lib/load.ts';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).slug };
}

export default async function ProjectLayout({ params, children }: Props & { children: ReactNode }) {
  // Answers "not found" before any part of the page is sent.
  await loadProject((await params).slug);
  return children;
}
