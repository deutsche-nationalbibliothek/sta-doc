import { isLocalMediawikiFetch, resolveMediawikiFetchUrl } from '@/lib/env';
import type {
  WikibaseEntity,
  WikibaseInstance,
} from '@/types/raw/wikibase';
import type { ClaimJson } from './build-claim';
import { wikibaseInstanceUrl } from './instances';

export class MwApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number
  ) {
    super(message);
    this.name = 'MwApiError';
  }
}

const statusForCode = (code: string): number => {
  switch (code) {
    case 'assertuserfailed':
    case 'notloggedin':
    case 'login-failed':
      return 401;
    case 'permissiondenied':
    case 'protectedpage':
    case 'blocked':
      return 403;
    case 'editconflict':
      return 409;
    case 'no-such-entity':
    case 'no-such-claim':
      return 404;
    default:
      return 502;
  }
};

/**
 * API base for server-side calls. Uses the canonical https host so MediaWiki sees the
 * same scheme its session cookies were issued for; `MEDIAWIKI_FETCH_URL` only applies
 * to a local MediaWiki in development.
 */
export const mwApiUrl = (instance: WikibaseInstance) => {
  const base = wikibaseInstanceUrl(instance);
  const transport = isLocalMediawikiFetch(base)
    ? resolveMediawikiFetchUrl(base)
    : base;
  return `${transport}/w/api.php`;
};

const isExpired = (attributes: string[]) =>
  attributes.some((attribute) => {
    const [name, value = ''] = attribute.trim().split('=');
    const key = name.toLowerCase();
    if (key === 'max-age') return Number(value) <= 0;
    if (key === 'expires') return Date.parse(value) < Date.now();
    return false;
  });

/** Applies `Set-Cookie` headers to a name/value jar (deleted cookies are dropped). */
export const applySetCookies = (
  jar: Record<string, string>,
  setCookies: string[]
) => {
  for (const header of setCookies) {
    const [pair, ...attributes] = header.split(';');
    const separator = pair.indexOf('=');
    if (separator <= 0) continue;
    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    if (!value || value === 'deleted' || isExpired(attributes)) {
      delete jar[name];
    } else {
      jar[name] = value;
    }
  }
  return jar;
};

type Params = Record<string, string | number | undefined>;

export const createMwClient = (
  instance: WikibaseInstance,
  cookies: Record<string, string> = {},
  fetchImpl: typeof fetch = fetch
) => {
  const apiUrl = mwApiUrl(instance);
  const jar = { ...cookies };

  const call = async <T>(
    params: Params,
    method: 'GET' | 'POST' = 'GET'
  ): Promise<T> => {
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...params, format: 'json' })) {
      if (value !== undefined) body.set(key, String(value));
    }
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'sta-doc wikibase-editor',
    };
    const cookieHeader = Object.entries(jar)
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
    if (cookieHeader) headers.Cookie = cookieHeader;

    let response: Response;
    if (method === 'POST') {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      response = await fetchImpl(apiUrl, { method, headers, body });
    } else {
      response = await fetchImpl(`${apiUrl}?${body}`, { method, headers });
    }

    applySetCookies(jar, response.headers.getSetCookie?.() ?? []);

    if (!response.ok) {
      throw new MwApiError(
        'http',
        `MediaWiki answered HTTP ${response.status}`,
        502
      );
    }
    const data = (await response.json()) as T & {
      error?: { code: string; info: string };
    };
    if (data.error) {
      throw new MwApiError(
        data.error.code,
        data.error.info,
        statusForCode(data.error.code)
      );
    }
    return data;
  };

  const csrfToken = async () => {
    const data = await call<{ query: { tokens: { csrftoken: string } } }>({
      action: 'query',
      meta: 'tokens',
      type: 'csrf',
    });
    const token = data.query.tokens.csrftoken;
    if (!token || token === '+\\') {
      throw new MwApiError('notloggedin', 'No MediaWiki session', 401);
    }
    return token;
  };

  /** Runs a write with a fresh CSRF token, retrying once on `badtoken`. */
  const write = async <T>(params: Params): Promise<T> => {
    try {
      return await call<T>(
        { ...params, assert: 'user', token: await csrfToken() },
        'POST'
      );
    } catch (error) {
      if (error instanceof MwApiError && error.code === 'badtoken') {
        return await call<T>(
          { ...params, assert: 'user', token: await csrfToken() },
          'POST'
        );
      }
      throw error;
    }
  };

  return {
    apiUrl,
    cookies: jar,

    async login(username: string, password: string) {
      const tokenData = await call<{ query: { tokens: { logintoken: string } } }>(
        { action: 'query', meta: 'tokens', type: 'login' }
      );
      const data = await call<{
        clientlogin: { status: string; message?: string; username?: string };
      }>(
        {
          action: 'clientlogin',
          username,
          password,
          rememberMe: 1,
          logintoken: tokenData.query.tokens.logintoken,
          loginreturnurl: wikibaseInstanceUrl(instance),
        },
        'POST'
      );
      if (data.clientlogin.status !== 'PASS') {
        throw new MwApiError(
          'login-failed',
          data.clientlogin.message ?? `Login ${data.clientlogin.status}`,
          401
        );
      }
      return data.clientlogin.username ?? username;
    },

    async userInfo() {
      const data = await call<{
        query: { userinfo: { id: number; name: string; anon?: string } };
      }>({ action: 'query', meta: 'userinfo' });
      const { userinfo } = data.query;
      return userinfo.id > 0 && userinfo.anon === undefined
        ? { username: userinfo.name }
        : null;
    },

    async logout() {
      await write({ action: 'logout' });
    },

    async getEntity(entityId: string): Promise<WikibaseEntity> {
      const data = await call<{
        entities: Record<string, WikibaseEntity & { missing?: string }>;
      }>({ action: 'wbgetentities', ids: entityId, props: 'info|claims' });
      const entity = data.entities?.[entityId];
      if (!entity || entity.missing !== undefined) {
        throw new MwApiError('no-such-entity', `${entityId} not found`, 404);
      }
      return entity;
    },

    /** Reads up to 50 entities at once; missing ones are left out. */
    async getEntities(entityIds: string[]): Promise<Record<string, WikibaseEntity>> {
      const data = await call<{
        entities: Record<string, WikibaseEntity & { missing?: string }>;
      }>({ action: 'wbgetentities', ids: entityIds.join('|'), props: 'info|claims' });
      return Object.fromEntries(
        Object.entries(data.entities ?? {}).filter(
          ([, entity]) => entity.missing === undefined
        )
      );
    },

    async setClaim(claim: ClaimJson, baseRevId: number, summary: string) {
      const data = await write<{ pageinfo: { lastrevid: number } }>({
        action: 'wbsetclaim',
        claim: JSON.stringify(claim),
        baserevid: baseRevId,
        summary,
      });
      return data.pageinfo.lastrevid;
    },

    async editEntity(
      entityId: string,
      claims: unknown[],
      baseRevId: number,
      summary: string
    ) {
      const data = await write<{ entity: { lastrevid: number } }>({
        action: 'wbeditentity',
        id: entityId,
        data: JSON.stringify({ claims }),
        baserevid: baseRevId,
        summary,
      });
      return data.entity.lastrevid;
    },
  };
};

export type MwClient = ReturnType<typeof createMwClient>;
