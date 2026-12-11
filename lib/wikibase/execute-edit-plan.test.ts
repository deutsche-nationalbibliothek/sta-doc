import { describe, expect, it, jest } from '@jest/globals';
import { group, loadQ11192, move } from '../../__tests__/fixtures/wikibase/q11192';
import { buildEditPlan } from './build-edit-plan';
import { executeEditPlan, PartialWriteError } from './execute-edit-plan';
import { MwApiError, type MwClient } from './mw-client';

const fakeClient = (currentRevId: number) => {
  let revId = currentRevId;
  return {
    getEntity: jest.fn<MwClient['getEntity']>(() =>
      Promise.resolve({ lastrevid: currentRevId, claims: {} })
    ),
    setClaim: jest.fn<MwClient['setClaim']>((_claim, baseRevId) => {
      expect(baseRevId).toBe(revId);
      return Promise.resolve(++revId);
    }),
    editEntity: jest.fn<MwClient['editEntity']>((_id, _claims, baseRevId) => {
      expect(baseRevId).toBe(revId);
      return Promise.resolve(++revId);
    }),
  };
};

const combinedPlan = () => {
  const { loaded, dataSource } = loadQ11192();
  group(dataSource, 'P7').statements[0].value = 'A';
  group(dataSource, 'P2').statements[0].value = 'Q2';
  move(group(dataSource, 'P693').statements, 5, 4);
  return buildEditPlan({ loaded, dataSource });
};

describe('executeEditPlan', () => {
  it('chains baserevid: wbsetclaim per changed claim, then one wbeditentity', async () => {
    const client = fakeClient(196637);
    const result = await executeEditPlan(client as unknown as MwClient, combinedPlan());

    expect(client.setClaim).toHaveBeenCalledTimes(2);
    expect(client.editEntity).toHaveBeenCalledTimes(1);
    expect(client.editEntity.mock.calls[0][3]).toBe(
      'sta-doc: reorder P693 from #5 (2 claims rewritten)'
    );
    expect(result).toEqual({
      entityId: 'Q11192',
      fromRevId: 196637,
      toRevId: 196640,
      operations: [
        expect.objectContaining({ action: 'wbsetclaim', revId: 196638 }),
        expect.objectContaining({ action: 'wbsetclaim', revId: 196639 }),
        expect.objectContaining({ action: 'wbeditentity', revId: 196640 }),
      ],
    });
  });

  it('writes nothing when the entity changed since loading', async () => {
    const client = fakeClient(196700);
    await expect(
      executeEditPlan(client as unknown as MwClient, combinedPlan())
    ).rejects.toMatchObject({ status: 409, code: 'editconflict' });
    expect(client.setClaim).not.toHaveBeenCalled();
    expect(client.editEntity).not.toHaveBeenCalled();
  });

  it('reports already saved operations when a later write fails', async () => {
    const client = fakeClient(196637);
    client.editEntity.mockRejectedValueOnce(
      new MwApiError('modification-failed', 'boom', 502)
    );
    const error = (await executeEditPlan(
      client as unknown as MwClient,
      combinedPlan()
    ).then(
      () => undefined,
      (caught: unknown) => caught
    )) as PartialWriteError;
    expect(error).toBeInstanceOf(PartialWriteError);
    expect(error.completed).toHaveLength(2);
    expect(error.message).toMatch(/2 operation\(s\) were already saved, last r196639/);
  });
});
