import type { ParsedStatementGroup } from '@/types/parsed/wikibase';
import type {
  Statement,
  WikibaseEntity,
  WikibaseInstance,
} from '@/types/raw/wikibase';
import {
  buildClaim,
  claimFingerprint,
  isQualifierOrderOnlyChange,
  type ClaimJson,
} from './build-claim';

export type LoadedWikibaseEntity = {
  entityId: string;
  instance: WikibaseInstance;
  entity: WikibaseEntity;
};

/** Content change of an existing claim, written with wbsetclaim (GUID kept). */
export type SetClaimOperation = {
  propertyId: string;
  claim: ClaimJson & { id: string };
};

/**
 * Reorder within one property: Wikibase appends new claims at the end of the property,
 * so every claim from the first moved position on is removed and recreated in the new order.
 */
export type TailRewriteOperation = {
  propertyId: string;
  /** 0-based position of the first claim whose order changed. */
  fromIndex: number;
  removeIds: string[];
  claims: ClaimJson[];
};

export type CreateClaimOperation = {
  propertyId: string;
  claim: ClaimJson;
};

export type EditPlanError = {
  propertyId: string;
  statementId: string;
  message: string;
};

export type EditPlan = {
  entityId: string;
  instance: WikibaseInstance;
  baseRevId: number;
  setClaims: SetClaimOperation[];
  tailRewrites: TailRewriteOperation[];
  removeClaimIds: string[];
  createClaims: CreateClaimOperation[];
  errors: EditPlanError[];
  operationCount: number;
};

export type BuildEditPlanInput = {
  loaded: LoadedWikibaseEntity;
  dataSource: ParsedStatementGroup[];
  deletedStatementIds?: string[];
  deletedQualifierIds?: string[];
};

const firstDifference = (current: string[], expected: string[]) => {
  const length = Math.max(current.length, expected.length);
  for (let index = 0; index < length; index++) {
    if (current[index] !== expected[index]) return index;
  }
  return -1;
};

/**
 * Derives the Wikibase write operations by comparing the editor state with the loaded
 * raw entity, so every kind of edit (value, qualifier, qualifier order, statement order)
 * is detected, not only the ones the editor tracks explicitly.
 */
