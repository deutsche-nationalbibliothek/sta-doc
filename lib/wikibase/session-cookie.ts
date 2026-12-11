import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import type { WikibaseInstance } from '@/types/raw/wikibase';

/** MediaWiki cookies of a logged-in user, kept server-side only (encrypted in an httpOnly cookie). */
export type WikibaseSession = {
  username: string;
  cookies: Record<string, string>;
};

const DEV_FALLBACK_SECRET = 'sta-doc-dev-only-wikibase-session-secret';

export const sessionCookieName = (instance: WikibaseInstance) =>
  `wb_session_${instance}`;

const sessionKey = () => {
  // Dynamic lookup: Next inlines process.env.NAME at build time, and the image
  // is built without this secret. The container must supply it at runtime.
  let secret = process.env['WIKIBASE_SESSION_SECRET'];
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('WIKIBASE_SESSION_SECRET is not configured');
    }
    secret = DEV_FALLBACK_SECRET;
  }
  return createHash('sha256').update(secret).digest();
};

export const encryptSession = (session: WikibaseSession): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sessionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(session), 'utf8'),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString(
    'base64url'
  );
};

/** Returns null for missing, tampered or otherwise unreadable cookies. */
export const decryptSession = (
  value: string | undefined
): WikibaseSession | null => {
  if (!value) return null;
  try {
    const data = Buffer.from(value, 'base64url');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      sessionKey(),
      data.subarray(0, 12)
    );
    decipher.setAuthTag(data.subarray(12, 28));
    const decrypted = Buffer.concat([
      decipher.update(data.subarray(28)),
      decipher.final(),
    ]).toString('utf8');
    const session = JSON.parse(decrypted) as WikibaseSession;
    return typeof session.username === 'string' && session.cookies
      ? session
      : null;
  } catch {
    return null;
  }
};
