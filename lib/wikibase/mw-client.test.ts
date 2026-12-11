/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { applySetCookies, createMwClient, MwApiError } from './mw-client';

type Call = { url: string; method: string; params: URLSearchParams; cookie?: string };

/** Fake MediaWiki API: answers by `action`/`meta` and records every request. */
const fakeWiki = (
  answer: (params: URLSearchParams, call: number) => { body: unknown; setCookies?: string[] }
) => {
  const calls: Call[] = [];
  const fetchImpl = jest.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();
    const method = init?.method ?? 'GET';
    const params =
      method === 'POST'
        ? new URLSearchParams(init?.body as URLSearchParams)
        : new URL(url).searchParams;
    const headers = init?.headers as Record<string, string>;
    calls.push({ url, method, params, cookie: headers.Cookie });
    const { body, setCookies = [] } = answer(params, calls.length);
    const responseHeaders = new Headers({ 'Content-Type': 'application/json' });
    setCookies.forEach((cookie) => responseHeaders.append('Set-Cookie', cookie));
    return Promise.resolve(
      new Response(JSON.stringify(body), { status: 200, headers: responseHeaders })
    );
  });
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
};

describe('applySetCookies', () => {
  it('adds, updates and deletes cookies', () => {
    const jar = { old: '1', keep: '2' };
    applySetCookies(jar, [
      'wiki_session=abc; path=/; HttpOnly',
      'old=deleted; expires=Thu, 01 Jan 1970 00:00:01 GMT',
      'keep=3; Max-Age=3600',
    ]);
    expect(jar).toEqual({ keep: '3', wiki_session: 'abc' });
  });
});

describe('createMwClient', () => {
  it('targets the canonical https API of the instance', () => {
    expect(createMwClient('prod').apiUrl).toBe('https://edit.sta.dnb.de/w/api.php');
    expect(createMwClient('live').apiUrl).toBe('https://sta.dnb.de/w/api.php');
  });

  it('logs in via login token + clientlogin and keeps the session cookies', async () => {
    const { calls, fetchImpl } = fakeWiki((params) => {
      if (params.get('type') === 'login') {
        return {
          body: { query: { tokens: { logintoken: 'LT+\\' } } },
          setCookies: ['wiki_session=pre; path=/'],
        };
      }
      return {
        body: { clientlogin: { status: 'PASS', username: 'Farmer' } },
        setCookies: ['wiki_session=post; path=/', 'wikiUserID=7; path=/'],
      };
    });
    const client = createMwClient('prod', {}, fetchImpl);

    await expect(client.login('farmer', 'secret')).resolves.toBe('Farmer');

    expect(calls[1].method).toBe('POST');
    expect(calls[1].params.get('action')).toBe('clientlogin');
    expect(calls[1].params.get('logintoken')).toBe('LT+\\');
    expect(calls[1].cookie).toBe('wiki_session=pre');
    expect(client.cookies).toEqual({ wiki_session: 'post', wikiUserID: '7' });
  });

  it('maps failed logins to 401', async () => {
    const { fetchImpl } = fakeWiki((params) =>
      params.get('type') === 'login'
        ? { body: { query: { tokens: { logintoken: 'LT' } } } }
        : { body: { clientlogin: { status: 'FAIL', message: 'Wrong password' } } }
    );
    await expect(
      createMwClient('prod', {}, fetchImpl).login('a', 'b')
    ).rejects.toMatchObject({ status: 401, message: 'Wrong password' });
  });

  it('reports anonymous sessions as logged out', async () => {
    const { fetchImpl } = fakeWiki(() => ({
      body: { query: { userinfo: { id: 0, name: '1.2.3.4', anon: '' } } },
    }));
    await expect(createMwClient('prod', {}, fetchImpl).userInfo()).resolves.toBeNull();
  });

  it('writes with csrf token, assert=user and baserevid', async () => {
    const { calls, fetchImpl } = fakeWiki((params) =>
      params.get('meta') === 'tokens'
        ? { body: { query: { tokens: { csrftoken: 'CSRF+\\' } } } }
        : { body: { pageinfo: { lastrevid: 200 } } }
    );
    const client = createMwClient('prod', { wiki_session: 's' }, fetchImpl);

    const claim = { mainsnak: { snaktype: 'value', property: 'P7', datatype: 'string' }, type: 'statement', rank: 'normal', id: 'Q11192$x' };
    await expect(client.setClaim(claim, 196637, 'sta-doc: test')).resolves.toBe(200);

    const write = calls[1];
    expect(write.method).toBe('POST');
    expect(write.cookie).toBe('wiki_session=s');
    expect(Object.fromEntries(write.params)).toMatchObject({
      action: 'wbsetclaim',
      token: 'CSRF+\\',
      assert: 'user',
      baserevid: '196637',
      summary: 'sta-doc: test',
      format: 'json',
    });
    expect(JSON.parse(write.params.get('claim') ?? '')).toEqual(claim);
  });

  it('refuses to write without a session (anonymous csrf token)', async () => {
    const { fetchImpl } = fakeWiki(() => ({ body: { query: { tokens: { csrftoken: '+\\' } } } }));
    await expect(
      createMwClient('prod', {}, fetchImpl).editEntity('Q11192', [], 1, 's')
    ).rejects.toMatchObject({ status: 401 });
  });

  it('retries once on badtoken', async () => {
    let writes = 0;
    const { fetchImpl } = fakeWiki((params) => {
      if (params.get('meta') === 'tokens') {
        return { body: { query: { tokens: { csrftoken: 'T' } } } };
      }
      writes++;
      return writes === 1
        ? { body: { error: { code: 'badtoken', info: 'Invalid CSRF token.' } } }
        : { body: { entity: { lastrevid: 201 } } };
    });
    await expect(
      createMwClient('prod', { s: '1' }, fetchImpl).editEntity('Q11192', [], 200, 's')
    ).resolves.toBe(201);
    expect(writes).toBe(2);
  });

  it.each([
    ['editconflict', 409],
    ['assertuserfailed', 401],
    ['permissiondenied', 403],
    ['modification-failed', 502],
  ])('maps API error %s to HTTP %i', async (code, status) => {
    const { fetchImpl } = fakeWiki((params) =>
      params.get('meta') === 'tokens'
        ? { body: { query: { tokens: { csrftoken: 'T' } } } }
        : { body: { error: { code, info: code } } }
    );
    const error = (await createMwClient('prod', { s: '1' }, fetchImpl)
      .editEntity('Q11192', [], 1, 's')
      .then(
        () => undefined,
        (caught: unknown) => caught
      )) as MwApiError;
    expect(error).toBeInstanceOf(MwApiError);
    expect(error.status).toBe(status);
  });
});
