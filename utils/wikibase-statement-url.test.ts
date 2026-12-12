import { describe, expect, it } from '@jest/globals';
import { isStaLiveUrl, wikibaseStatementUrl } from './wikibase-statement-url';

describe('wikibaseStatementUrl', () => {
  it('builds Item statement URLs with hash fragment', () => {
    expect(
      wikibaseStatementUrl(
        'Q42$abc-def',
        'https://edit.example.test'
      )
    ).toBe('https://edit.example.test/wiki/Item:Q42#Q42$abc-def');
  });

  it('uses Property namespace for property ids', () => {
    expect(
      wikibaseStatementUrl('P31$xyz', 'https://edit.example.test/')
    ).toBe('https://edit.example.test/wiki/Property:P31#P31$xyz');
  });
});

describe('isStaLiveUrl', () => {
  it('matches the live sta.dnb.de host', () => {
    expect(isStaLiveUrl('https://sta.dnb.de')).toBe(true);
    expect(isStaLiveUrl('http://sta.dnb.de/')).toBe(true);
    expect(isStaLiveUrl('sta.dnb.de')).toBe(true);
    expect(isStaLiveUrl('HTTPS://STA.DNB.DE')).toBe(true);
  });

  it('does not match editor, lab, local, or unset hosts', () => {
    expect(isStaLiveUrl('https://edit.sta.dnb.de')).toBe(false);
    expect(isStaLiveUrl('http://lab.sta.dnb.de')).toBe(false);
    expect(isStaLiveUrl('http://localhost:8080')).toBe(false);
    expect(isStaLiveUrl('')).toBe(false);

    const previous = process.env.NEXT_PUBLIC_URL;
    delete process.env.NEXT_PUBLIC_URL;
    expect(isStaLiveUrl(undefined)).toBe(false);
    if (previous === undefined) {
      delete process.env.NEXT_PUBLIC_URL;
    } else {
      process.env.NEXT_PUBLIC_URL = previous;
    }
  });
});
