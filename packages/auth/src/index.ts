import { accounts, type Db, isEmailAllowed, sessions, users, verifications } from '@levi/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { magicLink } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import { hkdfSync } from 'node:crypto';

export interface AuthOptions {
  db: Db;
  masterKey: Buffer;
  /** The dashboard's public address. */
  baseUrl: string;
  github?: { clientId: string; clientSecret: string };
  /** Receives new sign-in links. Only the command line sets it, so nobody can ask for one over the web. */
  onSignInLink?: (url: string) => void;
}

const denied = () => new APIError('FORBIDDEN', { message: 'This address may not sign in' });

export function createAuth({ db, masterKey, baseUrl, github, onSignInLink }: AuthOptions) {
  return betterAuth({
    baseURL: baseUrl,
    secret: Buffer.from(hkdfSync('sha256', masterKey, '', 'levi better-auth', 32)).toString('base64'),
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user: users, session: sessions, account: accounts, verification: verifications },
    }),
    telemetry: { enabled: false },
    disabledPaths: onSignInLink ? [] : ['/sign-in/magic-link'],
    account: { encryptOAuthTokens: true },
    socialProviders: github ? { github } : {},
    plugins: [
      magicLink({ expiresIn: 600, storeToken: 'hashed', sendMagicLink: ({ url }) => onSignInLink?.(url) }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!user.emailVerified || !(await isEmailAllowed(db, user.email))) throw denied();
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [user] = await db.select().from(users).where(eq(users.id, session.userId));
            if (!user || !(await isEmailAllowed(db, user.email))) throw denied();
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
