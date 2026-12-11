import {
  editEntityClaims,
  editEntitySummary,
  hasEditEntityOperations,
  type EditPlan,
} from './build-edit-plan';
import { MwApiError, type MwClient } from './mw-client';

export type ExecutedOperation = {
  action: 'wbsetclaim' | 'wbeditentity';
  revId: number;
  summary: string;
};

export type ExecuteResult = {
  entityId: string;
  fromRevId: number;
  toRevId: number;
  operations: ExecutedOperation[];
};

const SUMMARY_PREFIX = 'sta-doc:';

/** A write failed after earlier operations of the same plan were already saved. */
export class PartialWriteError extends MwApiError {
  constructor(
    cause: MwApiError,
    public completed: ExecutedOperation[]
  ) {
    super(
      cause.code,
      `${cause.message} (${completed.length} operation(s) were already saved, last r${completed[completed.length - 1].revId})`,
      cause.status
    );
    this.name = 'PartialWriteError';
  }
}

/**
 * Writes a plan: refuses to start when the entity changed since it was loaded, then
 * applies content changes claim by claim (wbsetclaim, GUIDs kept) and finally all
 * reorders/creations/removals in one atomic wbeditentity call. Every call carries the
 * previous revision as `baserevid`, so concurrent edits surface as conflicts.
 */
export const executeEditPlan = async (
  client: MwClient,
  plan: EditPlan
): Promise<ExecuteResult> => {
  const current = await client.getEntity(plan.entityId);
  if (current.lastrevid !== plan.baseRevId) {
    throw new MwApiError(
      'editconflict',
      `${plan.entityId} changed since it was loaded (loaded r${plan.baseRevId}, now r${current.lastrevid}). Reload the entity.`,
      409
    );
  }

  const operations: ExecutedOperation[] = [];
  let revId = plan.baseRevId;

  try {
    for (const { propertyId, claim } of plan.setClaims) {
      const summary = `${SUMMARY_PREFIX} update ${propertyId} claim`;
      revId = await client.setClaim(claim, revId, summary);
      operations.push({ action: 'wbsetclaim', revId, summary });
    }

    if (hasEditEntityOperations(plan)) {
      const summary = `${SUMMARY_PREFIX} ${editEntitySummary(plan)}`;
      revId = await client.editEntity(
        plan.entityId,
        editEntityClaims(plan),
        revId,
        summary
      );
      operations.push({ action: 'wbeditentity', revId, summary });
    }
  } catch (error) {
    if (operations.length > 0 && error instanceof MwApiError) {
      throw new PartialWriteError(error, operations);
    }
    throw error;
  }

  return {
    entityId: plan.entityId,
    fromRevId: plan.baseRevId,
    toRevId: revId,
    operations,
  };
};
