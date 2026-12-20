import { findDeployment, findProject } from '@levi/db';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { server } from './server.ts';
import { requireUser } from './session.ts';

export const loadProject = cache(async (slug: string) => {
  await requireUser();
  return (await findProject(server().db, slug)) ?? notFound();
});

export const loadDeployment = cache(async (slug: string, id: string) => {
  const project = await loadProject(slug);
  const deployment = await findDeployment(server().db, id);
  return deployment?.projectId === project.id ? { project, deployment } : notFound();
});
