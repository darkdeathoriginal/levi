// Creates the secrets Levi needs. Existing files are never changed.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

function create(relative: string, content: string) {
  const file = fileURLToPath(new URL(relative, import.meta.url));
  try {
    writeFileSync(file, content, { flag: 'wx', mode: 0o600 });
    console.log(`Created ${file}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}

create('./secrets/master.key', `${randomBytes(32).toString('base64')}\n`);
create('./.env', `POSTGRES_PASSWORD=${randomBytes(24).toString('hex')}\n`);
