/**
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { NextApiRequest, NextApiResponse } from 'next';
import { group, loadQ11192, move } from '../fixtures/wikibase/q11192';
import { buildEditPlan } from '@/lib/wikibase/build-edit-plan';
import { decryptSession, encryptSession } from '@/lib/wikibase/session-cookie';

const mockFetcher = jest.fn((_apiUrl?: string) => ({
  entities: { single: async (id: string) => ({ [id]: { id } }) },
}));
jest.mock('@/bin/data/fetcher', () => ({
  fetcher: (apiUrl?: string) => mockFetcher(apiUrl),
}));
const fetcherMock = mockFetcher;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const readHandler = require('@/pages/api/entities/wikibase').default as (
  req: NextApiRequest,
  res: NextApiResponse
) => Promise<void>;
import updateHandler from '@/pages/api/wikibase/[instance]/update';
import meHandler from '@/pages/api/wikibase/[instance]/me';
import loginHandler from '@/pages/api/wikibase/[instance]/login';

type MockResponse = NextApiResponse & {
  statusCode: number;
  body: unknown;
  headers: Record<string, unknown>;
};

const mockReq = (init: Partial<NextApiRequest>): NextApiRequest =>
  ({ method: 'GET', query: {}, cookies: {}, headers: {}, body: undefined, ...init }) as NextApiRequest;

const mockRes = () => {
  const res = { statusCode: 200, body: undefined, headers: {} } as MockResponse;
  res.status = ((code: number) => {
    res.statusCode = code;
    return res;
  }) as MockResponse['status'];
  res.json = ((body: unknown) => {
    res.body = body;
    return res;
  }) as MockResponse['json'];
  res.setHeader = ((name: string, value: unknown) => {
    res.headers[name.toLowerCase()] = value;
    return res;
  }) as MockResponse['setHeader'];
  return res;
};

const sessionCookie = () =>
  encryptSession({ username: 'Farmer', cookies: { wiki_session: 'abc' } });

/** Fake MediaWiki answering wbgetentities with `currentRevId` and counting writes. */
const mockWiki = (currentRevId: number) => {
  let revId = currentRevId;
  const writes: URLSearchParams[] = [];
  const spy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const params =
      init?.method === 'POST'
        ? new URLSearchParams(String(init.body))
        : new URL(String(input)).searchParams;
    let body: unknown;
    switch (params.get('action')) {
      case 'wbgetentities':
        body = { entities: { Q11192: { id: 'Q11192', lastrevid: currentRevId, claims: {} } } };
        break;
      case 'query':
        body =
          params.get('meta') === 'userinfo'
            ? { query: { userinfo: { id: 7, name: 'Farmer' } } }
            : { query: { tokens: { csrftoken: 'T+\\' } } };
        break;
      case 'wbsetclaim':
        writes.push(params);
        body = { pageinfo: { lastrevid: ++revId } };
        break;
      case 'wbeditentity':
        writes.push(params);
        body = { entity: { lastrevid: ++revId } };
        break;
      default:
        body = { error: { code: 'unknown', info: 'unexpected call' } };
    }
    return new Response(JSON.stringify(body), { status: 200 });
  });
  return { spy, writes };
};

const plan = () => {
  const { loaded, dataSource } = loadQ11192();
  group(dataSource, 'P7').statements[0].value = 'A';
  move(group(dataSource, 'P693').statements, 5, 4);
  return buildEditPlan({ loaded, dataSource });
};

afterEach(() => {
  jest.restoreAllMocks();
});

describe('GET /api/entities/wikibase', () => {
  beforeEach(() => {
    fetcherMock.mockClear();
  });

  it.each([
    [undefined, 'https://edit.sta.dnb.de'],
    ['prod', 'https://edit.sta.dnb.de'],
    ['live', 'https://sta.dnb.de'],
  ])('live=%s reads from %s', async (live, url) => {
    const res = mockRes();
    await readHandler(mockReq({ query: { id: 'Q11192', ...(live ? { live } : {}) } }), res);
    expect(res.statusCode).toBe(200);
    expect(fetcherMock).toHaveBeenCalledWith(url);
  });

  it('rejects other instances', async () => {
    const res = mockRes();
    await readHandler(mockReq({ query: { id: 'Q11192', live: 'test' } }), res);
    expect(res.statusCode).toBe(400);
    expect(fetcherMock).not.toHaveBeenCalled();
  });
});

