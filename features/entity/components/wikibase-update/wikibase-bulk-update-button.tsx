import { useState } from 'react';
import {
  Alert,
  App,
  Badge,
  Button,
  Descriptions,
  Input,
  List,
  Modal,
  Progress,
  Tag,
  Typography,
} from 'antd';
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  CloudUploadOutlined,
  MinusCircleOutlined,
} from '@ant-design/icons';
import useTranslation from 'next-translate/useTranslation';

import { InstanceTag, INSTANCE_COLORS } from './instance-tag';
import { WikibaseLoginModal } from './wikibase-login-modal';
import { diffUrl, LIVE_CONFIRM_WORD } from './wikibase-update-button';
import { updateButtonCss } from './update-button-style';
import type { EditPlan } from '@/lib/wikibase/build-edit-plan';
import {
  updateWikibaseEntity,
  type UpdateResult,
} from '@/lib/wikibase/client-api';
import { wikibaseInstanceHost } from '@/lib/wikibase/instances';
import type { WikibaseSessionState } from '@/hooks/use-wikibase-session';
import type { WikibaseInstance } from '@/types/raw/wikibase';

export type BulkEntityResult = {
  entityId: string;
  claimCount: number;
  status: 'success' | 'error' | 'skipped';
  result?: UpdateResult;
  message?: string;
};

type Props = {
  instance: WikibaseInstance;
  /** One wbsetclaim-only plan per entity. */
  plans: EditPlan[];
  session: WikibaseSessionState;
  search: string;
  replacement: string;
  /** Called when the result dialog is closed after a run; the page searches again. */
  onFinished: (results: BulkEntityResult[]) => void;
};

const StatusIcon = ({ status }: { status: BulkEntityResult['status'] }) =>
  status === 'success' ? (
    <CheckCircleOutlined style={{ color: '#52c41a' }} />
  ) : status === 'error' ? (
    <CloseCircleOutlined style={{ color: '#ff4d4f' }} />
  ) : (
    <MinusCircleOutlined style={{ color: '#bfbfbf' }} />
  );

/**
 * Writes many entity plans one after another through the regular update route.
 * A conflict or error on one entity is recorded and the run continues; a lost
 * session stops the run and asks for the login.
 */
