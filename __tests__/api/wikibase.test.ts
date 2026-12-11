/**
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { NextApiRequest, NextApiResponse } from 'next';
import { group, loadQ11192, move } from '../fixtures/wikibase/q11192';import { buildEditPlan } from '@/lib/wikibase/build-edit-plan';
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
import searchHandler from '@/pages/api/wikibase/[instance]/search-strings';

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

describe('GET /api/wikibase/[instance]/search-strings', () => {
  const binding = (guid: string, value: string) => ({
    eId: { value: 'Q11192' },
    propertyId: { value: 'P7' },
    statement: { value: `https://edit.sta.dnb.de/entity/statement/${guid.replace('$', '-')}` },
    value: { value },
  });

  /** Fake SPARQL + wbgetentities; the wiki holds the Q11192 fixture. */
  const mockSearch = (bindings: unknown[]) => {
    const { response } = loadQ11192();
    return jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const body = url.includes('/query/proxy/wdqs/')
        ? { results: { bindings } }
        : { entities: { Q11192: response.Q11192 } };
      return new Response(JSON.stringify(body), { status: 200 });
    });
  };
  const get = (query: Record<string, string>) =>
    mockReq({ method: 'GET', query: { instance: 'prod', ...query } });

  it.each([
    [{ q: 'a' }, /at least 2/],
    [{ q: 'GND', entities: 'Q1,foo' }, /Invalid entity/],
  ])('answers 400 for %j', async (query, message) => {
    const spy = mockSearch([]);
    const res = mockRes();
    await searchHandler(get(query), res);
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ message: expect.stringMatching(message) });
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejects unknown instances and other methods', async () => {
    const res = mockRes();
    await searchHandler(mockReq({ query: { instance: 'test', q: 'GND' } }), res);
    expect(res.statusCode).toBe(400);
    const post = mockRes();
    await searchHandler(mockReq({ method: 'POST', query: { instance: 'prod', q: 'GND' } }), post);
    expect(post.statusCode).toBe(405);
  });

  it('escapes the search string and applies the entity filter in the SPARQL query', async () => {
    const spy = mockSearch([]);
    const res = mockRes();
    await searchHandler(get({ q: 'say "hi"\\', entities: 'q11192' }), res);
    expect(res.statusCode).toBe(200);
    const sparqlUrl = new URL(String(spy.mock.calls[0][0]));
    expect(sparqlUrl.origin).toBe('https://edit.sta.dnb.de');
    const query = sparqlUrl.searchParams.get('query')!;
    expect(query).toContain('CONTAINS(STR(?value), "say \\"hi\\"\\\\")');
    expect(query).toContain('VALUES ?entity { item:Q11192 }');
    expect(query).toContain('PREFIX item: <https://edit.sta.dnb.de/entity/>');
  });

  it('maps statement IRIs to claim GUIDs and drops hits the wiki no longer has', async () => {
    mockSearch([
      binding('Q11192$4a7092c9-49ef-b2b6-1f50-b60ca0594fe5', 'Test GND-Umsetzung mit Beispiel'),
      binding('Q11192$ccfecf11-4207-facb-acb2-d2d69a05de30', 'Test GND-Umsetzung an Überschrift'),
      // Index is stale: the wiki value of this claim does not contain the search string.
      binding('Q11192$7337681d-4390-34a8-df40-0310556160c5', 'GND-Umsetzung (old)'),
    ]);
    const res = mockRes();
    await searchHandler(get({ q: 'GND-Umsetzung' }), res);

    expect(res.statusCode).toBe(200);
    const body = res.body as { rows: Record<string, unknown>[]; total: number; truncated: boolean };
    expect(body.total).toBe(3);
    expect(body.truncated).toBe(false);
    expect(body.rows.map(({ statementId, value, lastrevid, propertyId }) => ({
      statementId,
      value,
      lastrevid,
      propertyId,
    }))).toEqual([
      {
        statementId: 'Q11192$4a7092c9-49ef-b2b6-1f50-b60ca0594fe5',
        value: 'Test GND-Umsetzung mit Beispiel',
        lastrevid: 196637,
        propertyId: 'P7',
      },
      {
        statementId: 'Q11192$ccfecf11-4207-facb-acb2-d2d69a05de30',
        value: 'Test GND-Umsetzung an Überschrift',
        lastrevid: 196637,
        propertyId: 'P7',
      },
    ]);
    expect(body.rows[0].raw).toMatchObject({ id: 'Q11192$4a7092c9-49ef-b2b6-1f50-b60ca0594fe5' });
  });

  it('answers 502 when SPARQL fails', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response('down', { status: 503 }));
    const res = mockRes();
    await searchHandler(get({ q: 'GND' }), res);
    expect(res.statusCode).toBe(502);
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
