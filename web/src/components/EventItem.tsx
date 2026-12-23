import { Card, Collapse, Flex, Tag, Typography } from 'antd';
import { useTranslation } from 'react-i18next';
import type { EventItem as EventItemType } from '../types';
import { chatTypeLabel, eventLabel, eventSummary, fmtTime } from '../utils';

const EVENT_TAG_COLOR: Record<string, string> = {
  new_message: 'blue',
  offline_message: 'blue',
  message_edited: 'gold',
  message_deleted: 'gold',
  reaction: 'purple',
  read_outbox: 'green',
};

const EVENT_BAR_COLOR: Record<string, string> = {
  message_edited: 'var(--warn)',
  message_deleted: 'var(--warn)',
  reaction: 'var(--purple)',
  read_outbox: 'var(--ok)',
  chat_title_changed: 'var(--pink)',
  member_changed: 'var(--pink)',
  admin_changed: 'var(--pink)',
};

export function EventItem({ ev }: { ev: EventItemType }) {
  const { t } = useTranslation();
  const summary = eventSummary(ev);
  const chatName = ev.chat_title || ev.chat_id || '';
  const barColor = EVENT_BAR_COLOR[ev.type] || 'var(--accent)';
  return (
    <Card
      size="small"
      className={`event-card t-${ev.type}`}
      style={{ borderInlineStart: `4px solid ${barColor}` }}
      styles={{ body: { padding: '10px 14px' } }}
    >
      <Flex wrap align="center" gap={8}>
        <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
          #{ev.event_id}
        </Typography.Text>
        <Tag color={EVENT_TAG_COLOR[ev.type] || 'default'} style={{ marginInlineEnd: 0 }}>
          {eventLabel(ev.type)}
        </Tag>
        {chatName && (
          <Typography.Text strong style={{ fontSize: 13 }}>
            {chatName}
          </Typography.Text>
        )}
        {ev.chat_type && <Tag style={{ marginInlineEnd: 0 }}>{chatTypeLabel(ev.chat_type)}</Tag>}
        {ev.out && <Tag style={{ marginInlineEnd: 0 }}>{t('common:eventItem.outgoing')}</Tag>}
        {typeof ev.account_index === 'number' && (
          <Tag style={{ marginInlineEnd: 0 }}>{t('common:eventItem.accountTag', { index: ev.account_index })}</Tag>
        )}
        {ev.message?.date ? (
          <Typography.Text type="secondary" style={{ fontSize: 11.5, marginInlineStart: 'auto' }}>
            {fmtTime(ev.message.date)}
          </Typography.Text>
        ) : null}
      </Flex>
      {summary && <div className="event-body">{summary}</div>}
      <Collapse
        ghost
        size="small"
        className="event-raw"
        items={[
          {
            key: 'raw',
            label: (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {t('common:common.rawJson')}
              </Typography.Text>
            ),
            children: <pre className="code">{JSON.stringify(ev, null, 2)}</pre>,
          },
        ]}
      />
    </Card>
  );
}