export const WikibaseBulkUpdateButton = ({
  instance,
  plans,
  session,
  search,
  replacement,
  onFinished,
}: Props) => {
  const { t } = useTranslation('wikibase');
  const { notification } = App.useApp();
  const [loginOpen, setLoginOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmWord, setConfirmWord] = useState('');
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<BulkEntityResult[] | null>(null);

  const claimCount = plans.reduce((sum, plan) => sum + plan.setClaims.length, 0);
  const needsTypedConfirm = instance === 'live';
  const done = results !== null && !running;
  const canSubmit =
    claimCount > 0 &&
    !running &&
    !done &&
    (!needsTypedConfirm || confirmWord.trim() === LIVE_CONFIRM_WORD);

  const openConfirm = () => {
    setConfirmWord('');
    setResults(null);
    setConfirmOpen(true);
  };

  const onClick = async () => {
    const username = session.username ?? (await session.refresh());
    if (username) {
      openConfirm();
    } else {
      setLoginOpen(true);
    }
  };

  const run = async () => {
    setRunning(true);
    setResults([]);
    const collected: BulkEntityResult[] = [];
    let stopped = false;

    for (const plan of plans) {
      const entry: BulkEntityResult = {
        entityId: plan.entityId,
        claimCount: plan.setClaims.length,
        status: 'skipped',
      };
      if (!stopped) {
        const { data, error } = await updateWikibaseEntity(plan);
        if (error?.status === 401) {
          stopped = true;
          entry.message = error.message;
        } else if (error) {
          entry.status = 'error';
          entry.message =
            error.status === 409
              ? t('update.conflict', { message: error.message })
              : error.message;
        } else if (data) {
          entry.status = 'success';
          entry.result = data;
        }
      }
      collected.push(entry);
      setResults([...collected]);
    }

    setRunning(false);
    const succeeded = collected.filter((entry) => entry.status === 'success');
    const failed = collected.filter((entry) => entry.status === 'error');
    notification[failed.length || stopped ? 'warning' : 'success']({
      message: t('searchReplace.bulk.finished', {
        instance: instance.toUpperCase(),
        succeeded: succeeded.length,
        total: plans.length,
      }),
      description: failed.length
        ? t('searchReplace.bulk.failedCount', { count: failed.length })
        : undefined,
    });
    if (stopped) {
      await session.refresh();
      setLoginOpen(true);
    }
  };

  const close = () => {
    setConfirmOpen(false);
    if (results) {
      onFinished(results);
      setResults(null);
    }
  };

  const processed = results?.length ?? 0;

  return (
    <>
      <Badge count={claimCount} overflowCount={9999} color={INSTANCE_COLORS[instance]}>
        <Button
          type="primary"
          shape="round"
          icon={<CloudUploadOutlined />}
          onClick={() => void onClick()}
          disabled={claimCount === 0}
          aria-label={t('update.button', { instance: instance.toUpperCase() })}
          css={updateButtonCss(false)}
        >
          {t('update.button', { instance: instance.toUpperCase() })}
        </Button>
      </Badge>

      <WikibaseLoginModal
        open={loginOpen}
        instance={instance}
        onLogin={session.login}
        onCancel={() => setLoginOpen(false)}
        onSuccess={() => {
          setLoginOpen(false);
          if (!results) openConfirm();
        }}
      />

      <Modal
        open={confirmOpen}
        title={
          <span>
            {t('update.confirmTitle')} <InstanceTag instance={instance} withHost />
          </span>
        }
        okText={
          done
            ? t('searchReplace.bulk.close')
            : t('update.confirmOk', { instance: instance.toUpperCase() })
        }
        okButtonProps={{
          danger: instance === 'live' && !done,
          disabled: done ? false : !canSubmit,
        }}
        cancelButtonProps={{ style: done ? { display: 'none' } : undefined }}
        cancelText={t('table.cancel')}
        confirmLoading={running}
        closable={!running}
        maskClosable={!running}
        onOk={() => (done ? close() : void run())}
        onCancel={() => !running && close()}
        width={720}
        destroyOnHidden
      >
        <Alert
          type={instance === 'live' ? 'error' : 'warning'}
          showIcon
          message={t('update.reminder', {
            instance: instance.toUpperCase(),
            host: wikibaseInstanceHost(instance),
          })}
          style={{ marginBottom: 16 }}
        />
        <Descriptions size="small" column={1} bordered>
          <Descriptions.Item label={t('searchReplace.bulk.statements')}>
            <span data-testid="bulk-summary">
              {t('searchReplace.summary', {
                statements: claimCount,
                entities: plans.length,
              })}
            </span>
          </Descriptions.Item>
          <Descriptions.Item label={t('searchReplace.search')}>
            <Typography.Text code>{search}</Typography.Text>
          </Descriptions.Item>
          <Descriptions.Item label={t('searchReplace.replacement')}>
            {replacement ? (
              <Typography.Text code>{replacement}</Typography.Text>
            ) : (
              <Tag>{t('searchReplace.cutOut')}</Tag>
            )}
          </Descriptions.Item>
          <Descriptions.Item label={t('update.user')}>{session.username}</Descriptions.Item>
        </Descriptions>

        {needsTypedConfirm && !results && (
          <div style={{ marginTop: 16 }}>
            <p>{t('update.typeToConfirm', { word: LIVE_CONFIRM_WORD })}</p>
            <Input
              value={confirmWord}
              onChange={(event) => setConfirmWord(event.target.value)}
              placeholder={LIVE_CONFIRM_WORD}
              aria-label={t('update.typeToConfirm', { word: LIVE_CONFIRM_WORD })}
            />
          </div>
        )}

        {results && (
          <div style={{ marginTop: 16 }}>
            <Progress
              percent={Math.round((processed / Math.max(plans.length, 1)) * 100)}
              status={
                running
                  ? 'active'
                  : results.some((entry) => entry.status !== 'success')
                    ? 'exception'
                    : 'success'
              }
              format={() => `${processed} / ${plans.length}`}
            />
            <List
              size="small"
              data-testid="bulk-results"
              style={{ maxHeight: 280, overflow: 'auto' }}
              dataSource={results}
              renderItem={(entry) => (
                <List.Item key={entry.entityId}>
                  <span>
                    <StatusIcon status={entry.status} /> <strong>{entry.entityId}</strong>{' '}
                    <Typography.Text type="secondary">
                      ({t('searchReplace.bulk.claims', { count: entry.claimCount })})
                    </Typography.Text>
                  </span>
                  {entry.result ? (
                    <a href={diffUrl(instance, entry.result)} target="_blank" rel="noreferrer">
                      {t('update.showDiff', {
                        from: entry.result.fromRevId,
                        to: entry.result.toRevId,
                      })}
                    </a>
                  ) : (
                    <Typography.Text type={entry.status === 'error' ? 'danger' : 'secondary'}>
                      {entry.message ?? t('searchReplace.bulk.skipped')}
                    </Typography.Text>
                  )}
                </List.Item>
              )}
            />
          </div>
        )}
      </Modal>
    </>
  );
};
