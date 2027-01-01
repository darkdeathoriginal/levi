'use server';

import { githubRepo, InputError, PAUSE_CHOICES } from '@levi/core';
import {
  addDomain,
  addJob,
  approveDeployment,
  cancelDeployment,
  createDeployment,
  createProject,
  deleteEnvVar,
  type EnvTarget,
  findDeployment,
  findProject,
  linkProject,
  type Project,
  removeDomain,
  removeJob,
  removeGithubApp,
  setPullComments,
  requestJob,
  requestProjectDeletion,
  requestPromotion,
  setAnalytics,
  setAutoPromote,
  setEnvVar,
  setPause,
  setPreviewPassword,
  updateProject,
} from '@levi/db';
import { appManifest } from '@levi/github';
import { refresh, revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';
import { githubState } from '../lib/github-state.ts';
import { server } from '../lib/server.ts';
import { requireUser } from '../lib/session.ts';

export interface FormState {
  error?: string;
  saved?: string;
  /** What was entered, so a form with a mistake does not lose it. */
  values?: Record<string, string>;
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
const optional = (form: FormData, name: string) => text(form, name) || null;

/** Runs one change. Mistakes become a message; anything else is logged and not shown. */
async function attempt(change: () => Promise<string | void>, form?: FormData): Promise<FormState & { goTo?: string }> {
  await requireUser();
  try {
    const goTo = await change();
    return goTo ? { goTo } : {};
  } catch (error) {
    const values = form && Object.fromEntries([...form].filter((e): e is [string, string] => typeof e[1] === 'string'));
    if (error instanceof InputError) return { error: error.message, values };
    console.error('Action failed:', error);
    return { error: 'Something went wrong on the server. Its log has the details.', values };
  }
}

async function finish({ goTo, ...state }: FormState & { goTo?: string }): Promise<FormState> {
  if (goTo) {
    // The sidebar lists the projects, and is kept from page to page.
    revalidatePath('/', 'layout');
    redirect(goTo);
  }
  refresh();
  return state;
}

async function projectBy(slug: string): Promise<Project> {
  const project = await findProject(server().db, slug);
  if (!project) throw new InputError('This project no longer exists');
  return project;
}

const deploymentPath = (slug: string, id: string) => `/projects/${slug}/deployments/${id}`;

const buildSettings = (form: FormData) => ({
  productionBranch: text(form, 'branch') || 'main',
  rootDir: text(form, 'rootDir'),
  installCommand: optional(form, 'installCommand'),
  buildCommand: optional(form, 'buildCommand'),
  outputDir: optional(form, 'outputDir'),
  startCommand: optional(form, 'startCommand'),
  storage: text(form, 'storage').split(/[\s,]+/).filter(Boolean),
  nodeVersion: optional(form, 'nodeVersion'),
  healthPath: text(form, 'healthPath') || '/',
});

export async function createProjectAction(_: FormState, form: FormData): Promise<FormState> {
  return finish(
    await attempt(async () => {
      const { db, masterKey, repoOptions, githubClient, githubUrl } = server();
      const repoUrl = text(form, 'repoUrl');
      const repo = githubRepo(repoUrl, githubUrl);
      // Public repositories also work without this, so a problem with GitHub does not stop anyone.
      const found = repo && (await (await githubClient())?.findRepo(repo).catch(() => undefined));
      const settings = buildSettings(form);
      if (!text(form, 'branch') && found) settings.productionBranch = found.info.defaultBranch;
      const project = await createProject(db, { slug: text(form, 'name'), repoUrl, ...settings }, repoOptions);
      if (found) await linkProject(db, project.id, { repoId: found.info.id, installationId: found.installationId });
      const env = text(form, 'env');
      for (const [name, value] of Object.entries(parseEnv(env))) {
        for (const target of ['production', 'preview'] as const) await setEnvVar(db, masterKey, project.id, target, name, value!);
      }
      const { id } = await createDeployment(db, masterKey, project);
      return deploymentPath(project.slug, id);
    }, form),
  );
}

export async function updateProjectAction(slug: string, _: FormState, form: FormData): Promise<FormState> {
  const state = await attempt(async () => {
    await updateProject(server().db, (await projectBy(slug)).id, buildSettings(form));
  }, form);
  return finish(state.error ? state : { saved: 'Saved. It applies from the next deployment.' });
}

export async function deployAction(slug: string, _: FormState, form: FormData): Promise<FormState> {
  return finish(
    await attempt(async () => {
      const { db, masterKey } = server();
      const { id } = await createDeployment(db, masterKey, await projectBy(slug), { branch: text(form, 'branch') || undefined });
      return deploymentPath(slug, id);
    }, form),
  );
}

/** Builds the same commit again, with the env vars as they are now. */
export async function redeployAction(slug: string, deploymentId: string): Promise<FormState> {
  return finish(
    await attempt(async () => {
      const { db, masterKey } = server();
      const project = await projectBy(slug);
      const old = await findDeployment(db, deploymentId);
      if (old?.projectId !== project.id) throw new InputError('This deployment no longer exists');
      const { id } = await createDeployment(db, masterKey, project, {
        branch: old.branch,
        commitSha: old.commitSha ?? undefined,
        commitMessage: old.commitMessage ?? undefined,
        forkPull: old.forkPull ?? undefined,
      });
      return deploymentPath(slug, id);
    }),
  );
}

/** Lets a fork's commit be built with this project's preview variables. */
export async function approveAction(slug: string, deploymentId: string): Promise<FormState> {
  return finish(await attempt(async () => approveDeployment(server().db, (await projectBy(slug)).id, deploymentId)));
}

/** Prepares the form that creates the GitHub App. */
export async function startGithubAction(organization: string): Promise<{ address: string; manifest: string } | { error: string }> {
  const user = await requireUser();
  const owner = organization.trim();
  if (owner && !/^[A-Za-z0-9-]{1,39}$/.test(owner)) return { error: 'That is not the name of a GitHub organization' };
  const { masterKey, githubUrl, dashboardUrl, webhookUrl } = server();
  const state = githubState(masterKey, user.id);
  // App names are unique on all of GitHub. It can be changed on the next page.
  const manifest = appManifest(dashboardUrl, `Levi ${randomBytes(3).toString('hex')}`, webhookUrl);
  const account = owner ? `/organizations/${owner}` : '';
  return { address: `${githubUrl}${account}/settings/apps/new?state=${state}`, manifest: JSON.stringify(manifest) };
}

export async function pullCommentsAction(on: boolean): Promise<FormState> {
  return finish(await attempt(async () => setPullComments(server().db, server().githubUrl, on)));
}

export async function disconnectGithubAction(): Promise<FormState> {
  return finish(await attempt(async () => removeGithubApp(server().db, server().githubUrl)));
}

export async function cancelAction(slug: string, deploymentId: string): Promise<FormState> {
  return finish(await attempt(async () => cancelDeployment(server().db, (await projectBy(slug)).id, deploymentId)));
}

export async function promoteAction(slug: string, deploymentId: string): Promise<FormState> {
  return finish(await attempt(async () => requestPromotion(server().db, (await projectBy(slug)).id, deploymentId)));
}

/** Starts a paused version without waiting for a visitor. */
export async function startAction(slug: string, deploymentId: string): Promise<FormState> {
  return finish(
    await attempt(async () => {
      const { db, wakeApp } = server();
      if ((await findDeployment(db, deploymentId))?.projectId !== (await projectBy(slug)).id) throw new InputError('This deployment no longer exists');
      if (!(await wakeApp(deploymentId, true, AbortSignal.timeout(180_000)))) throw new InputError('It did not start. The app logs may say why');
    }),
  );
}

export async function resumeAutoPromoteAction(slug: string): Promise<FormState> {
  return finish(await attempt(async () => setAutoPromote(server().db, (await projectBy(slug)).id, true)));
}

export async function saveEnvAction(slug: string, _: FormState, form: FormData): Promise<FormState> {
  let count = 0;
  const state = await attempt(async () => {
    const { db, masterKey } = server();
    const targets = (['production', 'preview'] as const).filter((t) => form.get(t) === 'on');
    if (!targets.length) throw new InputError('Choose production, preview or both');
    const pasted = parseEnv(String(form.get('file') ?? ''));
    const name = text(form, 'name');
    // The value is kept exactly as entered, spaces included.
    const entries = Object.entries({ ...pasted, ...(name ? { [name]: String(form.get('value') ?? '') } : {}) });
    if (!entries.length) throw new InputError('Enter a name, or paste lines such as NAME=value');
    const project = await projectBy(slug);
    for (const [key, value] of entries) {
      for (const target of targets) await setEnvVar(db, masterKey, project.id, target, key, value!);
    }
    count = entries.length;
  }, form);
  if (state.error) return finish(state);
  return finish({ saved: `Saved ${count === 1 ? '1 variable' : `${count} variables`}. Redeploy to use ${count === 1 ? 'it' : 'them'}.` });
}

export async function deleteEnvAction(slug: string, target: EnvTarget, name: string): Promise<FormState> {
  return finish(await attempt(async () => deleteEnvVar(server().db, (await projectBy(slug)).id, target, name)));
}

export async function addDomainAction(slug: string, _: FormState, form: FormData): Promise<FormState> {
  let host = '';
  const state = await attempt(async () => {
    const { db, domain, dashboardUrl } = server();
    host = await addDomain(db, (await projectBy(slug)).id, text(form, 'domain'), { appsDomain: domain, dashboardUrl });
  }, form);
  return finish(state.error ? state : { saved: `Added ${host}.` });
}

export async function removeDomainAction(slug: string, host: string): Promise<FormState> {
  return finish(await attempt(async () => removeDomain(server().db, (await projectBy(slug)).id, host)));
}

export async function addJobAction(slug: string, _: FormState, form: FormData): Promise<FormState> {
  const field = (name: string) => text(form, name);
  const entered = { path: field('path'), every: field('every'), time: field('time'), day: field('day'), cron: field('cron'), timeZone: field('timeZone') };
  const state = await attempt(async () => void (await addJob(server().db, (await projectBy(slug)).id, entered)), form);
  return finish(state.error ? state : { saved: `Added ${entered.path}` });
}

export async function removeJobAction(slug: string, id: string): Promise<FormState> {
  return finish(await attempt(async () => removeJob(server().db, (await projectBy(slug)).id, id)));
}

export async function runJobAction(slug: string, id: string): Promise<FormState> {
  return finish(await attempt(async () => requestJob(server().db, (await projectBy(slug)).id, id)));
}

export async function setAnalyticsAction(slug: string, on: boolean): Promise<FormState> {
  return finish(await attempt(async () => setAnalytics(server().db, (await projectBy(slug)).id, on)));
}

export async function savePreviewPasswordAction(slug: string, _: FormState, form: FormData): Promise<FormState> {
  const state = await attempt(async () => setPreviewPassword(server().db, (await projectBy(slug)).id, text(form, 'password')), form);
  return finish(state.error ? state : { saved: 'Saved. Everyone has to enter this password now.' });
}

export async function openPreviewsAction(slug: string): Promise<FormState> {
  return finish(await attempt(async () => setPreviewPassword(server().db, (await projectBy(slug)).id, null)));
}

export async function savePauseAction(slug: string, _: FormState, form: FormData): Promise<FormState> {
  const state = await attempt(async () => {
    const pause = PAUSE_CHOICES.find((choice) => choice === text(form, 'pause'));
    if (!pause) throw new InputError('Choose what may be paused');
    await setPause(server().db, (await projectBy(slug)).id, pause);
  }, form);
  return finish(state.error ? state : { saved: 'Saved' });
}

export async function deleteProjectAction(slug: string, _: FormState, form: FormData): Promise<FormState> {
  return finish(
    await attempt(async () => {
      if (text(form, 'confirm') !== slug) throw new InputError(`Type "${slug}" to confirm`);
      await requestProjectDeletion(server().db, (await projectBy(slug)).id);
      return '/';
    }, form),
  );
}
