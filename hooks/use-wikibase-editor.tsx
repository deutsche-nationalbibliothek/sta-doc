import { ChangeEvent, useState } from 'react';

import type { DragEndEvent } from '@dnd-kit/core';
import { arrayMove } from '@dnd-kit/sortable';

import useTranslation from 'next-translate/useTranslation';

import type {
  ParsedStatement,
  ParsedStatementGroup,
  StatementChange,
  Qualifier,
  QualifierChange,
  IdLookup,
} from '@/types/parsed/wikibase';
import type { LoadedWikibaseEntity } from '@/lib/wikibase/build-edit-plan';

// Contains all state and handlers of the Wikibase editor. Called once in "WikibaseEditorProvider". Components read it via "useWikibaseEditorContext".

// Edits are not written back directly. They are tracked in "changed" and "deleted" so they can be reverted and sent to the backend in one go.
export default function useWikibaseEditor() {
  const { t } = useTranslation('wikibase');

  const [dataSource, setDataSource] = useState<ParsedStatementGroup[]>([]);
  const [idLookup, setIdLookup] = useState<IdLookup | null>(null);
  // Raw entity as loaded from Wikibase; baseline for building the update plan.
  const [loadedEntity, setLoadedEntity] =
    useState<LoadedWikibaseEntity | null>(null);

  // Statament states
  const [editingValueWithStatementId, setEditingValueWithStatementId] =
    useState<string | null>(null);
  const [currentEditingStatementValue, setCurrentEditingStatementValue] =
    useState('');
  const [originalEditingStatementValue, setOriginalEditingStatementValue] =
    useState('');
  const [deletedStatementIds, setDeletedStatementIds] = useState<string[]>([]);
  const [changedStatements, setChangedStatements] = useState<StatementChange[]>(
    []
  );
  const [newStatementIds, setNewStatementIds] = useState<string[]>([]);
  const [originalStatementOrder, setOriginalStatementOrder] = useState<
    Record<string, string[]>
  >({});
  const [reorderedStatementIds, setReorderedStatementIds] = useState<string[]>(
    []
  );

  // Qualifier states
  const [editingValueWithQualifierId, setEditingValueWithQualifierId] =
    useState<string | null>(null);
  const [currentEditingQualifierValue, setCurrentEditingQualifierValue] =
    useState('');
  const [originalEditingQualifierValue, setOriginalEditingQualifierValue] =
    useState('');
  const [deletedQualifierIds, setDeletedQualifierIds] = useState<string[]>([]);
  const [changedQualifiers, setChangedQualifiers] = useState<QualifierChange[]>(
    []
  );
  const [newQualifierIds, setNewQualifierIds] = useState<string[]>([]);
  const [originalQualifierOrder, setOriginalQualifierOrder] = useState<
    Record<string, string[]>
  >({});
  const [reorderedQualifierIds, setReorderedQualifierIds] = useState<string[]>(
    []
  );

  // Re-orders statements within one property group.
  const onDragEnd = (groupIndex: number, { active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;

    const group = dataSource[groupIndex];
    if (!group) return;

    const activeIndex = group.statements.findIndex(
      (statement) => statement.key === active.id
    );

    const overIndex = group.statements.findIndex(
      (statement) => statement.key === over.id
    );

    if (activeIndex === -1 || overIndex === -1) return;

    // Remember original order during first move
    const originalOrder =
      originalStatementOrder[group.propertyId] ??
      group.statements.map((statement) => statement.statementId);

    if (!originalStatementOrder[group.propertyId]) {
      setOriginalStatementOrder((previous) => ({
        ...previous,
        [group.propertyId]: originalOrder,
      }));
    }

    const reorderedStatements = arrayMove(
      group.statements,
      activeIndex,
      overIndex
    );

    // Compare current order with original order
    const currentOrder = reorderedStatements.map(
      (statement) => statement.statementId
    );

    const changedIds = currentOrder.filter(
      (id, index) => originalOrder[index] !== id
    );

    // Update markings within this group.
    const groupStatementIds = group.statements.map(
      (statement) => statement.statementId
    );

    setReorderedStatementIds((previous) => [
      ...previous.filter((id) => !groupStatementIds.includes(id)),
      ...changedIds,
    ]);

    // Existing behavior: update order.
    setDataSource((previous) =>
      previous.map((item, index) =>
        index === groupIndex
          ? { ...item, statements: reorderedStatements }
          : item
      )
    );
  };

  // Re-orders qualifiers within one statement (identified by its "key").
  const onQualifierDragEnd = (
    statementId: string,
    { active, over }: DragEndEvent
  ) => {
    if (!over || active.id === over.id) return;
    // NEU: Das Statement finden, zu dem die Qualifier gehören.
    const statement = dataSource
      .flatMap((group) => group.statements)
      .find((item) => item.key === statementId);

    if (!statement) return;

    const activeIndex = statement.qualifiers.findIndex(
      (qualifier) => qualifier.id === active.id
    );

    const overIndex = statement.qualifiers.findIndex(
      (qualifier) => qualifier.id === over.id
    );

    if (activeIndex === -1 || overIndex === -1) return;

    // Remember original order during first move
    const originalOrder =
      originalQualifierOrder[statementId] ??
      statement.qualifiers.map((qualifier) => qualifier.id);

    if (!originalQualifierOrder[statementId]) {
      setOriginalQualifierOrder((previous) => ({
        ...previous,
        [statementId]: originalOrder,
      }));
    }

    const reorderedQualifiers = arrayMove(
      statement.qualifiers,
      activeIndex,
      overIndex
    );

    // Compare current order with original one.
    const currentOrder = reorderedQualifiers.map((qualifier) => qualifier.id);

    const changedIds = currentOrder.filter(
      (id, index) => originalOrder[index] !== id
    );

    // update markings for this statement
    const qualifierIds = statement.qualifiers.map((qualifier) => qualifier.id);

    setReorderedQualifierIds((previous) => [
      ...previous.filter((id) => !qualifierIds.includes(id)),
      ...changedIds,
    ]);

    // Existing behavior: update order in dataSource
    setDataSource((previous) =>
      previous.map((group) => ({
        ...group,
        statements: group.statements.map((item) =>
          item.key === statementId
            ? { ...item, qualifiers: reorderedQualifiers }
            : item
        ),
      }))
    );
  };

  const handleEditingStatementValueChange = (
    e: ChangeEvent<HTMLTextAreaElement>
  ) => {
    setCurrentEditingStatementValue(e.target.value);
  };

  const handleEditingQualifierValueChange = (
    e: ChangeEvent<HTMLTextAreaElement>
  ) => {
    setCurrentEditingQualifierValue(e.target.value);
  };

  // Writes the edited value into "dataSource" and leaves edit mode.
  const saveEditingStatementValue = () => {
    const newDataSource = dataSource.map((group) => ({
      ...group,
      statements: group.statements.map((statement) => {
        if (statement.statementId === editingValueWithStatementId) {
          return { ...statement, value: currentEditingStatementValue };
        }
        return statement;
      }),
    }));

    setDataSource(newDataSource);
    setEditingValueWithStatementId(null);
  };

  const saveEditingQualifierValue = () => {
    const updatedDataSource = dataSource.map((group) => ({
      ...group,
      statements: group.statements.map((statement) => ({
        ...statement,
        qualifiers: statement.qualifiers.map((qualifier) => {
          if (qualifier.id === editingValueWithQualifierId) {
            return { ...qualifier, value: currentEditingQualifierValue };
          }
          return qualifier;
        }),
      })),
    }));

    setDataSource(updatedDataSource);
    setEditingValueWithQualifierId(null);
  };

  /* Updates "changedStatements" for the statement being edited:
  
  - value equals the very first original value: remove the entry (no change)
  - entry exists: update "newValue", keep the "originalValue"
  - otherwise: add a new entry

  The original value of an existing entry wins, so repeated edits can still be reverted to the value from Wikibase. */
  const markStatementAsChanged = () => {
    if (!editingValueWithStatementId) return;

    setChangedStatements((previous) => {
      // previous = the complete changedStatements array existingChange is an entry in the array
      // existingChange = one entry within this array
      const existingChange = previous.find(
        (change) => change.statementId === editingValueWithStatementId
      );

      const originalValue =
        existingChange?.originalValue ?? originalEditingStatementValue;

      if (currentEditingStatementValue === originalValue) {
        return previous.filter(
          (change) => change.statementId !== editingValueWithStatementId
        );
      }

      if (existingChange) {
        return previous.map((change) => {
          if (change.statementId === editingValueWithStatementId) {
            return {
              statementId: editingValueWithStatementId,
              originalValue: change.originalValue,
              newValue: currentEditingStatementValue,
            };
          }

          return change;
        });
      }

      return [
        ...previous,
        {
          statementId: editingValueWithStatementId,
          originalValue: originalEditingStatementValue,
          newValue: currentEditingStatementValue,
        },
      ];
    });
  };

  // Same logic as "markStatementAsChanged", here for qualifiers.
  const markQualifierAsChanged = () => {
    if (!editingValueWithQualifierId) return;

    setChangedQualifiers((prev) => {
      // previous = das komplette changedStatements Array
      // existingChange ist ein Eintrag in dem Array
      const existingQualifierChange = prev.find(
        (change) => change.qualifierId === editingValueWithQualifierId
      );

      const originalQualifierValue =
        existingQualifierChange?.originalValue ?? originalEditingQualifierValue;

      if (currentEditingQualifierValue === originalQualifierValue) {
        return prev.filter(
          (change) => change.qualifierId !== editingValueWithQualifierId
        );
      }

      if (existingQualifierChange) {
        return prev.map((change) => {
          if (change.qualifierId === editingValueWithQualifierId) {
            return {
              qualifierId: editingValueWithQualifierId,
              originalValue: change.originalValue,
              newValue: currentEditingQualifierValue,
            };
          }

          return change;
        });
      }

      return [
        ...prev,
        {
          qualifierId: editingValueWithQualifierId,
          originalValue: originalEditingQualifierValue,
          newValue: currentEditingQualifierValue,
        },
      ];
    });
  };

  // Order matters: marking reads the editing id, saving resets it.
  const handleSaveStatementEditing = () => {
    if (!editingValueWithStatementId) return;

    // New statements must have a value before leaving edit mode.
    if (
      newStatementIds.includes(editingValueWithStatementId) &&
      !currentEditingStatementValue.trim()
    ) {
      return;
    }

    if (newStatementIds.includes(editingValueWithStatementId)) {
      saveEditingStatementValue();
      return;
    }

    markStatementAsChanged();
    saveEditingStatementValue();
  };

  const handleSaveQualifierEditing = () => {
    if (!editingValueWithQualifierId) return;

    if (newQualifierIds.includes(editingValueWithQualifierId)) {
      if (!currentEditingQualifierValue.trim()) {
        return;
      }

      saveEditingQualifierValue();
      return;
    }

    markQualifierAsChanged();
    saveEditingQualifierValue();
  };

  const cancelEditingStatementValue = () => {
    if (
      editingValueWithStatementId &&
      newStatementIds.includes(editingValueWithStatementId)
    ) {
      setDataSource((previous) =>
        previous.map((group) => ({
          ...group,
          statements: group.statements.filter(
            (statement) => statement.statementId !== editingValueWithStatementId
          ),
        }))
      );

      setNewStatementIds((previous) =>
        previous.filter((id) => id !== editingValueWithStatementId)
      );
    }

    setEditingValueWithStatementId(null);
  };

  const cancelEditingQualifierValue = () => {
    if (
      editingValueWithQualifierId &&
      newQualifierIds.includes(editingValueWithQualifierId)
    ) {
      setDataSource((previous) =>
        previous.map((group) => ({
          ...group,
          statements: group.statements.map((statement) => ({
            ...statement,
            qualifiers: statement.qualifiers.filter(
              (qualifier) => qualifier.id !== editingValueWithQualifierId
            ),
          })),
        }))
      );
      setNewQualifierIds((previous) =>
        previous.filter((id) => id !== editingValueWithQualifierId)
      );
    }
    setEditingValueWithQualifierId(null);
  };

  const isChangedStatement = (statementId: string) => {
    return changedStatements.some(
      (change) => change.statementId === statementId
    );
  };

  const isChangedQualifier = (qualifierId: string) => {
    return changedQualifiers.some(
      (change) => change.qualifierId === qualifierId
    );
  };

  // Soft delete: It marks the statement, which stays in "dataSource" (shown as deleted) so it can be restored.
  const deleteRow = (statementId: string) => {
    if (!window.confirm(t('confirm.deleteStatement'))) {
      return;
    }

    setDeletedStatementIds((prev) => [...prev, statementId]); // nimm alle bisherigen IDs und füge die neue ID hinten hinzu
  };

  const restoreRow = (statementId: string) => {
    setDeletedStatementIds(
      (previous) => previous.filter((id) => id !== statementId) // behalte alle IDs, die ungleich der statementId sind
    );
  };

  // "_statementId" is unused, but keeps the signature symmetric to function "onQualifierDragEnd" and the props of "QualifierTable".
  const deleteQualifier = (_statementId: string, qualifierId: string) => {
    if (!window.confirm(t('confirm.deleteQualifier'))) {
      return;
    }

    setDeletedQualifierIds((previous) => [...previous, qualifierId]); // take all previous IDs and add the new ID at the end
  };

  const restoreQualifier = (_statementId: string, qualifierId: string) => {
    setDeletedQualifierIds(
      (previous) => previous.filter((id) => id !== qualifierId) // keep all IDs that are not equal to the qualifierId
    );
  };

  // Reverts an edited statement to its original value and drops the change.
  const restoreOriginalStatementValue = (statementId: string) => {
    const changedStatement = changedStatements.find(
      (change) => change.statementId === statementId
    );

    if (!changedStatement) {
      return;
    }

    setDataSource((previous) =>
      previous.map((group) => ({
        ...group,
        statements: group.statements.map((statement) =>
          statement.statementId === statementId
            ? {
                ...statement,
                value: changedStatement.originalValue,
              }
            : statement
        ),
      }))
    );

    setChangedStatements((previous) =>
      previous.filter((change) => change.statementId !== statementId)
    );
  };

  // Reverts an edited qualifier to its original value and drops the change.
  const restoreOriginalQualifierValue = (qualifierId: string) => {
    const changedQualifier = changedQualifiers.find(
      (change) => change.qualifierId === qualifierId
    );

    if (!changedQualifier) {
      return;
    }

    setDataSource((prev) =>
      prev.map((group) => ({
        ...group,
        statements: group.statements.map((statement) => ({
          ...statement,
          qualifiers: statement.qualifiers.map((qualifier) => {
            if (qualifier.id === qualifierId) {
              return { ...qualifier, value: changedQualifier.originalValue };
            }
            return qualifier;
          }),
        })),
      }))
    );

    setChangedQualifiers((prev) =>
      prev.filter((change) => change.qualifierId !== qualifierId)
    );
  };

  // Adds a new, empty statement to the selected property group.
  const addStatement = (groupIndex: number) => {
    const group = dataSource[groupIndex];

    if (!group) return;

    const id = `new-${crypto.randomUUID()}`;

    setEditingValueWithStatementId(id);
    setOriginalEditingStatementValue('');
    setCurrentEditingStatementValue('');

    const newStatement: ParsedStatement = {
      key: id,
      statementId: id,
      propertyId: group.propertyId,
      snaktype: 'value',
      value: '',
      datatype: '',
      type: 'statement',
      qualifiers: [],
    };

    setDataSource((previous) =>
      previous.map((item, index) =>
        index === groupIndex
          ? {
              ...item,
              statements: [...item.statements, newStatement],
            }
          : item
      )
    );

    setNewStatementIds((previous) => [...previous, id]);
  };

  const addQualifier = (statementId: string) => {
    const id = `new-${crypto.randomUUID()}`;

    const newQualifier: Qualifier = {
      id,
      propertyId: '',
      snaktype: 'value',
      value: '',
      datatype: 'wikibase-item',
    };

    setDataSource((previous) =>
      previous.map((group) => ({
        ...group,
        statements: group.statements.map((statement) =>
          statement.key === statementId
            ? {
                ...statement,
                qualifiers: [...statement.qualifiers, newQualifier],
              }
            : statement
        ),
      }))
    );

    setNewQualifierIds((previous) => [...previous, id]);
    setEditingValueWithQualifierId(id);
    setOriginalEditingQualifierValue('');
    setCurrentEditingQualifierValue('');
  };

  const updateQualifierProperty = (qualifierId: string, propertyId: string) => {
    setDataSource((previous) =>
      previous.map((group) => ({
        ...group,
        statements: group.statements.map((statement) => ({
          ...statement,
          qualifiers: statement.qualifiers.map((qualifier) =>
            qualifier.id === qualifierId
              ? { ...qualifier, propertyId }
              : qualifier
          ),
        })),
      }))
    );
  };

  const updateQualifierDatatype = (
    qualifierId: string,
    datatype: 'string' | 'wikibase-item'
  ) => {
    setDataSource((previous) =>
      previous.map((group) => ({
        ...group,
        statements: group.statements.map((statement) => ({
          ...statement,
          qualifiers: statement.qualifiers.map((qualifier) =>
            qualifier.id === qualifierId
              ? { ...qualifier, datatype }
              : qualifier
          ),
        })),
      }))
    );
  };

  // Updates the qualifier's entity ID, tracks changes for existing qualifiers, and exits editing mode
  const handleSelectQualifierItem = (id: string) => {
    if (!editingValueWithQualifierId) return;

    // Directly adopt the selected entity value.
    setDataSource((previous) =>
      previous.map((group) => ({
        ...group,
        statements: group.statements.map((statement) => ({
          ...statement,
          qualifiers: statement.qualifiers.map((qualifier) =>
            qualifier.id === editingValueWithQualifierId
              ? { ...qualifier, value: id }
              : qualifier
          ),
        })),
      }))
    );

    // Document the change for existing qualifiers
    if (!newQualifierIds.includes(editingValueWithQualifierId)) {
      setChangedQualifiers((previous) => {
        const existing = previous.find(
          (change) => change.qualifierId === editingValueWithQualifierId
        );

        const originalValue =
          existing?.originalValue ?? originalEditingQualifierValue;

        if (id === originalValue) {
          return previous.filter(
            (change) => change.qualifierId !== editingValueWithQualifierId
          );
        }

        return [
          ...previous.filter(
            (change) => change.qualifierId !== editingValueWithQualifierId
          ),
          {
            qualifierId: editingValueWithQualifierId,
            originalValue,
            newValue: id,
          },
        ];
      });
    }

    setEditingValueWithQualifierId(null);
  };

  // Collects all tracked changes in one object for later backend integration.
  const collectTrackedChanges = () => {
    return {
      statements: {
        updated: changedStatements,
        deleted: deletedStatementIds,
        created: dataSource.flatMap((group) =>
          group.statements.filter((statement) =>
            newStatementIds.includes(statement.statementId)
          )
        ),
        reordered: dataSource
          .filter((group) =>
            group.statements.some((statement) =>
              reorderedStatementIds.includes(statement.statementId)
            )
          )
          .map((group) => ({
            propertyId: group.propertyId,
            statementIds: group.statements.map(
              (statement) => statement.statementId
            ),
          })),
      },
      qualifiers: {
        updated: changedQualifiers,
        deleted: deletedQualifierIds,
        created: dataSource.flatMap((group) =>
          group.statements.flatMap((statement) =>
            statement.qualifiers.filter((qualifier) =>
              newQualifierIds.includes(qualifier.id)
            )
          )
        ),
        reordered: dataSource.flatMap((group) =>
          group.statements
            .filter((statement) =>
              statement.qualifiers.some((qualifier) =>
                reorderedQualifierIds.includes(qualifier.id)
              )
            )
            .map((statement) => ({
              statementId: statement.statementId,
              qualifierIds: statement.qualifiers.map(
                (qualifier) => qualifier.id
              ),
            }))
        ),
      },
    };
  };

  // Discards all pending edits and deletions. Called when another entity is loaded, so changes never extend into the next entity.
  const resetChanges = () => {
    setEditingValueWithStatementId(null);
    setEditingValueWithQualifierId(null);
    setDeletedStatementIds([]);
    setDeletedQualifierIds([]);
    setChangedStatements([]);
    setChangedQualifiers([]);
    setNewStatementIds([]);
    setNewQualifierIds([]);
    setOriginalStatementOrder({});
    setReorderedStatementIds([]);
    setOriginalQualifierOrder({});
    setReorderedQualifierIds([]);
  };

  return {
    dataSource,
    setDataSource,
    idLookup,
    setIdLookup,
    loadedEntity,
    setLoadedEntity,
    resetChanges,
    collectTrackedChanges,

    editingValueWithStatementId,
    deletedStatementIds,
    changedStatements,
    setEditingValueWithStatementId,
    setOriginalEditingStatementValue,
    setCurrentEditingStatementValue,
    handleEditingStatementValueChange,
    handleSaveStatementEditing,
    cancelEditingStatementValue,
    isChangedStatement,
    deleteRow,
    restoreRow,
    restoreOriginalStatementValue,
    onDragEnd,
    addStatement,
    newStatementIds,
    reorderedStatementIds,

    editingValueWithQualifierId,
    deletedQualifierIds,
    changedQualifiers,
    setEditingValueWithQualifierId,
    setOriginalEditingQualifierValue,
    setCurrentEditingQualifierValue,
    handleEditingQualifierValueChange,
    handleSaveQualifierEditing,
    cancelEditingQualifierValue,
    isChangedQualifier,
    deleteQualifier,
    restoreQualifier,
    restoreOriginalQualifierValue,
    onQualifierDragEnd,
    addQualifier,
    newQualifierIds,
    updateQualifierProperty,
    updateQualifierDatatype,
    handleSelectQualifierItem,
    reorderedQualifierIds,
  };
}

// typeof useWikibaseEditor determines the type of the useWikibaseEditor function automatically via TypeScript
export type WikibaseEditor = ReturnType<typeof useWikibaseEditor>;
