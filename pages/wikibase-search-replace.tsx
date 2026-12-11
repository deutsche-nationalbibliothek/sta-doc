import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Head from 'next/head';
import type { CSSObject } from '@emotion/react';
import {
  Alert,
  Button,
  Input,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ExportOutlined, WarningOutlined } from '@ant-design/icons';
import { useQueryParam } from 'use-query-params';
import useTranslation from 'next-translate/useTranslation';

import { formatEntityId } from '@/utils/format-entity-id';
import useEntitySearch from '@/hooks/use-entity-search';
import useWikibaseSession from '@/hooks/use-wikibase-session';
import { TopBarCenterPortal } from '@/components/top-bar-center-slot';
import { InstanceTag } from '@/features/entity/components/wikibase-update/instance-tag';
import { WikibaseLoginModal } from '@/features/entity/components/wikibase-update/wikibase-login-modal';
import { WikibaseBulkUpdateButton } from '@/features/entity/components/wikibase-update/wikibase-bulk-update-button';
import {
  buildReplacePlans,
  isWritableRow,
  previewReplace,
  type ReplacePreviewRow,
} from '@/lib/wikibase/build-replace-plan';
import {
  DEFAULT_WIKIBASE_INSTANCE,
  wikibaseInstanceUrl,
} from '@/lib/wikibase/instances';
import {
  MIN_SEARCH_LENGTH,
  type StringSearchResult,
} from '@/lib/wikibase/string-search-types';
import { isWikibaseInstance, type WikibaseInstance } from '@/types/raw/wikibase';
import type { IdLookup } from '@/types/parsed/wikibase';

