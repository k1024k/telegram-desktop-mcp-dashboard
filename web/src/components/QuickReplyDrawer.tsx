import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Divider, Drawer, Empty, Flex, Input, List, Popconfirm, Tag, Typography } from 'antd';
import { CornerDownLeft, MessageSquareText, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { control } from '../api';
import { useToast } from './Toast';

export interface QuickReply {
  id: string;
  title: string;
  text: string;
  createdAt: number;
}

const STORAGE_KEY = 'tdmcp.quickReplies';

export function loadQuickReplies(): QuickReply[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.text === 'string' && item.text.trim() !== '')
      .map((item, index) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `qr_${index}`,
        title: typeof item.title === 'string' ? item.title : '',
        text: String(item.text),
        createdAt: Number(item.createdAt) || 0,
      }));
  } catch {
    return [];
  }
}

function persistQuickReplies(list: QuickReply[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* localStorage 不可用时忽略（仅内存生效） */
  }
}

interface Props {
  open: boolean;
  onClose: () => void;
  onPick: (text: string) => void;
  accountIndex?: number | null;
}

export function QuickReplyDrawer({ open, onClose, onPick, accountIndex }: Props) {
  const { t } = useTranslation(['chats', 'common']);
  const toast = useToast();
  const [list, setList] = useState<QuickReply[]>([]);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  // 服务端快捷回复（get_quick_replies / get_quick_reply_messages）
  const [serverList, setServerList] = useState<any[] | null>(null);
  const [serverCount, setServerCount] = useState(0);
  const [serverLoading, setServerLoading] = useState(false);
  const [serverError, setServerError] = useState('');
  const [serverOpenId, setServerOpenId] = useState<string | null>(null);
  const [serverMessages, setServerMessages] = useState<any[]>([]);
  const [serverMessagesLoading, setServerMessagesLoading] = useState('');
  const [serverMessagesError, setServerMessagesError] = useState('');

  const serverArgs = (): Record<string, any> => {
    const args: Record<string, any> = {};
    if (accountIndex !== null && accountIndex !== undefined) args.account_index = accountIndex;
    return args;
  };

  const loadServerReplies = async () => {
    setServerLoading(true);
    setServerError('');
    const res = await control<{ quick_replies?: any[]; count?: number }>(
      'get_quick_replies',
      serverArgs(),
      20,
    );
    setServerLoading(false);
    if (!res.ok) {
      setServerError(t('quickReplies.serverLoadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const items = res.result?.quick_replies || [];
    setServerList(items);
    setServerCount(res.result?.count ?? items.length);
  };

  const loadServerMessages = async (item: any) => {
    const key = String(item.shortcut_id ?? item.shortcut ?? '');
    if (serverOpenId === key) {
      setServerOpenId(null);
      setServerMessages([]);
      setServerMessagesError('');
      return;
    }
    setServerOpenId(key);
    setServerMessages([]);
    setServerMessagesError('');
    setServerMessagesLoading(key);
    const args: Record<string, any> = { ...serverArgs(), limit: 20 };
    const numeric = Number(item.shortcut_id);
    args.shortcut_id =
      Number.isFinite(numeric) && String(item.shortcut_id ?? '').trim() !== '' ? numeric : item.shortcut_id;
    const res = await control<{ messages?: any[] }>('get_quick_reply_messages', args, 20);
    setServerMessagesLoading('');
    if (!res.ok) {
      setServerMessagesError(
        t('quickReplies.serverMessagesFailed', { error: res.error || t('common:common.unknownError') }),
      );
      return;
    }
    setServerMessages(res.result?.messages || []);
  };

  const messageText = (msg: any): string => String(msg?.text ?? msg?.caption ?? msg?.message ?? '').trim();
  const messageMedia = (msg: any): string => {
    const type = msg?.media?.type || msg?.type || '';
    return typeof type === 'string' ? type : '';
  };

  useEffect(() => {
    if (open) {
      setList(loadQuickReplies());
      setEditingId(null);
      setTitle('');
      setText('');
      setServerOpenId(null);
      setServerMessages([]);
      setServerMessagesError('');
      void loadServerReplies();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, accountIndex]);

  const save = (next: QuickReply[]) => {
    setList(next);
    persistQuickReplies(next);
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setText('');
  };

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) {
      toast.warn(t('quickReplies.textRequired'));
      return;
    }
    const cleanTitle = title.trim();
    if (editingId) {
      save(list.map((item) => (item.id === editingId ? { ...item, title: cleanTitle, text } : item)));
      toast.ok(t('quickReplies.updated'));
      resetForm();
      return;
    }
    const item: QuickReply = {
      id: `qr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      text,
      createdAt: Date.now(),
    };
    save([item, ...list]);
    toast.ok(t('quickReplies.added'));
    resetForm();
  };

  const startEdit = (item: QuickReply) => {
    setEditingId(item.id);
    setTitle(item.title);
    setText(item.text);
  };

  const remove = (item: QuickReply) => {
    save(list.filter((entry) => entry.id !== item.id));
    if (editingId === item.id) resetForm();
    toast.ok(t('quickReplies.deleted'));
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={440}
      title={
        <Flex align="center" gap={8}>
          <MessageSquareText size={16} />
          <span>{t('quickReplies.title')}</span>
        </Flex>
      }
    >
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 14 }}>
        {t('quickReplies.subtitle')}
      </Typography.Paragraph>

      <Flex vertical gap={8} style={{ marginBottom: 18 }}>
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('quickReplies.titleLabel')}
        </Typography.Text>
        <Input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t('quickReplies.titlePlaceholder')}
          maxLength={60}
        />
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('quickReplies.textLabel')}
        </Typography.Text>
        <Input.TextArea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t('quickReplies.textPlaceholder')}
          autoSize={{ minRows: 3, maxRows: 8 }}
        />
        <Flex gap={8} style={{ marginTop: 4 }}>
          <Button type="primary" icon={editingId ? <Pencil size={13} /> : <Plus size={14} />} onClick={submit}>
            {editingId ? t('quickReplies.update') : t('quickReplies.add')}
          </Button>
          {editingId && (
            <Button icon={<X size={14} />} onClick={resetForm}>
              {t('quickReplies.cancelEdit')}
            </Button>
          )}
        </Flex>
      </Flex>

      <List
        dataSource={list}
        locale={{
          emptyText: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <div style={{ fontSize: 12.5 }}>
                  <div>{t('quickReplies.empty')}</div>
                  <div style={{ color: 'var(--muted)', marginTop: 4 }}>{t('quickReplies.emptyHint')}</div>
                </div>
              }
            />
          ),
        }}
        renderItem={(item) => (
          <List.Item
            key={item.id}
            style={{ alignItems: 'flex-start', gap: 8 }}
            actions={[
              <Button
                key="pick"
                size="small"
                type="primary"
                ghost
                icon={<CornerDownLeft size={12} />}
                onClick={() => onPick(item.text)}
              >
                {t('quickReplies.pick')}
              </Button>,
              <Button key="edit" size="small" type="text" icon={<Pencil size={12} />} onClick={() => startEdit(item)}>
                {t('quickReplies.edit')}
              </Button>,
              <Popconfirm
                key="delete"
                title={t('quickReplies.deleteConfirm')}
                okText={t('common:common.delete')}
                cancelText={t('common:common.cancel')}
                okButtonProps={{ danger: true }}
                onConfirm={() => remove(item)}
              >
                <Button size="small" type="text" danger icon={<Trash2 size={12} />}>
                  {t('quickReplies.delete')}
                </Button>
              </Popconfirm>,
            ]}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              {item.title && (
                <Typography.Text strong style={{ display: 'block', marginBottom: 2 }}>
                  {item.title}
                </Typography.Text>
              )}
              <Typography.Paragraph
                type="secondary"
                style={{ marginBottom: 0, fontSize: 12.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                ellipsis={{ rows: 4, expandable: true, symbol: '…' }}
              >
                {item.text}
              </Typography.Paragraph>
            </div>
          </List.Item>
        )}
      />

      <Divider style={{ margin: '18px 0 14px' }} />
      <Flex align="center" justify="space-between" gap={8} style={{ marginBottom: 6 }}>
        <Flex align="center" gap={8}>
          <Typography.Text strong>{t('quickReplies.serverTitle')}</Typography.Text>
          {serverList && <Tag>{t('quickReplies.serverCount', { n: serverCount })}</Tag>}
        </Flex>
        <Button
          size="small"
          icon={<RefreshCw size={12} />}
          loading={serverLoading}
          onClick={() => void loadServerReplies()}
        >
          {t('quickReplies.serverRefresh')}
        </Button>
      </Flex>
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 10 }}>
        {t('quickReplies.serverHint')}
      </Typography.Paragraph>
      {serverError && <Alert type="error" showIcon message={serverError} style={{ marginBottom: 10 }} />}
      {serverList && serverList.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            <div style={{ fontSize: 12.5 }}>
              <div>{t('quickReplies.serverEmpty')}</div>
              <div style={{ color: 'var(--muted)', marginTop: 4 }}>{t('quickReplies.serverEmptyHint')}</div>
            </div>
          }
        />
      ) : serverList ? (
        <List
          size="small"
          dataSource={serverList}
          rowKey={(item: any) => String(item.shortcut_id ?? item.shortcut ?? '')}
          renderItem={(item: any, index: number) => {
            const key = String(item.shortcut_id ?? item.shortcut ?? index);
            const openItem = serverOpenId === key;
            return (
              <List.Item style={{ display: 'block' }}>
                <Flex align="center" wrap gap={8}>
                  <Typography.Text strong className="mono">
                    #{item.shortcut ?? item.shortcut_id ?? '—'}
                  </Typography.Text>
                  {item.shortcut_id !== undefined && (
                    <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                      id {item.shortcut_id}
                    </Typography.Text>
                  )}
                  <Tag>{t('quickReplies.serverMsgCount', { n: item.count ?? 0 })}</Tag>
                  {item.top_message && (
                    <Tag>{t('quickReplies.serverTopMessage', { id: item.top_message })}</Tag>
                  )}
                  <span style={{ flex: 1 }} />
                  <Button
                    size="small"
                    loading={serverMessagesLoading === key}
                    onClick={() => void loadServerMessages(item)}
                  >
                    {openItem ? t('quickReplies.serverHideMessages') : t('quickReplies.serverShowMessages')}
                  </Button>
                </Flex>
                {openItem && (
                  <Flex vertical gap={6} style={{ marginTop: 8 }}>
                    {serverMessagesError && <Alert type="error" showIcon message={serverMessagesError} />}
                    {serverMessages.length === 0 && !serverMessagesError ? (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {t('quickReplies.serverNoMessages')}
                      </Typography.Text>
                    ) : (
                      serverMessages.map((msg: any, mi: number) => {
                        const textValue = messageText(msg);
                        const media = messageMedia(msg);
                        return (
                          <Flex
                            key={`${msg.message_id ?? mi}`}
                            align="center"
                            gap={8}
                            wrap
                            style={{ padding: '6px 8px', border: '1px solid var(--line-soft)', borderRadius: 6 }}
                          >
                            {media && <Tag>{media}</Tag>}
                            <Typography.Text
                              style={{
                                flex: 1,
                                minWidth: 120,
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                                fontSize: 12.5,
                              }}
                            >
                              {textValue || t('quickReplies.serverMediaOnly')}
                            </Typography.Text>
                            <Button
                              size="small"
                              type="primary"
                              ghost
                              icon={<CornerDownLeft size={12} />}
                              disabled={!textValue}
                              onClick={() => onPick(textValue)}
                            >
                              {t('quickReplies.pick')}
                            </Button>
                          </Flex>
                        );
                      })
                    )}
                  </Flex>
                )}
              </List.Item>
            );
          }}
        />
      ) : null}
    </Drawer>
  );
}
