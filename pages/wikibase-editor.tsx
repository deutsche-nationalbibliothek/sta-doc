import { useState, useEffect, useMemo } from 'react';
import Head from 'next/head';
import { Input, Segmented, Button, AutoComplete, Space, Typography } from 'antd';
import { useQueryParam } from 'use-query-params';
import useTranslation from 'next-translate/useTranslation';

import { parseWikibaseResponse } from '@/bin/data/parse/entities/entity/parse-wikibase-response';
import { formatEntityId } from '@/utils/format-entity-id';
import { StatementTable } from '@/features/entity/components/statements/statement-table';
import {
  WikibaseEditorProvider,
  useWikibaseEditorContext,
} from '@/features/entity/context/wikibase-editor-context';
import useEntitySearch from '@/hooks/use-entity-search';
import useWikibaseSession from '@/hooks/use-wikibase-session';
import { TopBarCenterPortal } from '@/components/top-bar-center-slot';
import { WikibaseUpdateButton } from '@/features/entity/components/wikibase-update/wikibase-update-button';
import { InstanceTag } from '@/features/entity/components/wikibase-update/instance-tag';
import { WikibaseLoginModal } from '@/features/entity/components/wikibase-update/wikibase-login-modal';
import { buildEditPlan } from '@/lib/wikibase/build-edit-plan';
import { DEFAULT_WIKIBASE_INSTANCE } from '@/lib/wikibase/instances';

import {
  isWikibaseInstance,
  type WikibaseInstance,
  type WikibaseResponse,
} from '@/types/raw/wikibase';
import type { IdLookup } from '@/types/parsed/wikibase';

//The provider must sit above the component that calls `useWikibaseEditorContext`, hence the wrapper.

export default function WikibaseEditorPage() {
  return (
    <WikibaseEditorProvider>
      <WikibaseEditor />
    </WikibaseEditorProvider>
  );
}