const entityUrl = (instance: WikibaseInstance, entityId: string, statementId?: string) =>
  `${wikibaseInstanceUrl(instance)}/wiki/${entityId.startsWith('P') ? 'Property' : 'Item'}:${entityId}${
    statementId ? `#${statementId}` : ''
  }`;

/** The value with every match marked; `replacement` undefined marks the "before" side. */
const highlight = (value: string, search: string, replacement?: string): ReactNode[] => {
  const parts = value.split(search);
  if (replacement !== undefined) {
    parts[0] = parts[0].trimStart();
    parts[parts.length - 1] = parts[parts.length - 1].trimEnd();
  }
  return parts.flatMap((part, index) => [
    ...(index > 0
      ? [
          replacement === undefined ? (
            <del key={`m${index}`} className="sr-removed">
              {search}
            </del>
          ) : replacement ? (
            <ins key={`m${index}`} className="sr-added">
              {replacement}
            </ins>
          ) : (
            <span key={`m${index}`} className="sr-cut" aria-hidden>
              |
            </span>
          ),
        ]
      : []),
    part,
  ]);
};

const pageCss: CSSObject = {
  '.sr-form': {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
    gap: '1rem',
    maxWidth: 1100,
    padding: '1rem 1.25rem',
    borderRadius: 12,
    background: 'linear-gradient(135deg, rgba(22, 119, 255, 0.06), rgba(114, 46, 209, 0.06))',
    border: '1px solid rgba(114, 46, 209, 0.15)',
    label: { display: 'flex', flexDirection: 'column', gap: '0.35rem', fontWeight: 600 },
    '.ant-select': { width: '100%' },
  },
  '.sr-value': { whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
  '.sr-removed': {
    background: 'rgba(255, 77, 79, 0.15)',
    color: '#cf1322',
    borderRadius: 3,
    padding: '0 2px',
  },
  '.sr-added': {
    background: 'rgba(82, 196, 26, 0.18)',
    color: '#237804',
    textDecoration: 'none',
    borderRadius: 3,
    padding: '0 2px',
  },
  '.sr-cut': { color: '#cf1322', fontWeight: 700, padding: '0 1px' },
  '.sr-statement': { fontFamily: 'monospace', whiteSpace: 'nowrap' },
  '.sr-row-disabled td': { opacity: 0.6 },
};

export default function WikibaseSearchReplacePage() {
  const { t } = useTranslation('wikibase');

  const [mode, setMode] = useQueryParam('live');
  const instance: WikibaseInstance = isWikibaseInstance(mode)
    ? mode
    : DEFAULT_WIKIBASE_INSTANCE;
  const session = useWikibaseSession(instance);
  const [loginOpen, setLoginOpen] = useState(false);

  const [idLookup, setIdLookup] = useState<IdLookup | null>(null);
  const { idSearchOptions, searchEntityIds } = useEntitySearch(idLookup);

  const [searchInput, setSearchInput] = useState('');
  const [replacement, setReplacement] = useState('');
  const [entityFilter, setEntityFilter] = useState<string[]>([]);
  const [appliedSearch, setAppliedSearch] = useState('');
  const [result, setResult] = useState<StringSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  useEffect(() => {
    fetch('/doc/api/entities/id-lookup')
      .then((res) => res.json())
      .then((lookup: IdLookup) => setIdLookup(lookup))
      .catch((lookupError) => console.error('Failed to load id lookup:', lookupError));
  }, []);

  const preview = useMemo(
    () => (result ? previewReplace(result.rows, appliedSearch, replacement) : []),
    [result, appliedSearch, replacement]
  );

  const selectedRows = useMemo(() => {
    const keys = new Set(selectedKeys);
    return preview.filter((row) => keys.has(row.statementId) && isWritableRow(row));
  }, [preview, selectedKeys]);

  const plans = useMemo(
    () => buildReplacePlans(selectedRows, instance),
    [selectedRows, instance]
  );

  const counts = useMemo(
    () => ({
      entities: new Set(preview.map((row) => row.entityId)).size,
      errors: preview.filter((row) => row.error).length,
      unchanged: preview.filter((row) => !row.error && row.unchanged).length,
      deselected: preview.filter((row) => isWritableRow(row)).length - selectedRows.length,
    }),
    [preview, selectedRows]
  );

  const clearResult = () => {
    setResult(null);
    setAppliedSearch('');
    setSelectedKeys([]);
  };

  const runSearch = async (search = searchInput, targetInstance = instance) => {
    if (search.length < MIN_SEARCH_LENGTH) {
      setError(t('searchReplace.minLength', { count: MIN_SEARCH_LENGTH }));
      return;
    }
    setLoading(true);
    setError(undefined);
    clearResult();
    try {
      const params = new URLSearchParams({ q: search });
      if (entityFilter.length) params.set('entities', entityFilter.join(','));
      const res = await fetch(`/doc/api/wikibase/${targetInstance}/search-strings?${params}`);
      const body = (await res.json().catch(() => ({}))) as Partial<StringSearchResult> & {
        message?: string;
      };
      if (!res.ok || !body.rows) {
        throw new Error(body.message ?? `HTTP ${res.status}`);
      }
      setAppliedSearch(search);
      setResult(body as StringSearchResult);
      // Every row starts selected; the selection is kept per statement across replacement edits.
      setSelectedKeys(body.rows.map((row) => row.statementId));
    } catch (searchError) {
      setError(
        t('searchReplace.failed', {
          message: searchError instanceof Error ? searchError.message : String(searchError),
        })
      );
    } finally {
      setLoading(false);
    }
  };

  const switchInstance = (next: WikibaseInstance) => {
    if (next === instance) return;
    if (plans.length > 0 && !window.confirm(t('update.confirmDiscardOnSwitch'))) {
      return;
    }
    clearResult();
    setMode(next);
  };

  const entityFilters = useMemo(
    () =>
      [...new Set(preview.map((row) => row.entityId))].map((id) => ({
        text: formatEntityId(id, idLookup),
        value: id,
      })),
    [preview, idLookup]
  );
  const propertyFilters = useMemo(
    () =>
      [...new Set(preview.map((row) => row.propertyId))].sort().map((id) => ({
        text: formatEntityId(id, idLookup),
        value: id,
      })),
    [preview, idLookup]
  );

  const columns: ColumnsType<ReplacePreviewRow> = [
    {
      title: t('searchReplace.columns.entity'),
      dataIndex: 'entityId',
      width: 220,
      filters: entityFilters,
      filterSearch: true,
      onFilter: (value, row) => row.entityId === value,
      sorter: (a, b) => a.entityId.localeCompare(b.entityId, undefined, { numeric: true }),
      render: (entityId: string) => (
        <a href={entityUrl(instance, entityId)} target="_blank" rel="noreferrer">
          {formatEntityId(entityId, idLookup)}
        </a>
      ),
    },
    {
      title: t('searchReplace.columns.property'),
      dataIndex: 'propertyId',
      width: 180,
      filters: propertyFilters,
      filterSearch: true,
      onFilter: (value, row) => row.propertyId === value,
      sorter: (a, b) => a.propertyId.localeCompare(b.propertyId, undefined, { numeric: true }),
      render: (propertyId: string) => formatEntityId(propertyId, idLookup),
    },
    {
      title: t('searchReplace.columns.statement'),
      dataIndex: 'statementId',
      width: 150,
      render: (statementId: string, row) => (
        <Tooltip title={statementId}>
          <a
            href={entityUrl(instance, row.entityId, statementId)}
            target="_blank"
            rel="noreferrer"
            className="sr-statement"
          >
            {statementId.split('$')[1]?.slice(0, 8) ?? statementId}… <ExportOutlined />
          </a>
        </Tooltip>
      ),
    },
    {
      title: t('searchReplace.columns.before'),
      dataIndex: 'value',
      render: (value: string) => (
        <span className="sr-value">{highlight(value, appliedSearch)}</span>
      ),
    },
    {
      title: t('searchReplace.columns.after'),
      dataIndex: 'newValue',
      render: (_: string, row) =>
        row.error ? (
          <Tag icon={<WarningOutlined />} color="error">
            {t('searchReplace.rowError.empty')}
          </Tag>
        ) : row.unchanged ? (
          <Typography.Text type="secondary">{t('searchReplace.unchanged')}</Typography.Text>
        ) : (
          <span className="sr-value">{highlight(row.value, appliedSearch, replacement)}</span>
        ),
    },
  ];

  return (
    <main css={pageCss}>
      <Head>
        <title>{t('searchReplace.title')}</title>
      </Head>
      <h1 style={{ marginTop: '3rem' }}>{t('searchReplace.title')}</h1>
      <Typography.Paragraph type="secondary" style={{ maxWidth: 820 }}>
        {t('searchReplace.intro')}
      </Typography.Paragraph>

      <div
        style={{
          display: 'flex',
          gap: '1rem',
          flexWrap: 'wrap',
          alignItems: 'center',
          maxWidth: '1100px',
          marginBottom: '1rem',
        }}
      >
        <Segmented
          options={[
            { value: 'prod', label: 'Prod' },
            { value: 'live', label: 'Live' },
          ]}
          value={instance}
          onChange={(value) => switchInstance(value as WikibaseInstance)}
          disabled={loading}
        />
        <Space size="small">
          <InstanceTag instance={instance} withHost />
          <Typography.Text type="secondary">
            {session.username
              ? t('login.loggedInAs', { username: session.username })
              : t('login.notLoggedIn')}
          </Typography.Text>
          {session.username ? (
            <Button type="link" size="small" onClick={() => void session.logout()}>
              {t('login.logout')}
            </Button>
          ) : (
            <Button type="link" size="small" onClick={() => setLoginOpen(true)}>
              {t('login.submit')}
            </Button>
          )}
        </Space>
      </div>

      <div className="sr-form">
        <label>
          <span>{t('searchReplace.search')}</span>
          <Input.Search
            value={searchInput}
            onChange={(event) => {
              setSearchInput(event.target.value);
              if (result) clearResult();
            }}
            onSearch={(value) => void runSearch(value)}
            placeholder={t('searchReplace.searchPlaceholder')}
            enterButton={loading ? t('searchReplace.searching') : t('searchReplace.run')}
            loading={loading}
            allowClear
            aria-label={t('searchReplace.search')}
          />
        </label>
        <label>
          <span>{t('searchReplace.replacement')}</span>
          <Input
            value={replacement}
            onChange={(event) => setReplacement(event.target.value)}
            placeholder={t('searchReplace.replacementPlaceholder')}
            allowClear
            aria-label={t('searchReplace.replacement')}
          />
        </label>
        <label>
          <span>{t('searchReplace.entityFilter')}</span>
          <Select
            mode="multiple"
            allowClear
            showSearch
            filterOption={false}
            value={entityFilter}
            options={idSearchOptions}
            onSearch={searchEntityIds}
            onChange={(values: string[]) => {
              setEntityFilter(values.map((value) => value.toUpperCase()));
              if (result) clearResult();
            }}
            placeholder={t('searchReplace.entityFilterPlaceholder')}
            notFoundContent={null}
            maxCount={50}
            aria-label={t('searchReplace.entityFilter')}
          />
        </label>
      </div>

      <WikibaseLoginModal
        open={loginOpen}
        instance={instance}
        onLogin={session.login}
        onCancel={() => setLoginOpen(false)}
        onSuccess={() => setLoginOpen(false)}
      />

      {plans.length > 0 ? (
        <TopBarCenterPortal>
          <WikibaseBulkUpdateButton
            instance={instance}
            plans={plans}
            session={session}
            search={appliedSearch}
            replacement={replacement}
            onFinished={() => void runSearch(appliedSearch)}
          />
        </TopBarCenterPortal>
      ) : null}

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}

      <h2 style={{ marginTop: '2rem' }}>{t('searchReplace.tableHeading')}</h2>

      {result ? (
        <>
          <Space wrap size="small" style={{ marginBottom: 12 }} data-testid="sr-summary">
            <Tag color="blue">
              {t('searchReplace.summary', {
                statements: preview.length,
                entities: counts.entities,
              })}
            </Tag>
            <Tag color="purple">
              {t('searchReplace.selected', {
                statements: selectedRows.length,
                entities: plans.length,
              })}
            </Tag>
            {counts.errors > 0 && (
              <Tag color="error">{t('searchReplace.errorsCount', { count: counts.errors })}</Tag>
            )}
            {counts.unchanged > 0 && (
              <Tag>{t('searchReplace.unchangedCount', { count: counts.unchanged })}</Tag>
            )}
            {counts.deselected > 0 && (
              <Tag>{t('searchReplace.deselectedCount', { count: counts.deselected })}</Tag>
            )}
          </Space>
          {result.total > result.rows.length && !result.truncated && (
            <Alert
              type="info"
              showIcon
              message={t('searchReplace.staleCount', {
                count: result.total - result.rows.length,
              })}
              style={{ marginBottom: 12 }}
            />
          )}
          {result.truncated && (
            <Alert
              type="warning"
              showIcon
              message={t('searchReplace.truncated', { count: result.rows.length })}
              style={{ marginBottom: 12 }}
            />
          )}
          <Table<ReplacePreviewRow>
            rowKey="statementId"
            size="small"
            bordered
            columns={columns}
            dataSource={preview}
            locale={{ emptyText: t('searchReplace.noResults', { search: appliedSearch }) }}
            pagination={{ defaultPageSize: 50, showSizeChanger: true, pageSizeOptions: [20, 50, 100, 500] }}
            rowSelection={{
              selectedRowKeys: selectedRows.map((row) => row.statementId),
              onChange: (keys) => {
                // Rows that are not writable right now keep their selection for later replacement edits.
                const blocked = selectedKeys.filter(
                  (key) => !preview.some((row) => row.statementId === key && isWritableRow(row))
                );
                setSelectedKeys([...blocked, ...(keys as string[])]);
              },
              getCheckboxProps: (row) => ({ disabled: !isWritableRow(row) }),
            }}
            rowClassName={(row) => (isWritableRow(row) ? '' : 'sr-row-disabled')}
          />
        </>
      ) : (
        <p>{loading ? t('searchReplace.searching') : t('searchReplace.noSearch')}</p>
      )}

    </main>
  );
}
