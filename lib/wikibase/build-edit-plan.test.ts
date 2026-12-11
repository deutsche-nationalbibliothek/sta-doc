import { describe, expect, it } from '@jest/globals';
import { group, loadQ11192, move } from '../../__tests__/fixtures/wikibase/q11192';
import {
  buildEditPlan,
  editEntityClaims,
  summarizeEditPlan,
  validateEditPlan,
} from './build-edit-plan';
import type { ParsedStatement } from '@/types/parsed/wikibase';

const mainValue = (claim: { mainsnak: { datavalue?: { value: unknown } } }) => {
  const value = claim.mainsnak.datavalue?.value;
  return typeof value === 'string' ? value : (value as { id: string }).id;
};

describe('buildEditPlan on Q11192', () => {
  it('is empty without changes', () => {
    const { loaded, dataSource } = loadQ11192();
    const plan = buildEditPlan({ loaded, dataSource });
    expect(plan.operationCount).toBe(0);
    expect(plan.errors).toEqual([]);
    expect(plan.baseRevId).toBe(196637);
  });

  it('content change in two claims -> two wbsetclaim operations, GUIDs kept, no rewrite', () => {
    const { loaded, dataSource } = loadQ11192();
    const p7 = group(dataSource, 'P7').statements[0];
    p7.value = 'Test GND-Umsetzung mit Beispiel (geändert)';
    group(dataSource, 'P2').statements[0].value = 'Q2';

    const plan = buildEditPlan({ loaded, dataSource });

    expect(plan.setClaims.map((operation) => operation.claim.id)).toEqual([
      loaded.entity.claims.P2[0].id,
      loaded.entity.claims.P7[0].id,
    ]);
    expect(plan.tailRewrites).toEqual([]);
    expect(plan.operationCount).toBe(2);
    const p7Claim = plan.setClaims[1].claim;
    expect(mainValue(p7Claim)).toBe('Test GND-Umsetzung mit Beispiel (geändert)');
    expect(p7Claim['qualifiers-order']).toEqual(['P693', 'P11']);
    expect(mainValue(plan.setClaims[0].claim)).toBe('Q2');
  });

  it('qualifier value change -> wbsetclaim of the owning claim', () => {
    const { loaded, dataSource } = loadQ11192();
    group(dataSource, 'P7').statements[0].qualifiers[0].value = 'Q12049';
    const plan = buildEditPlan({ loaded, dataSource });
    expect(plan.setClaims).toHaveLength(1);
    expect(plan.setClaims[0].claim.qualifiers?.P693[0].datavalue?.value).toMatchObject({
      id: 'Q12049',
    });
  });

  it('qualifier reorder only -> tail rewrite from that claim (wbsetclaim would be a no-op)', () => {
    const { loaded, dataSource } = loadQ11192();
    move(group(dataSource, 'P7').statements[0].qualifiers, 1, 0);
    const plan = buildEditPlan({ loaded, dataSource });
    expect(plan.setClaims).toEqual([]);
    expect(plan.tailRewrites).toHaveLength(1);
    const [rewrite] = plan.tailRewrites;
    expect(rewrite.propertyId).toBe('P7');
    expect(rewrite.fromIndex).toBe(0);
    expect(rewrite.removeIds).toEqual(loaded.entity.claims.P7.map((claim) => claim.id));
    expect(rewrite.claims[0]['qualifiers-order']).toEqual(['P11', 'P693']);
    expect(rewrite.claims.every((claim) => claim.id === undefined)).toBe(true);
  });

  it('qualifier reorder together with a value change -> wbsetclaim, GUID kept', () => {
    const { loaded, dataSource } = loadQ11192();
    const statement = group(dataSource, 'P7').statements[0];
    move(statement.qualifiers, 1, 0);
    statement.value = 'Test GND-Umsetzung mit Beispiel (geändert)';
    const plan = buildEditPlan({ loaded, dataSource });
    expect(plan.tailRewrites).toEqual([]);
    expect(plan.setClaims).toHaveLength(1);
    expect(plan.setClaims[0].claim.id).toBe(loaded.entity.claims.P7[0].id);
    expect(plan.setClaims[0].claim['qualifiers-order']).toEqual(['P11', 'P693']);
  });

  it('moving P693 #4 to #1 rewrites the whole group from position 1', () => {
    const { loaded, dataSource } = loadQ11192();
    const statements = group(dataSource, 'P693').statements;
    const originalIds = loaded.entity.claims.P693.map((claim) => claim.id);
    const originalValues = loaded.entity.claims.P693.map(mainValue);
    move(statements, 3, 0);

    const plan = buildEditPlan({ loaded, dataSource });

    expect(plan.setClaims).toEqual([]);
    expect(plan.tailRewrites).toHaveLength(1);
    const [rewrite] = plan.tailRewrites;
    expect(rewrite.fromIndex).toBe(0);
    expect(rewrite.removeIds).toEqual([3, 0, 1, 2, 4, 5].map((index) => originalIds[index]));
    expect(rewrite.claims.map(mainValue)).toEqual(
      [3, 0, 1, 2, 4, 5].map((index) => originalValues[index])
    );
    expect(rewrite.claims.every((claim) => claim.id === undefined)).toBe(true);
  });

  it('swapping the last two P693 claims rewrites only the tail', () => {
    const { loaded, dataSource } = loadQ11192();
    move(group(dataSource, 'P693').statements, 5, 4);
    const originalIds = loaded.entity.claims.P693.map((claim) => claim.id);

    const plan = buildEditPlan({ loaded, dataSource });

    expect(plan.tailRewrites[0].fromIndex).toBe(4);
    expect(plan.tailRewrites[0].removeIds).toEqual([originalIds[5], originalIds[4]]);
    expect(summarizeEditPlan(plan).rewrites).toEqual([
      { propertyId: 'P693', fromPosition: 5, claimCount: 2 },
    ]);
  });

  it('combined content change + reorder: claims inside the tail are not written twice', () => {
    const { loaded, dataSource } = loadQ11192();
    const statements = group(dataSource, 'P693').statements;
    statements[1].value = 'Q2';
    statements[5].value = 'Q3';
    move(statements, 5, 4);
    group(dataSource, 'P7').statements[0].value = 'Neu';

    const plan = buildEditPlan({ loaded, dataSource });

    expect(plan.setClaims.map((operation) => operation.claim.id)).toEqual([
      loaded.entity.claims.P693[1].id,
      loaded.entity.claims.P7[0].id,
    ]);
    expect(plan.tailRewrites[0].claims.map(mainValue)).toEqual([
      'Q3',
      mainValue(loaded.entity.claims.P693[4]),
    ]);
  });

  it('deleting a claim removes it without rewriting the group', () => {
    const { loaded, dataSource } = loadQ11192();
    const removedId = loaded.entity.claims.P693[2].id;
    const plan = buildEditPlan({
      loaded,
      dataSource,
      deletedStatementIds: [removedId],
    });
    expect(plan.removeClaimIds).toEqual([removedId]);
    expect(plan.tailRewrites).toEqual([]);
  });

  const newStatement = (value: string): ParsedStatement => ({
    key: 'new-1',
    statementId: 'new-1',
    propertyId: 'P693',
    snaktype: 'value',
    value,
    datatype: '',
    type: 'statement',
    qualifiers: [],
  });

  it('a new claim at the end is created without a rewrite', () => {
    const { loaded, dataSource } = loadQ11192();
    group(dataSource, 'P693').statements.push(newStatement('Q1'));
    const plan = buildEditPlan({ loaded, dataSource });
    expect(plan.createClaims).toHaveLength(1);
    expect(plan.createClaims[0].claim.mainsnak.datatype).toBe('wikibase-item');
    expect(plan.tailRewrites).toEqual([]);
  });

  it('a new claim moved to the front becomes part of the tail rewrite', () => {
    const { loaded, dataSource } = loadQ11192();
    group(dataSource, 'P693').statements.unshift(newStatement('Q1'));
    const plan = buildEditPlan({ loaded, dataSource });
    expect(plan.createClaims).toEqual([]);
    expect(plan.tailRewrites[0].fromIndex).toBe(0);
    expect(plan.tailRewrites[0].claims).toHaveLength(7);
    expect(plan.tailRewrites[0].removeIds).toHaveLength(6);
  });

  it('invalid values are reported as errors and not written', () => {
    const { loaded, dataSource } = loadQ11192();
    group(dataSource, 'P2').statements[0].value = 'not-an-item';
    const plan = buildEditPlan({ loaded, dataSource });
    expect(plan.setClaims).toEqual([]);
    expect(plan.errors).toEqual([
      expect.objectContaining({ propertyId: 'P2', message: expect.stringMatching(/valid item id/) }),
    ]);
    expect(validateEditPlan(plan)).toBe('plan contains errors');
  });

  it('wbeditentity payload sends additions before removals', () => {
    const { loaded, dataSource } = loadQ11192();
    move(group(dataSource, 'P693').statements, 5, 4);
    const plan = buildEditPlan({
      loaded,
      dataSource,
      deletedStatementIds: [loaded.entity.claims.P2[0].id],
    });
    const claims = editEntityClaims(plan);
    expect(claims.map((claim) => ('remove' in claim ? 'remove' : 'add'))).toEqual([
      'add',
      'add',
      'remove',
      'remove',
      'remove',
    ]);
  });
});

describe('validateEditPlan', () => {
  it('accepts a built plan', () => {
    const { loaded, dataSource } = loadQ11192();
    move(group(dataSource, 'P693').statements, 5, 4);
    group(dataSource, 'P7').statements[0].value = 'Neu';
    expect(validateEditPlan(buildEditPlan({ loaded, dataSource }))).toBeNull();
  });

  it('rejects claim ids of other entities', () => {
    const { loaded, dataSource } = loadQ11192();
    const plan = buildEditPlan({ loaded, dataSource });
    plan.removeClaimIds.push('Q1$abc');
    expect(validateEditPlan(plan)).toBe('foreign claim id in removal');
  });

  it('rejects claims whose property does not match', () => {
    const { loaded, dataSource } = loadQ11192();
    group(dataSource, 'P7').statements[0].value = 'Neu';
    const plan = buildEditPlan({ loaded, dataSource });
    plan.setClaims[0].propertyId = 'P2';
    expect(validateEditPlan(plan)).toBe('invalid claim for P2');
  });
});
