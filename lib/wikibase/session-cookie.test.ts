/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { decryptSession, encryptSession, sessionCookieName } from './session-cookie';

describe('wikibase session cookie', () => {
  const session = { username: 'Farmer', cookies: { wiki_session: 'abc', wikiUserID: '7' } };

  it('round-trips an encrypted session', () => {
    const value = encryptSession(session);
    expect(value).not.toContain('abc');
    expect(decryptSession(value)).toEqual(session);
  });

  it('rejects tampered or foreign values', () => {
    const value = encryptSession(session);
    const tampered = value.slice(0, -2) + (value.endsWith('A') ? 'BB' : 'AA');
    expect(decryptSession(tampered)).toBeNull();
    expect(decryptSession('garbage')).toBeNull();
    expect(decryptSession(undefined)).toBeNull();
  });

  it('uses one cookie per instance', () => {
    expect(sessionCookieName('prod')).toBe('wb_session_prod');
    expect(sessionCookieName('live')).toBe('wb_session_live');
  });
});