export const buildEditPlan = ({
  loaded,
  dataSource,
  deletedStatementIds = [],
  deletedQualifierIds = [],
}: BuildEditPlanInput): EditPlan => {
  const plan: EditPlan = {
    entityId: loaded.entityId,
    instance: loaded.instance,
    baseRevId: loaded.entity.lastrevid ?? 0,
    setClaims: [],
    tailRewrites: [],
    removeClaimIds: [],
    createClaims: [],
    errors: [],
    operationCount: 0,
  };

  for (const group of dataSource) {
    const { propertyId } = group;
    const rawStatements: Statement[] = loaded.entity.claims[propertyId] ?? [];
    const rawById = new Map(rawStatements.map((raw) => [raw.id, raw]));
    const fallbackDatatype = rawStatements[0]?.mainsnak.datatype;

    const current = group.statements.filter(
      (statement) => !deletedStatementIds.includes(statement.statementId)
    );
    const currentIds = current.map((statement) => statement.statementId);

    const removedIds = rawStatements
      .map((raw) => raw.id)
      .filter((id) => !currentIds.includes(id));
    plan.removeClaimIds.push(...removedIds);

    // Order Wikibase ends up with without a rewrite: surviving claims, then created ones.
    const survivingIds = rawStatements
      .map((raw) => raw.id)
      .filter((id) => !removedIds.includes(id));
    const newIds = currentIds.filter((id) => !rawById.has(id));
    const difference = firstDifference(currentIds, [...survivingIds, ...newIds]);
    const orderOnlyIndex = current.findIndex((statement) => {
      const raw = rawById.get(statement.statementId);
      if (!raw) return false;
      try {
        const claim = buildClaim({
          statement,
          raw,
          fallbackDatatype,
          deletedQualifierIds,
          keepId: true,
        });
        return isQualifierOrderOnlyChange(claim, raw);
      } catch {
        return false;
      }
    });
    const rewriteFrom = Math.min(
      ...[
        difference !== -1 && difference < survivingIds.length ? difference : Infinity,
        orderOnlyIndex !== -1 ? orderOnlyIndex : Infinity,
      ]
    );

    const tail: TailRewriteOperation | null =
      rewriteFrom === Infinity
        ? null
        : { propertyId, fromIndex: rewriteFrom, removeIds: [], claims: [] };

    current.forEach((statement, index) => {
      const raw = rawById.get(statement.statementId);
      const inTail = tail !== null && index >= rewriteFrom;
      try {
        const claim = buildClaim({
          statement,
          raw,
          fallbackDatatype,
          deletedQualifierIds,
          keepId: !inTail,
        });

        if (inTail) {
          if (raw) tail.removeIds.push(raw.id);
          tail.claims.push(claim);
        } else if (!raw) {
          plan.createClaims.push({ propertyId, claim });
        } else if (claimFingerprint(claim) !== claimFingerprint(raw)) {
          plan.setClaims.push({
            propertyId,
            claim: claim as ClaimJson & { id: string },
          });
        }
      } catch (error) {
        plan.errors.push({
          propertyId,
          statementId: statement.statementId,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    });

    if (tail) {
      plan.tailRewrites.push(tail);
    }
  }

  plan.operationCount =
    plan.setClaims.length +
    plan.tailRewrites.length +
    plan.removeClaimIds.length +
    plan.createClaims.length;

  return plan;
};

/**
 * Claim list for the single atomic wbeditentity call. Additions come before removals:
 * Wikibase appends a new claim to the end of its property group, and a group that has
 * been emptied first would otherwise move to the end of the entity.
 */
export const editEntityClaims = (plan: EditPlan) => [
  ...plan.tailRewrites.flatMap((rewrite) => rewrite.claims),
  ...plan.createClaims.map((operation) => operation.claim),
  ...[
    ...plan.tailRewrites.flatMap((rewrite) => rewrite.removeIds),
    ...plan.removeClaimIds,
  ].map((id) => ({ id, remove: '' })),
];

export type EditPlanSummary = {
  changedClaims: { propertyId: string; claimId: string }[];
  rewrites: { propertyId: string; fromPosition: number; claimCount: number }[];
  removedCount: number;
  createdCount: number;
};

export const summarizeEditPlan = (plan: EditPlan): EditPlanSummary => ({
  changedClaims: plan.setClaims.map(({ propertyId, claim }) => ({
    propertyId,
    claimId: claim.id,
  })),
  rewrites: plan.tailRewrites.map((rewrite) => ({
    propertyId: rewrite.propertyId,
    fromPosition: rewrite.fromIndex + 1,
    claimCount: rewrite.claims.length,
  })),
  removedCount: plan.removeClaimIds.length,
  createdCount: plan.createClaims.length,
});

/** Edit summary stored in the Wikibase revision history. */
export const editEntitySummary = (plan: EditPlan) =>
  [
    ...plan.tailRewrites.map(
      (rewrite) =>
        `reorder ${rewrite.propertyId} from #${rewrite.fromIndex + 1} (${rewrite.claims.length} claims rewritten)`
    ),
    plan.createClaims.length ? `create ${plan.createClaims.length} claims` : '',
    plan.removeClaimIds.length ? `remove ${plan.removeClaimIds.length} claims` : '',
  ]
    .filter(Boolean)
    .join('; ');

const PROPERTY_ID = /^P\d+$/;

/** Structural checks for a plan received over the wire; returns an error message or null. */
export const validateEditPlan = (plan: unknown): string | null => {
  if (!plan || typeof plan !== 'object') return 'plan missing';
  const candidate = plan as Partial<EditPlan>;
  const entityId = candidate.entityId;
  if (typeof entityId !== 'string' || !/^[QP]\d+$/.test(entityId)) {
    return 'invalid entityId';
  }
  if (typeof candidate.baseRevId !== 'number' || candidate.baseRevId <= 0) {
    return 'invalid baseRevId';
  }
  if (
    !Array.isArray(candidate.setClaims) ||
    !Array.isArray(candidate.tailRewrites) ||
    !Array.isArray(candidate.removeClaimIds) ||
    !Array.isArray(candidate.createClaims)
  ) {
    return 'plan operations missing';
  }
  if (candidate.errors?.length) return 'plan contains errors';

  const ownsClaim = (id: unknown) =>
    typeof id === 'string' && id.startsWith(`${entityId}$`);
  const validClaim = (claim: ClaimJson | undefined, propertyId: string) =>
    !!claim &&
    PROPERTY_ID.test(propertyId) &&
    claim.mainsnak?.property === propertyId;

  for (const { propertyId, claim } of candidate.setClaims) {
    if (!validClaim(claim, propertyId) || !ownsClaim(claim.id)) {
      return `invalid claim for ${propertyId}`;
    }
  }
  for (const rewrite of candidate.tailRewrites) {
    if (!rewrite.removeIds.every(ownsClaim)) return 'foreign claim id in rewrite';
    if (!rewrite.claims.every((claim) => validClaim(claim, rewrite.propertyId) && !claim.id)) {
      return `invalid rewrite claim for ${rewrite.propertyId}`;
    }
  }
  for (const { propertyId, claim } of candidate.createClaims) {
    if (!validClaim(claim, propertyId) || claim.id) {
      return `invalid new claim for ${propertyId}`;
    }
  }
  if (!candidate.removeClaimIds.every(ownsClaim)) return 'foreign claim id in removal';
  return null;
};

export const hasEditEntityOperations = (plan: EditPlan) =>
  plan.removeClaimIds.length > 0 ||
  plan.tailRewrites.length > 0 ||
  plan.createClaims.length > 0;
