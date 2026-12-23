import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Flex,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs, { type Dayjs } from 'dayjs';
import { CalendarClock, Pencil, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { control, mcpCall, unwrapMcp } from '../api';
import { useConfirm } from '../components/Confirm';
import { useToast } from '../components/Toast';
import { Empty } from '../components/ui';
import { useApp } from '../state/AppContext';
import type { Chat, Message } from '../types';
import { chatTypeLabel, fmtTime } from '../utils';

const ONLINE_WHEN_ONLINE = 2147483646;

export function ScheduledPage() {
  const { t } = useTranslation(['scheduled', 'common']);
  const { activeIndex, reloadKey } = useApp();
  const toast = useToast();
  const confirm = useConfirm();

  const [chats, setChats] = useState<Chat[]>([]);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [chatsError, setChatsError] = useState('');
  const [chatId, setChatId] = useState('');

  const [messages, setMessages] = useState<Message[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const [editTarget, setEditTarget] = useState<Message | null>(null);
  const [editText, setEditText] = useState('');
  const [editError, setEditError] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  const [composeOpen, setComposeOpen] = useState(false);
  const [composeText, setComposeText] = useState('');
  const [composeTime, setComposeTime] = useState<Dayjs | null>(null);
  const [composeError, setComposeError] = useState('');
  const [composeBusy, setComposeBusy] = useState(false);

  const chatsReqRef = useRef(0);
  const schedReqRef = useRef(0);

  const loadChats = useCallback(async () => {
    const reqId = ++chatsReqRef.current;
    setChatsLoading(true);
    setChatsError('');
    const args: Record<string, any> = { limit: 100, type: 'all' };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<{ chats?: Chat[] }>('list_chats', args, 20);
    if (reqId !== chatsReqRef.current) return;
    setChatsLoading(false);
    if (!res.ok) {
      setChats([]);
      setChatsError(t('chatsFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setChats(res.result?.chats || []);
  }, [activeIndex, t]);

  useEffect(() => {
    setChatId('');
    setMessages([]);
    setTotal(0);
    setError('');
    void loadChats();
  }, [loadChats, reloadKey]);

  const loadScheduled = useCallback(
    async (id: string) => {
      if (!id) {
        setMessages([]);
        setTotal(0);
        setError('');
        setLoading(false);
        return;
      }
      const reqId = ++schedReqRef.current;
      setLoading(true);
      setError('');
      const args: Record<string, any> = { chat: id, limit: 100 };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<{ messages?: Message[]; total?: number; count?: number }>(
        'get_scheduled_messages',
        args,
        20,
      );
      if (reqId !== schedReqRef.current) return;
      setLoading(false);
      if (!res.ok) {
        setMessages([]);
        setTotal(0);
        setError(t('loadFailed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      setMessages(res.result?.messages || []);
      setTotal(res.result?.total ?? res.result?.count ?? 0);
    },
    [activeIndex, t],
  );

  useEffect(() => {
    void loadScheduled(chatId);
  }, [chatId, loadScheduled, reloadKey]);

  const selectedChat = chats.find((item) => item.chat_id === chatId);
  const chatName = selectedChat?.title || chatId;

  const withAccount = (args: Record<string, any>) => {
    if (activeIndex !== null) args.account_index = activeIndex;
    return args;
  };

  const sendNow = async (msg: Message) => {
    if (!chatId) return;
    const ok = await confirm({
      title: t('sendNowTitle'),
      message: t('sendNowConfirm', { id: msg.message_id, chat: chatName }),
      confirmText: t('sendNowOk'),
    });
    if (!ok) return;
    setBusyId(msg.message_id);
    const res = unwrapMcp(
      await mcpCall('send_scheduled_now', withAccount({ chat: chatId, message_id: msg.message_id }), 20),
    );
    setBusyId(null);
    if (!res.ok) {
      toast.error(t('sendNowFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    toast.ok(t('sent', { id: msg.message_id }));
    void loadScheduled(chatId);
  };

  const openEdit = (msg: Message) => {
    if (!msg.text) {
      toast.warn(t('editTextOnly'));
      return;
    }
    setEditTarget(msg);
    setEditText(msg.text);
    setEditError('');
  };

  const submitEdit = async () => {
    if (!editTarget || !chatId) return;
    const text = editText.trim();
    if (!text) {
      setEditError(t('editRequired'));
      return;
    }
    setEditBusy(true);
    setEditError('');
    const res = unwrapMcp(
      await mcpCall(
        'edit_scheduled_message',
        withAccount({ chat: chatId, message_id: editTarget.message_id, text: editText }),
        20,
      ),
    );
    setEditBusy(false);
    if (!res.ok) {
      setEditError(t('editFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    toast.ok(t('edited', { id: editTarget.message_id }));
    setEditTarget(null);
    void loadScheduled(chatId);
  };

  const removeMessage = async (msg: Message) => {
    if (!chatId) return;
    const ok = await confirm({
      title: t('deleteTitle'),
      message: t('deleteConfirm', { id: msg.message_id }),
      confirmText: t('deleteOk'),
      danger: true,
    });
    if (!ok) return;
    setBusyId(msg.message_id);
    const res = unwrapMcp(
      await mcpCall('delete_scheduled_message', withAccount({ chat: chatId, message_id: msg.message_id }), 20),
    );
    setBusyId(null);
    if (!res.ok) {
      toast.error(t('deleteFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    toast.ok(t('deleted', { id: msg.message_id }));
    void loadScheduled(chatId);
  };

  const openCompose = () => {
    setComposeText('');
    setComposeTime(dayjs().add(1, 'hour').startOf('minute'));
    setComposeError('');
    setComposeOpen(true);
  };

  const submitCompose = async () => {
    if (!chatId) return;
    const text = composeText.trim();
    if (!text) {
      setComposeError(t('composeTextRequired'));
      return;
    }
    if (!composeTime) {
      setComposeError(t('composeTimeRequired'));
      return;
    }
    const scheduleDate = Math.floor(composeTime.valueOf() / 1000);
    if (scheduleDate <= Math.floor(Date.now() / 1000)) {
      setComposeError(t('composeTimePast'));
      return;
    }
    setComposeBusy(true);
    setComposeError('');
    const res = unwrapMcp<any>(
      await mcpCall(
        'send_message',
        withAccount({ chat: chatId, text: composeText, schedule_date: scheduleDate }),
        25,
      ),
    );
    setComposeBusy(false);
    if (!res.ok) {
      setComposeError(t('createFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const createdId = res.data?.message_id;
    toast.ok(t('created', { id: createdId ?? '—' }));
    setComposeOpen(false);
    void loadScheduled(chatId);
  };

  const columns: ColumnsType<Message> = [
    {
      title: t('columns.id'),
      dataIndex: 'message_id',
      width: 100,
      render: (value: number) => <span className="mono">#{value}</span>,
    },
    {
      title: t('columns.time'),
      dataIndex: 'date',
      width: 190,
      render: (value?: number) => {
        if (value === ONLINE_WHEN_ONLINE) {
          return <Tag color="blue">{t('onlineWhenOnline')}</Tag>;
        }
        if (!value) {
          return <Typography.Text type="secondary">{t('timeUnspecified')}</Typography.Text>;
        }
        return <span>{fmtTime(value)}</span>;
      },
    },
    {
      title: t('columns.content'),
      key: 'content',
      render: (_, msg) => (
        <div style={{ minWidth: 0 }}>
          {msg.text ? (
            <Typography.Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {msg.text}
            </Typography.Paragraph>
          ) : (
            <Typography.Text type="secondary">{t('emptyMessage')}</Typography.Text>
          )}
          {msg.has_media && (
            <Tag color="purple" style={{ marginTop: 4 }}>
              {t('mediaMessage')}
            </Tag>
          )}
        </div>
      ),
    },
    {
      title: t('columns.actions'),
      key: 'actions',
      width: 290,
      render: (_, msg) => (
        <Flex gap={6} wrap>
          <Button
            size="small"
            type="primary"
            ghost
            icon={<Send size={12} />}
            loading={busyId === msg.message_id}
            onClick={() => void sendNow(msg)}
          >
            {t('sendNow')}
          </Button>
          <Tooltip title={msg.text ? '' : t('editTextOnly')}>
            <Button
              size="small"
              icon={<Pencil size={12} />}
              disabled={!msg.text || busyId === msg.message_id}
              onClick={() => openEdit(msg)}
            >
              {t('edit')}
            </Button>
          </Tooltip>
          <Button
            size="small"
            danger
            icon={<Trash2 size={12} />}
            disabled={busyId === msg.message_id}
            onClick={() => void removeMessage(msg)}
          >
            {t('delete')}
          </Button>
        </Flex>
      ),
    },
  ];

  return (
    <Flex vertical gap={14}>
      <Card
        title={
          <Flex align="center" gap={8}>
            <CalendarClock size={16} />
            {t('title')}
          </Flex>
        }
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
          {t('subtitle')}
        </Typography.Paragraph>
        <Flex wrap gap={10} align="center">
          <div style={{ minWidth: 260, flex: '0 1 420px' }}>
            <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
              {t('chatLabel')}
            </Typography.Text>
            <Select
              showSearch
              allowClear
              optionFilterProp="label"
              style={{ width: '100%' }}
              value={chatId || undefined}
              onChange={(value) => setChatId(value || '')}
              placeholder={t('chatPlaceholder')}
              loading={chatsLoading}
              options={chats.map((item) => ({
                value: item.chat_id,
                label: `${item.title || item.chat_id} · ${chatTypeLabel(item.type)}`,
              }))}
            />
          </div>
          <Button
            icon={<RefreshCw size={14} />}
            loading={chatsLoading}
            onClick={() => void loadChats()}
            style={{ alignSelf: 'flex-end' }}
          >
            {t('refreshChats')}
          </Button>
        </Flex>
        {chatsError && <Alert type="error" showIcon message={chatsError} style={{ marginTop: 10 }} />}
      </Card>

      {!chatId ? (
        <Card>
          <Empty title={t('selectHint')} />
        </Card>
      ) : (
        <Card
          title={
            <Flex align="center" gap={8} wrap>
              <span>{chatName}</span>
              <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>
                {t('total', { total })}
              </Typography.Text>
            </Flex>
          }
          extra={
            <Space wrap>
              <Button
                icon={<RefreshCw size={14} />}
                loading={loading}
                onClick={() => void loadScheduled(chatId)}
              >
                {t('refresh')}
              </Button>
              <Button type="primary" icon={<Plus size={14} />} onClick={openCompose}>
                {t('compose')}
              </Button>
            </Space>
          }
        >
          {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
          <Table<Message>
            rowKey={(msg) => msg.message_id}
            size="small"
            loading={loading}
            pagination={false}
            dataSource={messages}
            columns={columns}
            scroll={{ x: 760 }}
            locale={{ emptyText: <Empty title={t('emptyTitle')} hint={t('emptyHint')} /> }}
          />
        </Card>
      )}

      <Modal
        open={!!editTarget}
        title={editTarget ? t('editTitle', { id: editTarget.message_id }) : ''}
        onCancel={() => setEditTarget(null)}
        onOk={() => void submitEdit()}
        confirmLoading={editBusy}
        okText={t('editOk')}
        cancelText={t('common:common.cancel')}
      >
        <Flex vertical gap={10}>
          {editError && <Alert type="error" showIcon message={editError} />}
          <Input.TextArea
            rows={4}
            value={editText}
            onChange={(event) => setEditText(event.target.value)}
            placeholder={t('editPlaceholder')}
          />
        </Flex>
      </Modal>

      <Modal
        open={composeOpen}
        title={t('composeTitle', { chat: chatName })}
        onCancel={() => setComposeOpen(false)}
        onOk={() => void submitCompose()}
        confirmLoading={composeBusy}
        okText={t('composeSubmit')}
        cancelText={t('common:common.cancel')}
      >
        <Flex vertical gap={12}>
          {composeError && <Alert type="error" showIcon message={composeError} />}
          <div>
            <Typography.Text>{t('composeTextLabel')}</Typography.Text>
            <Input.TextArea
              rows={4}
              value={composeText}
              onChange={(event) => setComposeText(event.target.value)}
              placeholder={t('composeTextPlaceholder')}
              style={{ marginTop: 6 }}
            />
          </div>
          <div>
            <Typography.Text>{t('composeTimeLabel')}</Typography.Text>
            <DatePicker
              showTime={{ format: 'HH:mm' }}
              format="YYYY-MM-DD HH:mm"
              value={composeTime}
              onChange={(value) => setComposeTime(value)}
              disabledDate={(current) => !!current && current < dayjs().startOf('day')}
              style={{ width: '100%', marginTop: 6 }}
            />
          </div>
        </Flex>
      </Modal>
    </Flex>
  );
}
