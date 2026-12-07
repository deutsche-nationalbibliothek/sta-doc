import { useState } from 'react';
import { keyframes } from '@emotion/react';
import { Alert, App, Badge, Button, Descriptions, Input, Modal } from 'antd';
import { CloudUploadOutlined, WarningOutlined } from '@ant-design/icons';
import useTranslation from 'next-translate/useTranslation';

import { InstanceTag, INSTANCE_COLORS } from './instance-tag';
import { WikibaseLoginModal } from './wikibase-login-modal';
import { summarizeEditPlan, type EditPlan } from '@/lib/wikibase/build-edit-plan';
import {
  updateWikibaseEntity,
  type UpdateResult,
} from '@/lib/wikibase/client-api';
import {
  wikibaseInstanceHost,
  wikibaseInstanceUrl,
} from '@/lib/wikibase/instances';
import type { WikibaseSessionState } from '@/hooks/use-wikibase-session';
import type { WikibaseInstance } from '@/types/raw/wikibase';

const pulse = keyframes`
  0% { box-shadow: 0 0 0 0 rgba(22, 119, 255, 0.45); }
  70% { box-shadow: 0 0 0 10px rgba(22, 119, 255, 0); }
  100% { box-shadow: 0 0 0 0 rgba(22, 119, 255, 0); }
`;

/** Typing this word is required before writing to the public live instance. */
export const LIVE_CONFIRM_WORD = 'LIVE';

export const diffUrl = (instance: WikibaseInstance, result: UpdateResult) =>
  `${wikibaseInstanceUrl(instance)}/w/index.php?diff=${result.toRevId}&oldid=${result.fromRevId}`;

type Props = {
  plan: EditPlan;
  session: WikibaseSessionState;
  /** Called after a successful write; the page reloads the entity. */
  onUpdated: (result: UpdateResult) => void;
};

export const WikibaseUpdateButton = ({ plan, session, onUpdated }: Props) => {
  const { t } = useTranslation('wikibase');
  const { notification } = App.useApp();
  const [loginOpen, setLoginOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmWord, setConfirmWord] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();

  const { instance } = plan;
  const summary = summarizeEditPlan(plan);
  const hasErrors = plan.errors.length > 0;
  const needsTypedConfirm = instance === 'live';
  const canSubmit =
    !hasErrors &&
    !submitting &&
    (!needsTypedConfirm || confirmWord.trim() === LIVE_CONFIRM_WORD);

  const openConfirm = () => {
    setError(undefined);
    setConfirmWord('');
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

  const submit = async () => {
    setSubmitting(true);
    setError(undefined);
    const { data, error: updateError } = await updateWikibaseEntity(plan);
    setSubmitting(false);

    if (updateError) {
      if (updateError.status === 401) {
        setConfirmOpen(false);
        await session.refresh();
        setLoginOpen(true);
        return;
      }
      setError(
        updateError.status === 409
          ? t('update.conflict', { message: updateError.message })
          : updateError.message
      );
      return;
    }

    if (data) {
      setConfirmOpen(false);
      notification.success({
        message: t('update.success', {
          instance: instance.toUpperCase(),
          revId: data.toRevId,
        }),
        description: (
          <a href={diffUrl(instance, data)} target="_blank" rel="noreferrer">
            {t('update.showDiff', { from: data.fromRevId, to: data.toRevId })}
          </a>
        ),
        duration: 0,
      });
      onUpdated(data);
    }
  };

  return (
    <>
      <Badge count={plan.operationCount} color={INSTANCE_COLORS[instance]}>
        <Button
          type="primary"
          shape="round"
          icon={hasErrors ? <WarningOutlined /> : <CloudUploadOutlined />}
          onClick={() => void onClick()}
          aria-label={t('update.button', { instance: instance.toUpperCase() })}
          css={{
            fontWeight: 600,
            border: 'none',
            background: hasErrors
              ? 'linear-gradient(135deg, #faad14, #d4380d) !important'
              : 'linear-gradient(135deg, #1677ff, #722ed1) !important',
            animation: `${pulse} 2s infinite`,
          }}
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
          openConfirm();
        }}
      />

      <Modal
        open={confirmOpen}
        title={
          <span>
            {t('update.confirmTitle')} <InstanceTag instance={instance} withHost />
          </span>
        }
        okText={t('update.confirmOk', { instance: instance.toUpperCase() })}
        okButtonProps={{ danger: instance === 'live', disabled: !canSubmit }}
        cancelText={t('table.cancel')}
        confirmLoading={submitting}
        onOk={() => void submit()}
        onCancel={() => setConfirmOpen(false)}
        width={640}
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
          <Descriptions.Item label={t('update.entity')}>
            {plan.entityId}
          </Descriptions.Item>
          <Descriptions.Item label={t('update.baseRevision')}>
            {plan.baseRevId}
          </Descriptions.Item>
          <Descriptions.Item label={t('update.user')}>
            {session.username}
            <Button
              type="link"
              size="small"
              onClick={() =>
                void session.logout().then(() => setConfirmOpen(false))
              }
            >
              {t('login.logout')}
            </Button>
          </Descriptions.Item>
        </Descriptions>

        <ul data-testid="update-plan-summary" style={{ marginTop: 16 }}>
          {summary.changedClaims.length > 0 && (
            <li>
              {t('update.changedClaims', { count: summary.changedClaims.length })}{' '}
              ({summary.changedClaims.map((claim) => claim.propertyId).join(', ')})
            </li>
          )}
          {summary.rewrites.map((rewrite) => (
            <li key={rewrite.propertyId}>
              {t('update.rewrite', {
                propertyId: rewrite.propertyId,
                position: rewrite.fromPosition,
                count: rewrite.claimCount,
              })}
            </li>
          ))}
          {summary.createdCount > 0 && (
            <li>{t('update.created', { count: summary.createdCount })}</li>
          )}
          {summary.removedCount > 0 && (
            <li>{t('update.removed', { count: summary.removedCount })}</li>
          )}
        </ul>

        {hasErrors && (
          <Alert
            type="error"
            showIcon
            message={t('update.planErrors')}
            description={
              <ul style={{ margin: 0 }}>
                {plan.errors.map((planError) => (
                  <li key={planError.statementId}>
                    {planError.propertyId}: {planError.message}
                  </li>
                ))}
              </ul>
            }
            style={{ marginBottom: 16 }}
          />
        )}

        {needsTypedConfirm && (
          <div style={{ marginBottom: 16 }}>
            <p>{t('update.typeToConfirm', { word: LIVE_CONFIRM_WORD })}</p>
            <Input
              value={confirmWord}
              onChange={(event) => setConfirmWord(event.target.value)}
              placeholder={LIVE_CONFIRM_WORD}
              aria-label={t('update.typeToConfirm', { word: LIVE_CONFIRM_WORD })}
            />
          </div>
        )}

        {error && <Alert type="error" showIcon message={error} />}
      </Modal>
    </>
  );
};
