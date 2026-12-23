import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Flex,
  Input,
  InputNumber,
  List,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { MessageSquare, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { mcpCall, unwrapMcp } from '../api';
import { useApp } from '../state/AppContext';
import type { Message } from '../types';
import { fmtTime, formatAccount } from '../utils';
import { useConfirm } from './Confirm';
import { useToast } from './Toast';
import { Empty } from './ui';

interface Topic {
  topic_id: number;
  title?: string;
  date?: number;
  icon_color?: number;
  icon_emoji_id?: string;
  top_message_id?: number;
  unread_count?: number;
  closed?: boolean;
  pinned?: boolean;
  hidden?: boolean;
}

interface Props {
  chat: string;
  accountIndex: number | null;
}

export function ForumTopicsPanel({ chat, accountIndex }: Props) {
  const { t } = useTranslation(['extras', 'common']);
  const { accounts } = useApp();
  const toast = useToast();
  const confirm = useConfirm();

  const [topics, setTopics] = useState<Topic[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const [query, setQuery] = useState('');
  const [closedFilter, setClosedFilter] = useState<'all' | 'open' | 'closed'>('all');

  const [createTitle, setCreateTitle] = useState('');
  const [createEmoji, setCreateEmoji] = useState('');
  const [createColor, setCreateColor] = useState<number | null>(null);

  const [editTopic, setEditTopic] = useState<Topic | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editEmoji, setEditEmoji] = useState('');
  const [editClosed, setEditClosed] = useState<'default' | 'true' | 'false'>('default');
  const [editHidden, setEditHidden] = useState<'default' | 'true' | 'false'>('default');
  const [editError, setEditError] = useState('');

  const [messagesTopic, setMessagesTopic] = useState<Topic | null>(null);
  const [topicMessages, setTopicMessages] = useState<Message[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState('');

  const baseArgs = useCallback(
    (extra: Record<string, any> = {}) => {
      const args: Record<string, any> = { chat, ...extra };
      if (accountIndex !== null) args.account_index = accountIndex;
      return args;
    },
    [chat, accountIndex],
  );

  const loadTopics = useCallback(async () => {
    if (!chat.trim()) {
      setTopics([]);
      setTotal(0);
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    const extra: Record<string, any> = { limit: 50 };
    if (query.trim()) extra.query = query.trim();
    if (closedFilter !== 'all') extra.closed = closedFilter === 'closed';
    const res = unwrapMcp<{ topics?: Topic[]; total?: number; count?: number }>(
      await mcpCall('list_forum_topics', baseArgs(extra), 30),
    );
    setLoading(false);
    if (!res.ok) {
      setTopics([]);
      setTotal(0);
      setError(t('forum.loadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const list = res.data?.topics || [];
    setTopics(list);
    setTotal(res.data?.total ?? res.data?.count ?? list.length);
  }, [chat, query, closedFilter, baseArgs, t]);

  useEffect(() => {
    void loadTopics();
  }, [loadTopics]);

  const runWrite = async (
    tool: string,
    args: Record<string, any>,
    confirmTitle: string,
    confirmMessage: string,
    danger = false,
  ): Promise<boolean> => {
    const ok = await confirm({
      title: confirmTitle,
      message: t('forum.confirmAccountMessage', {
        account: formatAccount(accounts, accountIndex),
        message: confirmMessage,
      }),
      confirmText: t('forum.confirmOk'),
      danger,
    });
    if (!ok) return false;
    setBusy(tool);
    const res = unwrapMcp(await mcpCall(tool, args, 35));
    setBusy('');
    if (!res.ok) {
      toast.error(t('forum.actionFailed', { tool, error: res.error || t('common:common.unknownError') }));
      return false;
    }
    toast.ok(t('forum.actionDone', { tool }));
    return true;
  };

  const createTopic = async () => {
    const title = createTitle.trim();
    if (!title) {
      toast.warn(t('forum.createRequired'));
      return;
    }
    const extra: Record<string, any> = { title };
    if (createEmoji.trim()) extra.icon_emoji_id = createEmoji.trim();
    if (createColor !== null) extra.icon_color = createColor;
    const done = await runWrite(
      'create_forum_topic',
      baseArgs(extra),
      t('forum.createConfirmTitle'),
      t('forum.createConfirmMessage', { title, chat }),
    );
    if (done) {
      setCreateTitle('');
      setCreateEmoji('');
      setCreateColor(null);
      void loadTopics();
    }
  };

  const openEdit = (topic: Topic) => {
    setEditTopic(topic);
    setEditTitle(topic.title || '');
    setEditEmoji(topic.icon_emoji_id || '');
    setEditClosed('default');
    setEditHidden('default');
    setEditError('');
  };

  const submitEdit = async () => {
    if (!editTopic) return;
    const extra: Record<string, any> = { topic_id: editTopic.topic_id };
    const title = editTitle.trim();
    if (title && title !== (editTopic.title || '')) extra.title = title;
    if (editEmoji.trim() !== (editTopic.icon_emoji_id || '')) extra.icon_emoji_id = editEmoji.trim() || '0';
    if (editClosed !== 'default') extra.closed = editClosed === 'true';
    if (editHidden !== 'default') extra.hidden = editHidden === 'true';
    if (Object.keys(extra).length === 1) {
      setEditError(t('forum.editNothing'));
      return;
    }
    setBusy('edit_forum_topic');
    const res = unwrapMcp(await mcpCall('edit_forum_topic', baseArgs(extra), 35));
    setBusy('');
    if (!res.ok) {
      setEditError(t('forum.actionFailed', { tool: 'edit_forum_topic', error: res.error || t('common:common.unknownError') }));
      return;
    }
    toast.ok(t('forum.actionDone', { tool: 'edit_forum_topic' }));
    setEditTopic(null);
    void loadTopics();
  };

  const topicAction = async (topic: Topic, kind: 'close' | 'reopen' | 'pin' | 'unpin' | 'delete') => {
    const map = {
      close: { tool: 'close_forum_topic', danger: false, title: t('forum.close'), key: 'closeConfirm' },
      reopen: { tool: 'reopen_forum_topic', danger: false, title: t('forum.reopen'), key: 'reopenConfirm' },
      pin: { tool: 'pin_forum_topic', danger: false, title: t('forum.pin'), key: 'pinConfirm' },
      unpin: { tool: 'unpin_forum_topic', danger: false, title: t('forum.unpin'), key: 'unpinConfirm' },
      delete: { tool: 'delete_forum_topic', danger: true, title: t('forum.delete'), key: 'deleteConfirm' },
    }[kind];
    const done = await runWrite(
      map.tool,
      baseArgs({ topic_id: topic.topic_id }),
      t(`forum.${map.key}Title`, { title: topic.title || `#${topic.topic_id}` }),
      t(`forum.${map.key}Message`, { title: topic.title || `#${topic.topic_id}`, id: topic.topic_id, chat }),
      map.danger,
    );
    if (done) void loadTopics();
  };

  const openMessages = async (topic: Topic) => {
    setMessagesTopic(topic);
    setTopicMessages([]);
    setMessagesError('');
    setMessagesLoading(true);
    const res = unwrapMcp<{ messages?: Message[] }>(
      await mcpCall('get_topic_messages', baseArgs({ topic_id: topic.topic_id, limit: 30 }), 30),
    );
    setMessagesLoading(false);
    if (!res.ok) {
      setMessagesError(t('forum.messagesFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setTopicMessages(res.data?.messages || []);
  };

  if (!chat.trim()) {
    return <Empty title={t('forum.chatRequiredTitle')} hint={t('forum.chatRequiredHint')} />;
  }

  const columns: ColumnsType<Topic> = [
    {
      title: t('forum.colTopic'),
      key: 'topic',
      render: (_: unknown, topic) => (
        <Flex vertical gap={2}>
          <Flex align="center" wrap gap={6}>
            <Typography.Text strong>{topic.title || `#${topic.topic_id}`}</Typography.Text>
            {topic.closed && <Tag color="red">{t('forum.closedTag')}</Tag>}
            {topic.pinned && <Tag color="gold">{t('forum.pinnedTag')}</Tag>}
            {topic.hidden && <Tag>{t('forum.hiddenTag')}</Tag>}
          </Flex>
          <Typography.Text type="secondary" className="mono" style={{ fontSize: 12 }}>
            topic_id {topic.topic_id}
          </Typography.Text>
        </Flex>
      ),
    },
    {
      title: t('forum.colIcon'),
      key: 'icon',
      width: 120,
      render: (_: unknown, topic) =>
        topic.icon_emoji_id ? (
          <Tag color="blue">{`emoji ${topic.icon_emoji_id}`}</Tag>
        ) : topic.icon_color !== undefined && topic.icon_color !== null ? (
          <Tag>{`color ${topic.icon_color}`}</Tag>
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
    },
    {
      title: t('forum.colUnread'),
      dataIndex: 'unread_count',
      key: 'unread',
      width: 90,
      render: (value: number | undefined) => value ?? 0,
    },
    {
      title: t('forum.colDate'),
      key: 'date',
      width: 170,
      render: (_: unknown, topic) => (
        <Flex vertical gap={2}>
          <span>{fmtTime(topic.date)}</span>
          {topic.top_message_id !== undefined && (
            <Typography.Text type="secondary" className="mono" style={{ fontSize: 12 }}>
              msg #{topic.top_message_id}
            </Typography.Text>
          )}
        </Flex>
      ),
    },
    {
      title: t('forum.colActions'),
      key: 'actions',
      width: 320,
      render: (_: unknown, topic) => (
        <Space wrap size={4}>
          <Button size="small" icon={<MessageSquare size={13} />} onClick={() => void openMessages(topic)}>
            {t('forum.viewMessages')}
          </Button>
          <Button size="small" icon={<Pencil size={13} />} onClick={() => openEdit(topic)}>
            {t('forum.edit')}
          </Button>
          {topic.closed ? (
            <Button size="small" loading={busy === 'reopen_forum_topic'} onClick={() => void topicAction(topic, 'reopen')}>
              {t('forum.reopen')}
            </Button>
          ) : (
            <Button size="small" loading={busy === 'close_forum_topic'} onClick={() => void topicAction(topic, 'close')}>
              {t('forum.close')}
            </Button>
          )}
          {topic.pinned ? (
            <Button size="small" loading={busy === 'unpin_forum_topic'} onClick={() => void topicAction(topic, 'unpin')}>
              {t('forum.unpin')}
            </Button>
          ) : (
            <Button size="small" loading={busy === 'pin_forum_topic'} onClick={() => void topicAction(topic, 'pin')}>
              {t('forum.pin')}
            </Button>
          )}
          <Button
            size="small"
            danger
            icon={<Trash2 size={13} />}
            loading={busy === 'delete_forum_topic'}
            onClick={() => void topicAction(topic, 'delete')}
          >
            {t('forum.delete')}
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Flex vertical gap={12}>
      <Card
        size="small"
        title={
          <Flex align="center" wrap gap={8}>
            <span>{t('forum.listTitle')}</span>
            <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>
              {t('forum.listCount', { n: topics.length, total })}
            </Typography.Text>
          </Flex>
        }
        extra={
          <Button size="small" icon={<RefreshCw size={13} />} loading={loading} onClick={() => void loadTopics()}>
            {t('forum.refresh')}
          </Button>
        }
      >
        <Flex wrap gap={8} align="center" style={{ marginBottom: 10 }}>
          <Input.Search
            allowClear
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onSearch={() => void loadTopics()}
            placeholder={t('forum.queryPlaceholder')}
            style={{ width: 240 }}
          />
          <Select
            value={closedFilter}
            onChange={(value) => setClosedFilter(value)}
            style={{ width: 150 }}
            options={[
              { value: 'all', label: t('forum.closedAll') },
              { value: 'open', label: t('forum.closedOpen') },
              { value: 'closed', label: t('forum.closedClosed') },
            ]}
          />
          <span style={{ flex: 1 }} />
          <Input
            value={createTitle}
            onChange={(event) => setCreateTitle(event.target.value)}
            onPressEnter={() => void createTopic()}
            placeholder={t('forum.createTitlePlaceholder')}
            style={{ width: 220 }}
          />
          <Input
            value={createEmoji}
            onChange={(event) => setCreateEmoji(event.target.value)}
            placeholder={t('forum.createEmojiPlaceholder')}
            style={{ width: 140 }}
          />
          <InputNumber
            value={createColor}
            onChange={(value) => setCreateColor(typeof value === 'number' ? value : null)}
            min={0}
            max={7}
            precision={0}
            placeholder={t('forum.createColorPlaceholder')}
            style={{ width: 100 }}
          />
          <Button
            type="primary"
            icon={<Plus size={14} />}
            loading={busy === 'create_forum_topic'}
            onClick={() => void createTopic()}
          >
            {t('forum.create')}
          </Button>
        </Flex>
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 10 }} />}
        <Table<Topic>
          size="small"
          rowKey={(topic) => String(topic.topic_id)}
          loading={loading}
          dataSource={topics}
          columns={columns}
          pagination={false}
          scroll={{ x: 900 }}
          locale={{ emptyText: <Empty title={t('forum.emptyTitle')} hint={t('forum.emptyHint')} /> }}
        />
      </Card>

      <Modal
        open={!!messagesTopic}
        onCancel={() => setMessagesTopic(null)}
        footer={null}
        width={760}
        title={t('forum.messagesTitle', { title: messagesTopic?.title || `#${messagesTopic?.topic_id ?? ''}` })}
      >
        {messagesLoading ? (
          <Typography.Text type="secondary">{t('common:common.loading')}</Typography.Text>
        ) : messagesError ? (
          <Alert type="error" showIcon message={messagesError} />
        ) : topicMessages.length === 0 ? (
          <Empty title={t('forum.messagesEmpty')} />
        ) : (
          <List
            size="small"
            dataSource={topicMessages}
            rowKey={(item) => String(item.message_id)}
            style={{ maxHeight: 520, overflow: 'auto' }}
            renderItem={(item) => (
              <List.Item>
                <Flex vertical gap={2} style={{ width: '100%' }}>
                  <Flex align="center" wrap gap={8}>
                    <Typography.Text strong>{item.from_name || (item.out ? t('forum.me') : t('forum.unknownSender'))}</Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {fmtTime(item.date)}
                    </Typography.Text>
                    <Typography.Text type="secondary" className="mono" style={{ fontSize: 12 }}>
                      #{item.message_id}
                    </Typography.Text>
                    {item.has_media && <Tag>{t('forum.mediaTag')}</Tag>}
                  </Flex>
                  <Typography.Text style={{ whiteSpace: 'pre-wrap' }}>
                    {item.text || (item.has_media ? t('forum.mediaMessage') : t('forum.emptyMessage'))}
                  </Typography.Text>
                </Flex>
              </List.Item>
            )}
          />
        )}
      </Modal>

      <Modal
        open={!!editTopic}
        onCancel={() => setEditTopic(null)}
        onOk={() => void submitEdit()}
        okText={t('forum.editSubmit')}
        confirmLoading={busy === 'edit_forum_topic'}
        title={t('forum.editTitle', { id: editTopic?.topic_id ?? '' })}
      >
        <Flex vertical gap={10}>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t('forum.editTitleLabel')}
            </Typography.Text>
            <Input
              value={editTitle}
              onChange={(event) => setEditTitle(event.target.value)}
              placeholder={editTopic?.title || ''}
              style={{ marginTop: 4 }}
              allowClear
            />
          </div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t('forum.editEmojiLabel')}
            </Typography.Text>
            <Input
              value={editEmoji}
              onChange={(event) => setEditEmoji(event.target.value)}
              placeholder={t('forum.editEmojiPlaceholder')}
              style={{ marginTop: 4 }}
              allowClear
            />
          </div>
          <Flex gap={10} wrap>
            <div style={{ flex: 1, minWidth: 160 }}>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                closed
              </Typography.Text>
              <Select
                value={editClosed}
                onChange={(value) => setEditClosed(value)}
                style={{ width: '100%', marginTop: 4 }}
                options={[
                  { value: 'default', label: t('common:common.defaultOption') },
                  { value: 'true', label: 'true' },
                  { value: 'false', label: 'false' },
                ]}
              />
            </div>
            <div style={{ flex: 1, minWidth: 160 }}>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                hidden
              </Typography.Text>
              <Select
                value={editHidden}
                onChange={(value) => setEditHidden(value)}
                style={{ width: '100%', marginTop: 4 }}
                options={[
                  { value: 'default', label: t('common:common.defaultOption') },
                  { value: 'true', label: 'true' },
                  { value: 'false', label: 'false' },
                ]}
              />
            </div>
          </Flex>
          {editError && <Alert type="error" showIcon message={editError} />}
        </Flex>
      </Modal>
    </Flex>
  );
}
