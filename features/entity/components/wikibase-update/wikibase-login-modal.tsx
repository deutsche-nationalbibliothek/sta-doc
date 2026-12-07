import { useState } from 'react';
import { Alert, Form, Input, Modal } from 'antd';
import useTranslation from 'next-translate/useTranslation';

import { InstanceTag } from './instance-tag';
import { wikibaseInstanceHost } from '@/lib/wikibase/instances';
import type { WikibaseInstance } from '@/types/raw/wikibase';

type Props = {
  open: boolean;
  instance: WikibaseInstance;
  onLogin: (username: string, password: string) => Promise<string | undefined>;
  onCancel: () => void;
  onSuccess: () => void;
};

export const WikibaseLoginModal = ({
  open,
  instance,
  onLogin,
  onCancel,
  onSuccess,
}: Props) => {
  const { t } = useTranslation('wikibase');
  const [form] = Form.useForm<{ username: string; password: string }>();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();

  const submit = async () => {
    const { username, password } = await form.validateFields();
    setSubmitting(true);
    setError(undefined);
    const loginError = await onLogin(username, password);
    setSubmitting(false);
    if (loginError) {
      setError(loginError);
      return;
    }
    form.resetFields();
    onSuccess();
  };

  return (
    <Modal
      open={open}
      title={
        <span>
          {t('login.title')} <InstanceTag instance={instance} />
        </span>
      }
      okText={t('login.submit')}
      cancelText={t('table.cancel')}
      confirmLoading={submitting}
      onOk={() => void submit()}
      onCancel={onCancel}
      destroyOnHidden
    >
      <p>{t('login.description', { host: wikibaseInstanceHost(instance) })}</p>
      {error && (
        <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />
      )}
      <Form form={form} layout="vertical" onFinish={() => void submit()}>
        <Form.Item
          name="username"
          label={t('login.username')}
          rules={[{ required: true }]}
        >
          <Input autoComplete="username" autoFocus />
        </Form.Item>
        <Form.Item
          name="password"
          label={t('login.password')}
          rules={[{ required: true }]}
        >
          <Input.Password
            autoComplete="current-password"
            onPressEnter={() => void submit()}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};
