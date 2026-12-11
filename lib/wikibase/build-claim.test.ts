import { describe, expect, it } from '@jest/globals';
import { group, loadQ11192, move } from '../../__tests__/fixtures/wikibase/q11192';
import { buildClaim, claimFingerprint } from './build-claim';
import type { Statement } from '@/types/raw/wikibase';

const p7 = () => {
  const { loaded, dataSource } = loadQ11192();
  const statement = group(dataSource, 'P7').statements[0];
  const raw = loaded.entity.claims.P7[0];
  return { statement, raw };
};

describe('parseWikibaseResponse qualifier order', () => {
  it('follows qualifiers-order of the raw claim', () => {
    const { statement, raw } = p7();
    expect(raw['qualifiers-order']).toEqual(['P693', 'P11']);
    expect(statement.qualifiers.map((qualifier) => qualifier.propertyId)).toEqual([
      'P693',
      'P11',
    ]);
    expect(statement.rank).toBe('normal');
  });
});

describe('buildClaim', () => {
  it('reproduces an unchanged claim (same fingerprint, hashes dropped)', () => {
    const { statement, raw } = p7();
    const claim = buildClaim({ statement, raw, keepId: true });
    expect(claim.id).toBe(raw.id);
    expect(claim.mainsnak.hash).toBeUndefined();
    expect(claimFingerprint(claim)).toBe(claimFingerprint(raw));
  });

  it('replaces only the main value and keeps qualifiers and rank', () => {
    const { statement, raw } = p7();
    const claim = buildClaim({
      statement: { ...statement, value: 'Geänderter Text' },
      raw,
      keepId: true,
    });
    expect(claim.mainsnak.datavalue).toEqual({
      type: 'string',
      value: 'Geänderter Text',
    });
    expect(claim['qualifiers-order']).toEqual(['P693', 'P11']);
    expect(claim.qualifiers?.P11[0].datavalue).toEqual(
      raw.qualifiers?.P11[0].datavalue
    );
    expect(claim.rank).toBe('normal');
  });

  it('writes the new qualifier order', () => {
    const { statement, raw } = p7();
    const qualifiers = [...statement.qualifiers];
    move(qualifiers, 1, 0);
    const claim = buildClaim({ statement: { ...statement, qualifiers }, raw, keepId: true });
    expect(claim['qualifiers-order']).toEqual(['P11', 'P693']);
    expect(claimFingerprint(claim)).not.toBe(claimFingerprint(raw));
  });

  it('drops deleted qualifiers', () => {
    const { statement, raw } = p7();
    const claim = buildClaim({
      statement,
      raw,
      keepId: true,
      deletedQualifierIds: [statement.qualifiers[1].id],
    });
    expect(claim['qualifiers-order']).toEqual(['P693']);
    expect(claim.qualifiers?.P11).toBeUndefined();
  });

  it('serializes changed qualifier values', () => {
    const { statement, raw } = p7();
    const qualifiers = statement.qualifiers.map((qualifier, index) =>
      index === 0 ? { ...qualifier, value: 'Q12049' } : qualifier
    );
    const claim = buildClaim({ statement: { ...statement, qualifiers }, raw, keepId: true });
    expect(claim.qualifiers?.P693[0].datavalue).toEqual({
      type: 'wikibase-entityid',
      value: { 'entity-type': 'item', 'numeric-id': 12049, id: 'Q12049' },
    });
  });

  it('keeps references and omits the id for recreated claims', () => {
    const { statement, raw } = p7();
    const withReference: Statement = {
      ...raw,
      references: [
        {
          hash: 'abc',
          snaks: { P2: [{ ...raw.mainsnak, property: 'P2', hash: 'def' }] },
          'snaks-order': ['P2'],
        },
      ],
    };
    const claim = buildClaim({ statement, raw: withReference, keepId: false });
    expect(claim.id).toBeUndefined();
    expect(claim.references).toEqual([
      {
        'snaks-order': ['P2'],
        snaks: { P2: [{ snaktype: 'value', property: 'P2', datavalue: raw.mainsnak.datavalue, datatype: 'string' }] },
      },
    ]);
  });

  it('uses the fallback datatype for new statements', () => {
    const claim = buildClaim({
      statement: {
        key: 'new-1',
        statementId: 'new-1',
        propertyId: 'P693',
        snaktype: 'value',
        value: 'Q1',
        datatype: '',
        type: 'statement',
        qualifiers: [],
      },
      fallbackDatatype: 'wikibase-item',
      keepId: true,
    });
    expect(claim.id).toBeUndefined();
    expect(claim.mainsnak).toEqual({
      snaktype: 'value',
      property: 'P693',
      datatype: 'wikibase-item',
      datavalue: {
        type: 'wikibase-entityid',
        value: { 'entity-type': 'item', 'numeric-id': 1, id: 'Q1' },
      },
    });
  });
});
