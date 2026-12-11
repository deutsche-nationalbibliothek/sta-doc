import type { Statement, WikibaseInstance } from '@/types/raw/wikibase';
import { stripReferenceHashes, stripSnakHash, type ClaimJson } from './build-claim';
import type { EditPlan } from './build-edit-plan';
import type { StringStatementRow } from './string-search-types';

/**
 * Replaces every occurrence of `search` (literal, case-sensitive); an empty replacement
 * cuts it out. Leading/trailing whitespace is dropped because Wikibase trims string values.
 */
export const applyReplace = (value: string, search: string, replacement: string) =>
  search ? value.split(search).join(replacement).trim() : value;

export type ReplacePreviewRow = StringStatementRow & {
  newValue: string;
  /** Set when the row cannot be written, e.g. the result would be empty. */
  error?: 'empty';
  unchanged: boolean;
};

export const previewReplace = (
  rows: StringStatementRow[],
  search: string,
  replacement: string
): ReplacePreviewRow[] =>
  rows.map((row) => {
    const newValue = applyReplace(row.value, search, replacement);
    return {
      ...row,
      newValue,
      unchanged: newValue === row.value,
      ...(newValue === '' ? { error: 'empty' as const } : {}),
    };
  });

export const isWritableRow = (row: ReplacePreviewRow) => !row.error && !row.unchanged;

/** The raw claim with only the main string value replaced; GUID, rank, qualifiers and references are kept. */
export const replaceMainStringClaim = (
  raw: Statement,
  newValue: string
): ClaimJson & { id: string } => {
  const claim: ClaimJson & { id: string } = {
    id: raw.id,
    type: raw.type || 'statement',
    rank: raw.rank,
    mainsnak: {
      ...stripSnakHash(raw.mainsnak),
      datavalue: { type: 'string', value: newValue },
    },
  };
  if (raw.qualifiers && Object.keys(raw.qualifiers).length > 0) {
    claim.qualifiers = Object.fromEntries(
      Object.entries(raw.qualifiers).map(([propertyId, snaks]) => [
        propertyId,
        snaks.map(stripSnakHash),
      ])
    );
    claim['qualifiers-order'] = raw['qualifiers-order'] ?? Object.keys(raw.qualifiers);
  }
  if (raw.references?.length) {
    claim.references = raw.references.map(stripReferenceHashes);
  }
  return claim;
};

/**
 * One wbsetclaim-only plan per entity, in the order the entities first appear.
 * Rows that cannot be written (empty result) or do not change are left out.
 */
export const buildReplacePlans = (
  rows: ReplacePreviewRow[],
  instance: WikibaseInstance
): EditPlan[] => {
  const plans = new Map<string, EditPlan>();
  for (const row of rows) {
    if (!isWritableRow(row)) continue;
    const plan =
      plans.get(row.entityId) ??
      ({
        entityId: row.entityId,
        instance,
        baseRevId: row.lastrevid,
        setClaims: [],
        tailRewrites: [],
        removeClaimIds: [],
        createClaims: [],
        errors: [],
        operationCount: 0,
      } satisfies EditPlan);
    plan.setClaims.push({
      propertyId: row.propertyId,
      claim: replaceMainStringClaim(row.raw, row.newValue),
    });
    plan.operationCount = plan.setClaims.length;
    plans.set(row.entityId, plan);
  }
  return [...plans.values()];
};
