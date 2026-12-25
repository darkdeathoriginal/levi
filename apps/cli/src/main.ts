// Local command line. It only talks to the database; the worker does the work.
import { createAuth } from '@levi/auth';
import { branchHost, deploymentHost, isFinished, liveHost } from '@levi/core';
import {
  allowEmail,
  connect,
  createDeployment,
  createProject,
  type Db,
  findDeployment,
  findLiveHost,
  findProject,
  listAllowedEmails,
  loadEverything,
  type Project,
  readLog,
  requestProjectDeletion,
  requestPromotion,
  revokeEmail,
  setAutoPromote,
  setEnvVar,
} from '@levi/db';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { currentStack } from './local-stack.ts';

const USAGE = `Usage: levi <command>

  login <email>                                                        allow someone and print a one-time sign-in link
  users                                                                show who may sign in
  revoke <email>                                                       take access away

  deploy <repo-url> --name <project> [--branch main] [--root folder]   create a project and deploy it
  deploy --name <project> [--branch name]                              deploy an existing project again
  list                                                                 show projects and deployments
  logs <deployment>                                                    show a build log
  promote <project> <deployment>                                       make a deployment live (or roll back)
  auto-promote <project> on|off                                        let new deployments go live
  env <project> NAME=value [--preview]                                 set an env var for later deployments
  delete <project>                                                     remove a project and its containers`;

async function main(db: Db, stack: ReturnType<typeof currentStack>): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      name: { type: 'string' },
      branch: { type: 'string' },
      root: { type: 'string' },
      preview: { type: 'boolean', default: false },
    },
  });
  const [command, ...args] = positionals;
  const url = stack.appUrl;
  const project = async (slug: string | undefined): Promise<Project> => {
    const found = slug ? await findProject(db, slug) : undefined;
    if (!found) throw new Error(`There is no project "${slug ?? ''}"`);
    return found;
  };

  switch (command) {
    case 'deploy': {
      const [repoUrl] = args;
      if (!values.name) throw new Error('--name is required');
      let target = await findProject(db, values.name);
      if (target && repoUrl && repoUrl !== target.repoUrl) throw new Error(`"${values.name}" already uses ${target.repoUrl}`);
      if (!target) {
        if (!repoUrl) throw new Error(`There is no project "${values.name}" yet; give its repository URL`);
        target = await createProject(
          db,
          { slug: values.name, repoUrl, rootDir: values.root, productionBranch: values.branch },
          { appsDomain: stack.domain },
        );
      }
      const { id } = await createDeployment(db, stack.key, target, { branch: values.branch });
      const result = await follow(db, id);
      if (result.state !== 'ready') throw new Error(`Deployment ${id} ${result.state}`);
      const { productionDeploymentId } = await project(target.slug);
      console.log(`\n${url(deploymentHost(target.slug, id, stack.domain))}`);
      if (productionDeploymentId === id) console.log(url(await findLiveHost(db, target, stack.domain)));
      else console.log(url(branchHost(target.slug, result.branch, stack.domain)));
      return;
    }
    case 'list':
      for (const p of await loadEverything(db)) {
        console.log(`${p.slug}  ${url(liveHost(p.slug, stack.domain, p.domains))}${p.autoPromote ? '' : '  (auto-promote off)'}`);
        if (p.requestError) console.log(`  last promotion failed: ${p.requestError}`);
        for (const d of p.deployments.toReversed()) {
          const live = d.id === p.productionDeploymentId ? ' LIVE' : '';
          console.log(`  ${d.id}  ${d.state.padEnd(8)}  ${d.branch}  ${d.commitSha?.slice(0, 7) ?? '-'}  ${d.commitMessage ?? ''}${live}`);
        }
      }
      return;
    case 'logs':
      await follow(db, args[0] ?? '');
      return;
    case 'promote': {
      const target = await project(args[0]);
      const id = args[1] ?? '';
      await requestPromotion(db, target.id, id);
      let current = target;
      do {
        await sleep(200);
        current = await project(target.slug);
      } while (current.requestedDeploymentId === id);
      if (current.requestError) throw new Error(current.requestError);
      console.log(`${id} is live at ${url(await findLiveHost(db, target, stack.domain))}`);
      if (target.autoPromote && !current.autoPromote) {
        console.log(`New deployments no longer go live by themselves. To undo: levi auto-promote ${target.slug} on`);
      }
      return;
    }
    case 'auto-promote': {
      if (args[1] !== 'on' && args[1] !== 'off') throw new Error('Say "on" or "off"');
      await setAutoPromote(db, (await project(args[0])).id, args[1] === 'on');
      return;
    }
    case 'env': {
      const target = await project(args[0]);
      const at = args[1]?.indexOf('=') ?? -1;
      if (at < 1) throw new Error('Write it as NAME=value');
      const name = args[1]!.slice(0, at);
      await setEnvVar(db, stack.key, target.id, values.preview ? 'preview' : 'production', name, args[1]!.slice(at + 1));
      console.log('Saved. It applies from the next deployment.');
      return;
    }
    case 'login': {
      const email = await allowEmail(db, args[0] ?? '');
      let link: string | undefined;
      const auth = createAuth({ db, masterKey: stack.key, baseUrl: stack.dashboardUrl, onSignInLink: (url) => (link = url) });
      await auth.api.signInMagicLink({ body: { email, callbackURL: '/' }, headers: new Headers() });
      console.log(`Open this link to sign in. It works once, for 10 minutes:\n\n${link}`);
      return;
    }
    case 'users':
      for (const email of await listAllowedEmails(db)) console.log(email);
      return;
    case 'revoke':
      console.log((await revokeEmail(db, args[0] ?? '')) ? 'Access removed.' : 'That address had no access.');
      return;
    case 'delete':
      await requestProjectDeletion(db, (await project(args[0])).id);
      console.log('Deleting; the worker removes its containers and images.');
      return;
    default:
      console.log(USAGE);
      if (command) process.exitCode = 1;
  }
}

async function follow(db: Db, id: string) {
  for (let after = -1; ; ) {
    // Read the state first: once it is final, the log that follows is complete.
    const deployment = await findDeployment(db, id);
    if (!deployment) throw new Error(`There is no deployment "${id}"`);
    const finished = isFinished(deployment.state);
    if (finished) await sleep(500);
    for (const chunk of await readLog(db, id, after)) {
      process.stdout.write(chunk.text);
      after = chunk.seq;
    }
    if (finished) return deployment;
    await sleep(300);
  }
}

try {
  const stack = currentStack();
  const { db, pool } = connect(stack.databaseUrl);
  try {
    await main(db, stack);
  } finally {
    await pool.end();
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
