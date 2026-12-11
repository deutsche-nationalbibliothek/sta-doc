import { describe, expect, it } from '@jest/globals';
import { loadQ11192 } from '../../__tests__/fixtures/wikibase/q11192';
import {
  applyReplace,
  buildReplacePlans,
  isWritableRow,
  previewReplace,
  replaceMainStringClaim,
} from './build-replace-plan';
import { validateEditPlan } from './build-edit-plan';
import { claimFingerprint } from './build-claim';
import type { StringStatementRow } from './string-search-types';
import type { Statement } from '@/types/raw/wikibase';

const stringRows = (): StringStatementRow[] => {
  const { loaded } = loadQ11192();
  return Object.values(loaded.entity.claims)
    .flat()
    .filter((claim) => claim.mainsnak.datatype === 'string')
    .map((raw) => ({
      entityId: 'Q11192',
      propertyId: raw.mainsnak.property,
      statementId: raw.id,
      value: raw.mainsnak.datavalue?.value as string,
      lastrevid: loaded.entity.lastrevid ?? 0,
      raw,
    }));
};

describe('applyReplace', () => {
  it('replaces every literal occurrence', () => {
    expect(applyReplace('a.b.a.b', 'a.', 'X')).toBe('Xb.Xb');
  });

  it('cuts the search string out when the replacement is empty', () => {
    expect(applyReplace('Test GND-Umsetzung mit Beispiel', ' mit Beispiel', '')).toBe(
      'Test GND-Umsetzung'
    );
  });

  it('trims like Wikibase does and leaves values without a match alone', () => {
    expect(applyReplace('Test GND', 'Test', '')).toBe('GND');
    expect(applyReplace('Nothing here', 'GND', 'X')).toBe('Nothing here');
  });
});

describe('replaceMainStringClaim', () => {
  it('only changes the main value and keeps id, rank, qualifiers and their order', () => {
    const raw = stringRows().find((row) => row.propertyId === 'P7')!.raw;
    const claim = replaceMainStringClaim(raw, 'Neu');

    expect(claim.id).toBe(raw.id);
    expect(claim.rank).toBe(raw.rank);
    expect(claim.mainsnak).toEqual({
      snaktype: 'value',
      property: 'P7',
      datatype: 'string',
      datavalue: { type: 'string', value: 'Neu' },
    });
    expect(claim['qualifiers-order']).toEqual(raw['qualifiers-order']);
    expect(Object.keys(claim.qualifiers!)).toEqual(Object.keys(raw.qualifiers!));
    expect(Object.values(claim.qualifiers!).flat().every((snak) => snak.hash === undefined)).toBe(
      true
    );

    const restored = replaceMainStringClaim(raw, raw.mainsnak.datavalue!.value as string);
    expect(claimFingerprint(restored)).toBe(claimFingerprint(raw));
  });

  it('keeps references without hashes', () => {
    const raw: Statement = {
      ...stringRows()[0].raw,
      references: [
        {
          hash: 'r1',
          'snaks-order': ['P1'],
          snaks: {
            P1: [
              {
                snaktype: 'value',
                property: 'P1',
                hash: 's1',
                datatype: 'string',
                datavalue: { type: 'string', value: 'Quelle' },
              },
            ],
          },
        },
      ],
    };
    expect(replaceMainStringClaim(raw, 'X').references).toEqual([
      {
        'snaks-order': ['P1'],
        snaks: {
          P1: [
            {
              snaktype: 'value',
              property: 'P1',
              datatype: 'string',
              datavalue: { type: 'string', value: 'Quelle' },
            },
          ],
        },
      },
    ]);
  });
});

describe('previewReplace / buildReplacePlans', () => {
  it('builds one valid wbsetclaim plan per entity for the changed rows', () => {
    const preview = previewReplace(stringRows(), 'GND-Umsetzung', 'GND-Konvertierung');
    expect(preview.filter(isWritableRow).map((row) => row.newValue)).toEqual([
      'Test GND-Konvertierung mit Beispiel',
      'Test GND-Konvertierung an Überschrift',
    ]);

    const plans = buildReplacePlans(preview, 'prod');
    expect(plans).toHaveLength(1);
    const [plan] = plans;
    expect(plan).toMatchObject({
      entityId: 'Q11192',
      instance: 'prod',
      baseRevId: 196637,
      operationCount: 2,
      tailRewrites: [],
      createClaims: [],
      removeClaimIds: [],
    });
    expect(plan.setClaims.map((operation) => operation.claim.id)).toEqual([
      'Q11192$4a7092c9-49ef-b2b6-1f50-b60ca0594fe5',
      'Q11192$ccfecf11-4207-facb-acb2-d2d69a05de30',
    ]);
    expect(validateEditPlan(plan)).toBeNull();
  });

  it('flags values that would become empty and never writes them', () => {
    const preview = previewReplace(stringRows(), 'SUM-GND-UMSETZUNG', '');
    const p643 = preview.find((row) => row.propertyId === 'P643')!;
    expect(p643).toMatchObject({ newValue: '', error: 'empty' });
    expect(isWritableRow(p643)).toBe(false);
    expect(buildReplacePlans(preview, 'prod')).toEqual([]);
  });

  it('groups rows of several entities into separate plans', () => {
    const rows = stringRows();
    const other = { ...rows[1], entityId: 'Q1', lastrevid: 5, raw: { ...rows[1].raw, id: 'Q1$x' } };
    const plans = buildReplacePlans(previewReplace([...rows, other], 'Test', 'Probe'), 'live');
    expect(plans.map((plan) => [plan.entityId, plan.baseRevId, plan.operationCount])).toEqual([
      ['Q11192', 196637, 3],
      ['Q1', 5, 1],
    ]);
    expect(plans.every((plan) => validateEditPlan(plan) === null)).toBe(true);
  });
});