describe('POST /api/wikibase/[instance]/update', () => {
  const post = (instance: string, body: unknown, cookies: Record<string, string> = {}) =>
    mockReq({ method: 'POST', query: { instance }, body, cookies });

  it('only accepts POST', async () => {
    const res = mockRes();
    await updateHandler(mockReq({ query: { instance: 'prod' } }), res);
    expect(res.statusCode).toBe(405);
  });

  it('rejects unknown instances', async () => {
    const res = mockRes();
    await updateHandler(post('test', { plan: plan() }), res);
    expect(res.statusCode).toBe(400);
  });

  it('rejects a plan built for the other instance', async () => {
    const res = mockRes();
    await updateHandler(post('live', { plan: plan() }, { wb_session_live: sessionCookie() }), res);
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ message: expect.stringMatching(/built for 'prod'/) });
  });

  it('rejects invalid plans', async () => {
    const res = mockRes();
    await updateHandler(post('prod', { plan: { ...plan(), baseRevId: 0 } }), res);
    expect(res.statusCode).toBe(400);
  });

  it('answers 401 without a wiki session', async () => {
    const { spy } = mockWiki(196637);
    const res = mockRes();
    await updateHandler(post('prod', { plan: plan() }), res);
    expect(res.statusCode).toBe(401);
    expect(spy).not.toHaveBeenCalled();
  });

  it('answers 409 and writes nothing when the entity changed', async () => {
    const { writes } = mockWiki(196700);
    const res = mockRes();
    await updateHandler(post('prod', { plan: plan() }, { wb_session_prod: sessionCookie() }), res);
    expect(res.statusCode).toBe(409);
    expect(writes).toHaveLength(0);
  });

  it('writes content change + reorder and returns the revisions', async () => {
    const { spy, writes } = mockWiki(196637);
    const res = mockRes();
    await updateHandler(post('prod', { plan: plan() }, { wb_session_prod: sessionCookie() }), res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ fromRevId: 196637, toRevId: 196639 });
    expect(writes.map((params) => params.get('action'))).toEqual(['wbsetclaim', 'wbeditentity']);
    expect(writes.map((params) => params.get('baserevid'))).toEqual(['196637', '196638']);
    expect(writes.every((params) => params.get('assert') === 'user')).toBe(true);
    expect(String(spy.mock.calls[0][0])).toMatch(/^https:\/\/edit\.sta\.dnb\.de\/w\/api\.php/);
    const cookieHeader = (spy.mock.calls[0][1]?.headers as Record<string, string>).Cookie;
    expect(cookieHeader).toBe('wiki_session=abc');
  });
});

describe('wiki session routes', () => {
  it('me reports the logged-in user and refreshes the cookie', async () => {
    mockWiki(1);
    const res = mockRes();
    await meHandler(
      mockReq({ query: { instance: 'prod' }, cookies: { wb_session_prod: sessionCookie() } }),
      res
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ instance: 'prod', username: 'Farmer' });
    expect(String(res.headers['set-cookie'])).toMatch(/^wb_session_prod=.+; Path=\/doc; HttpOnly; SameSite=Lax/);
  });

  it('me answers 401 without session', async () => {
    const res = mockRes();
    await meHandler(mockReq({ query: { instance: 'live' } }), res);
    expect(res.statusCode).toBe(401);
  });

  it('login stores the MediaWiki cookies encrypted', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (_input, init) => {
      const params = new URLSearchParams(init?.method === 'POST' ? String(init.body) : String(_input).split('?')[1]);
      const headers = new Headers();
      if (params.get('action') === 'clientlogin') {
        headers.append('Set-Cookie', 'wiki_session=fresh; path=/');
        return new Response(JSON.stringify({ clientlogin: { status: 'PASS', username: 'Farmer' } }), { headers });
      }
      return new Response(JSON.stringify({ query: { tokens: { logintoken: 'LT' } } }), { headers });
    });
    const res = mockRes();
    await loginHandler(
      mockReq({ method: 'POST', query: { instance: 'prod' }, body: { username: 'farmer', password: 'pw' } }),
      res
    );
    expect(res.statusCode).toBe(200);
    const value = String(res.headers['set-cookie']).split(';')[0].split('=').slice(1).join('=');
    expect(decryptSession(value)).toEqual({ username: 'Farmer', cookies: { wiki_session: 'fresh' } });
  });
});
