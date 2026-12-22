import { InputError } from './errors.ts';
import { shortHash } from './naming.ts';
import { normalizeRootDir } from './source.ts';

/** Made by an install or a build, so an older copy must never take their place. */
const GENERATED = new Set(['node_modules', '.next', '.git']);

/** Checks the folders of an app that are kept between deployments. */
export function parseFolders(values: readonly string[]): string[] {
  const folders = [...new Set(values.map(normalizeRootDir))].sort();
  for (const folder of folders) {
    if (!folder) throw new InputError('A lasting folder must be a folder inside the app, not the app itself');
    if (folder.split('/').some((part) => GENERATED.has(part))) throw new InputError(`"${folder}" is made by each build and cannot be a lasting folder`);
    const parent = folders.find((other) => folder.startsWith(`${other}/`));
    if (parent) throw new InputError(`"${folder}" is already inside the lasting folder "${parent}"`);
  }
  return folders;
}

/** Previews never see the data of the live app. */
export const usesStorage = (project: { storage: readonly string[] }, deployment: { target: 'production' | 'preview' }) =>
  project.storage.length > 0 && deployment.target === 'production';

/** Where a folder of the app is inside its container. */
export const folderPath = (rootDir: string, folder: string) => ['/srv', rootDir, folder].filter(Boolean).join('/');

/** With the project's id, so a new project never gets the data of a deleted one with the same name. */
export const volumeName = (projectId: string, folder: string) => `levi-data-${projectId}-${shortHash(folder)}`;