const WikibaseEditor = () => {
  const { t } = useTranslation('wikibase');

  const {
    dataSource,
    setDataSource,
    idLookup,
    setIdLookup,
    loadedEntity,
    setLoadedEntity,
    resetChanges,
    deletedStatementIds,
    deletedQualifierIds,
  } = useWikibaseEditorContext();

  const [entityId, setEntityId] = useState('');
  const [response, setResponse] = useState<WikibaseResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [entityNotFound, setEntityNotFound] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);

  // Kept for a possible multi-select search (see commented Select in the JSX).
  // const [pickedEntityIds, setPickedEntityIds] = useState<string[]>([]);

  const [entityIdParam, setEntityIdParam] = useQueryParam('entity');
  const [mode, setMode] = useQueryParam('live');
  const instance: WikibaseInstance = isWikibaseInstance(mode)
    ? mode
    : DEFAULT_WIKIBASE_INSTANCE;

  const session = useWikibaseSession(instance);

  // Derived from the loaded raw entity vs. the editor state, so every edit is covered.
  const editPlan = useMemo(
    () =>
      loadedEntity
        ? buildEditPlan({
            loaded: loadedEntity,
            dataSource,
            deletedStatementIds,
            deletedQualifierIds,
          })
        : null,
    [loadedEntity, dataSource, deletedStatementIds, deletedQualifierIds]
  );
  const hasPendingChanges =
    !!editPlan && (editPlan.operationCount > 0 || editPlan.errors.length > 0);

  // The lookup does not depend on the entity, so it is loaded once on mount and not again in `fetchEntity`.
  useEffect(() => {
    fetch('/doc/api/entities/id-lookup')
      .then((res) => res.json())
      .then((lookup: IdLookup) => setIdLookup(lookup))
      .catch((error) => console.error('Failed to load id lookup:', error));
  }, []);

  const { idSearchOptions, searchEntityIds } = useEntitySearch(idLookup);

  // const idSelectOptions = useMemo(() => {
  //   const byValue = new Map<string, { value: string; label: string }>();
  //   for (const id of pickedEntityIds) {
  //     byValue.set(id, {
  //       value: id,
  //       label: formatEntityId(id, idLookup),
  //     });
  //   }
  //   for (const option of idSearchOptions) {
  //     if (!byValue.has(option.value)) {
  //       byValue.set(option.value, option);
  //     }
  //   }
  //   return [...byValue.values()];
  // }, [pickedEntityIds, idSearchOptions, idLookup]);

  // Loads an entity (given `id` or the current input) and fills the editor.
  // Pending edits of the previous entity are discarded first. A 404 sets `entityNotFound`; other errors show a message.
  const fetchEntity = async (id?: string, targetInstance = instance) => {
    const entityIdToLoad = (id ?? entityId).trim();

    if (!entityIdToLoad) {
      return;
    }

    setEntityId(entityIdToLoad);
    setEntityIdParam(entityIdToLoad);
    setLoading(true);
    setEntityNotFound(false);
    setResponse(null);
    setDataSource([]);
    setLoadedEntity(null);
    resetChanges();

    try {
      // const [wikibaseRes, parsedRes, lookupRes] = await Promise.all([
      //   fetch(`/doc/api/entities/wikibase?id=${entityIdToLoad}`),
      //   fetch(`/doc/api/entities/${entityIdToLoad}`),
      //   fetch(`/doc/api/entities/id-lookup`),
      // ]);

      const wikibaseRes = await fetch(
        `/doc/api/entities/wikibase?id=${encodeURIComponent(entityIdToLoad)}&live=${targetInstance}`
      );

      // if (wikibaseRes.status === 404 || parsedRes.status === 404)
      if (wikibaseRes.status === 404) {
        setEntityNotFound(true);
        return;
      }

      // if (!wikibaseRes.ok || !parsedRes.ok || !lookupRes.ok)
      if (!wikibaseRes.ok) {
        throw new Error('Eine der API-Anfragen ist fehlgeschlagen.');
      }

      const data: WikibaseResponse = await wikibaseRes.json();
      // const resParsed = await parsedRes.json();
      // const lookup: IdLookup = await lookupRes.json();

      const entity = data[entityIdToLoad];
      if (!entity || 'missing' in entity) {
        setEntityNotFound(true);
        return;
      }

      setResponse(data);
      // setIdLookup(lookup);

      setDataSource(parseWikibaseResponse(data, entityIdToLoad));
      setLoadedEntity({
        entityId: entityIdToLoad,
        instance: targetInstance,
        entity,
      });
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  // Loads the entity from `?entity=...` on page load and when the param or the instance changes.
  useEffect(() => {
    if (typeof entityIdParam === 'string' && entityIdParam) {
      fetchEntity(entityIdParam);
    }
  }, [entityIdParam, instance]);

  // Only one instance is ever loaded; switching discards pending changes (after confirmation).
  const switchInstance = (next: WikibaseInstance) => {
    if (next === instance) return;
    if (
      hasPendingChanges &&
      !window.confirm(t('update.confirmDiscardOnSwitch'))
    ) {
      return;
    }
    setMode(next);
  };

  const options = [
    { value: 'prod', label: 'Prod' },
    { value: 'live', label: 'Live' },
  ];

  return (
    <main>
      <Head>
        <title>{t('page.title')}</title>
      </Head>
      <h1 style={{ marginTop: '3rem' }}>{t('page.title')}</h1>

      <div
        style={{
          display: 'flex',
          gap: '1rem',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          maxWidth: '960px',
        }}
      >
        <Segmented
          options={options}
          value={instance}
          onChange={(value) => switchInstance(value as WikibaseInstance)}
        />

        <AutoComplete
          value={entityId}
          options={idSearchOptions}
          onChange={(value) => setEntityId(value)}
          onSearch={searchEntityIds}
          onSelect={(value) => {
            void fetchEntity(value);
            setEntityId(value);
          }}
          filterOption={false}
          style={{ flex: '1 1 280px', maxWidth: '400px' }}
          disabled={loading}
        >
          <Input.Search
            className="entity-search"
            type="text"
            onSearch={(value) => void fetchEntity(value)}
            placeholder={t('search.placeholder')}
            enterButton={loading ? t('search.loading') : t('search.load')}
            disabled={loading}
          />
        </AutoComplete>

        <Space size="small" style={{ alignSelf: 'center' }}>
          <InstanceTag instance={instance} withHost />
          {loadedEntity?.entity.lastrevid ? (
            <Typography.Text type="secondary">
              r{loadedEntity.entity.lastrevid}
            </Typography.Text>
          ) : null}
          <Typography.Text type="secondary">
            {session.username
              ? t('login.loggedInAs', { username: session.username })
              : t('login.notLoggedIn')}
          </Typography.Text>
          {session.username ? (
            <Button
              type="link"
              size="small"
              onClick={() => void session.logout()}
            >
              {t('login.logout')}
            </Button>
          ) : (
            <Button type="link" size="small" onClick={() => setLoginOpen(true)}>
              {t('login.submit')}
            </Button>
          )}
        </Space>

        <WikibaseLoginModal
          open={loginOpen}
          instance={instance}
          onLogin={session.login}
          onCancel={() => setLoginOpen(false)}
          onSuccess={() => setLoginOpen(false)}
        />

        {editPlan && hasPendingChanges ? (
          <TopBarCenterPortal>
            <WikibaseUpdateButton
              plan={editPlan}
              session={session}
              onUpdated={() => void fetchEntity(editPlan.entityId)}
            />
          </TopBarCenterPortal>
        ) : null}

        {/* <Select
          mode="multiple"
          allowClear
          showSearch
          filterOption={false}
          value={pickedEntityIds}
          placeholder="P- oder Q-IDs bzw. Labels suchen …"
          notFoundContent={idLookup ? 'Keine Treffer' : 'Lookup wird geladen …'}
          options={idSelectOptions}
          onSearch={searchEntityIds}
          onChange={(values) => setPickedEntityIds(values)}
          optionLabelProp="label"
          style={{ flex: '2 1 360px', minWidth: '280px' }}
          disabled={!idLookup}
        /> */}
      </div>

      <h2 style={{ marginTop: '3rem' }}>{t('page.tableHeading')}</h2>

      <div>
        {entityNotFound ? (
          <p>{t('page.notFound', { id: entityId })}</p>
        ) : response ? (
          dataSource.map((group, groupIndex) => (
            <div key={group.propertyId} style={{ marginBottom: '3rem' }}>
              <h3>{formatEntityId(group.propertyId, idLookup)}</h3>
              <StatementTable group={group} groupIndex={groupIndex} />
            </div>
          ))
        ) : (
          t('page.noData')
        )}
      </div>

      <h2 style={{ marginTop: '3rem' }}>{t('page.jsonHeading')}</h2>

      <div style={{ marginTop: '1rem' }}>
        {entityNotFound ? (
          <p>{t('page.noResponse')}</p>
        ) : response ? (
          <pre>{JSON.stringify(response, null, 2)}</pre>
        ) : (
          <p>{t('page.noData')}</p>
        )}
      </div>
    </main>
  );
};
