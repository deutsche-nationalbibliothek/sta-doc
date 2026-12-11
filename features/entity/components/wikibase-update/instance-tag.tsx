import { Tag } from 'antd';
import type { WikibaseInstance } from '@/types/raw/wikibase';
import { wikibaseInstanceHost } from '@/lib/wikibase/instances';

export const INSTANCE_COLORS: Record<WikibaseInstance, string> = {
  prod: '#d48806',
  live: '#cf1322',
};

export const InstanceTag = ({
  instance,
  withHost = false,
}: {
  instance: WikibaseInstance;
  withHost?: boolean;
}) => (
  <Tag color={INSTANCE_COLORS[instance]} style={{ marginInlineEnd: 0 }}>
    {instance.toUpperCase()}
    {withHost ? ` · ${wikibaseInstanceHost(instance)}` : ''}
  </Tag>
);
