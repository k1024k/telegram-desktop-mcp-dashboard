import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Flex,
  Image,
  List,
  Modal,
  Segmented,
  Spin,
  Tooltip,
  Typography,
} from 'antd';
import { Download, FileText, Film, RefreshCw } from 'lucide-react';
import { control, mediaFileUrl, mediaThumbUrl } from '../api';
import { useToast } from './Toast';
import { Empty } from './ui';
import type { Chat, Message } from '../types';
import { fmtBytes, fmtShort, fmtTime, fetchAndSave } from '../utils';

type MediaFilter = 'photo' | 'video' | 'document';

const MEDIA_PLACEHOLDER =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="150"><rect width="200" height="150" fill="#1e2c3b"/><path d="M60 100l25-30 18 22 14-16 23 24z" fill="#4a5a6e"/><circle cx="70" cy="55" r="10" fill="#4a5a6e"/></svg>',
  );

const INFO_ORDER = [
  'type',
  'file_name',
  'size',
  'mime',
  'document_id',
  'photo_id',
  'width',
  'height',
  'duration_ms',
  'question',
  'options_count',
  'closed',
  'total_voters',
  'url',
  'title',
  'site_name',
  'first_name',
  'last_name',
  'phone',
  'user_id',
  'duration',
  'video',
  'state',
  'items_count',
  'ttl_seconds',
];

interface ChatMediaDrawerProps {
  chat: Chat | null;
  open: boolean;
  accountIndex: number | null;
  onClose: () => void;
}

export function ChatMediaDrawer({ chat, open, accountIndex, onClose }: ChatMediaDrawerProps) {
  const { t } = useTranslation(['chats', 'common']);
  const toast = useToast();
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('photo');
  const [items, setItems] = useState<Message[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const [infoOpen, setInfoOpen] = useState(false);
  const [infoTarget, setInfoTarget] = useState<Message | null>(null);
  const [infoLoading, setInfoLoading] = useState(false);
  const [infoError, setInfoError] = useState('');
  const [infoData, setInfoData] = useState<{ has_media?: boolean; media?: Record<string, any> } | null>(null);

  const reqRef = useRef(0);
  const infoReqRef = useRef(0);

  const loadMedia = useCallback(
    async (filter: MediaFilter) => {
      if (!chat) return;
      const reqId = ++reqRef.current;
      setLoading(true);
      setError('');
      const args: Record<string, any> = { chat: chat.chat_id, query: '', filter, limit: 50 };
      if (accountIndex !== null) args.account_index = accountIndex;
      const res = await control<{ messages?: Message[]; total?: number; count?: number }>('search_messages', args, 25);
      if (reqId !== reqRef.current) return;
      setLoading(false);
      if (!res.ok) {
        setItems([]);
        setTotal(0);
        setError(t('media.loadFailed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      setItems(res.result?.messages || []);
      setTotal(res.result?.total ?? res.result?.count ?? 0);
    },
    [accountIndex, chat, t],
  );

  // 切换会话或关闭抽屉时清空上一次的内容（必须放在加载 effect 之前，避免取消刚发起的请求）
  useEffect(() => {
    reqRef.current += 1;
    infoReqRef.current += 1;
    setItems([]);
    setTotal(0);
    setError('');
    setInfoOpen(false);
    setInfoTarget(null);
    setInfoData(null);
    setInfoError('');
  }, [chat?.chat_id, open]);

  useEffect(() => {
    if (!open || !chat) return;
    void loadMedia(mediaFilter);
  }, [open, chat?.chat_id, mediaFilter, accountIndex, loadMedia]);

  const downloadMedia = async (msg: Message) => {
    if (!chat) return;
    setDownloadingId(msg.message_id);
    try {
      const result = await fetchAndSave(
        mediaFileUrl(chat.chat_id, msg.message_id, { accountIndex, download: true }),
        `media_${chat.chat_id}_${msg.message_id}`,
      );
      if (!result.ok) {
        toast.error(t('media.downloadFailed', { error: result.error || t('common:common.unknownError') }));
        return;
      }
      toast.ok(t('media.downloadStarted'));
    } finally {
      setDownloadingId(null);
    }
  };

  const openMediaInfo = async (msg: Message) => {
    if (!chat) return;
    const reqId = ++infoReqRef.current;
    setInfoTarget(msg);
    setInfoOpen(true);
    setInfoLoading(true);
    setInfoError('');
    setInfoData(null);
    const args: Record<string, any> = { chat: chat.chat_id, message_id: msg.message_id };
    if (accountIndex !== null) args.account_index = accountIndex;
    const res = await control<{ has_media?: boolean; media?: Record<string, any> }>('get_media_info', args, 20);
    if (reqId !== infoReqRef.current) return;
    setInfoLoading(false);
    if (!res.ok) {
      setInfoError(t('media.infoFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setInfoData(res.result || null);
  };

  const mediaRows = (media: Record<string, any>) => {
    const rows: { key: string; label: string; value: string }[] = [];
    const labelOf = (key: string) => t(`media.infoFields.${key}`, { defaultValue: key });
    const push = (key: string, value: string) => {
      rows.push({ key, label: labelOf(key), value });
    };
    const seen = new Set<string>();
    const hasDimensions = media.width !== undefined && media.width !== null && media.height !== undefined && media.height !== null;
    const formatValue = (key: string, value: any): string => {
      if (typeof value === 'boolean') return value ? t('common:common.yes') : t('common:common.no');
      if (key === 'type') {
        const type = String(value);
        return t(`media.mediaTypes.${type}`, { defaultValue: type });
      }
      if (key === 'size') return fmtBytes(Number(value));
      if (key === 'duration_ms') return `${(Number(value) / 1000).toFixed(1)} s`;
      if (typeof value === 'object') return JSON.stringify(value);
      return String(value);
    };
    for (const key of INFO_ORDER) {
      if (key === 'width' || key === 'height') {
        if (hasDimensions && !seen.has('dimensions')) {
          seen.add('width');
          seen.add('height');
          rows.push({
            key: 'dimensions',
            label: t('media.infoFields.width') + ' × ' + t('media.infoFields.height'),
            value: `${media.width} × ${media.height}`,
          });
        } else if (media[key] !== undefined && media[key] !== null) {
          push(key, String(media[key]));
        }
        continue;
      }
      if (media[key] === undefined || media[key] === null || media[key] === '') continue;
      seen.add(key);
      push(key, formatValue(key, media[key]));
    }
    for (const key of Object.keys(media)) {
      if (seen.has(key) || media[key] === undefined || media[key] === null || media[key] === '') continue;
      push(key, formatValue(key, media[key]));
    }
    return rows;
  };

  return (
    <Drawer
      open={open && !!chat}
      width={680}
      onClose={onClose}
      title={chat ? t('media.title', { title: chat.title || chat.chat_id }) : ''}
      extra={
        <Button
          size="small"
          icon={<RefreshCw size={13} />}
          loading={loading}
          onClick={() => void loadMedia(mediaFilter)}
        >
          {t('media.refresh')}
        </Button>
      }
    >
      {chat && (
        <Flex vertical gap={12}>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {t('media.hint')}
          </Typography.Text>
          <Flex align="center" wrap gap={10}>
            <Segmented
              value={mediaFilter}
              onChange={(value) => setMediaFilter(value as MediaFilter)}
              options={[
                { value: 'photo', label: t('media.tabs.photo') },
                { value: 'video', label: t('media.tabs.video') },
                { value: 'document', label: t('media.tabs.document') },
              ]}
            />
            {!loading && (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {t('media.total', { total, count: items.length })}
              </Typography.Text>
            )}
          </Flex>

          {error && <Alert type="error" showIcon message={error} />}

          {loading ? (
            <div className="loading-box">
              <Spin size="small" />
              {t('media.loading')}
            </div>
          ) : items.length === 0 ? (
            <Empty title={t('media.empty')} />
          ) : mediaFilter === 'photo' ? (
            <Image.PreviewGroup>
              <div className="media-grid">
                {items.map((msg) => (
                  <div key={msg.message_id} className="media-card">
                    <Image
                      src={mediaThumbUrl(chat.chat_id, msg.message_id, { accountIndex })}
                      width="100%"
                      height={150}
                      style={{ objectFit: 'cover', borderRadius: 8 }}
                      fallback={MEDIA_PLACEHOLDER}
                      preview={{ mask: <span style={{ fontSize: 12 }}>{t('media.photoPreview')}</span> }}
                    />
                    <Flex align="center" gap={6} style={{ marginTop: 6 }}>
                      <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                        #{msg.message_id}
                      </Typography.Text>
                      <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                        {fmtShort(msg.date)}
                      </Typography.Text>
                      <span className="spacer" />
                      <Tooltip title={t('media.download')}>
                        <Button
                          size="small"
                          type="text"
                          icon={<Download size={14} />}
                          loading={downloadingId === msg.message_id}
                          onClick={() => void downloadMedia(msg)}
                          aria-label={t('media.download')}
                        />
                      </Tooltip>
                    </Flex>
                    {msg.text && (
                      <Typography.Paragraph ellipsis={{ rows: 2 }} style={{ marginBottom: 0, fontSize: 12.5 }}>
                        {msg.text}
                      </Typography.Paragraph>
                    )}
                  </div>
                ))}
              </div>
            </Image.PreviewGroup>
          ) : (
            <List
              dataSource={items}
              rowKey={(msg) => msg.message_id}
              renderItem={(msg) => (
                <List.Item
                  actions={[
                    <Button key="info" size="small" onClick={() => void openMediaInfo(msg)}>
                      {t('media.details')}
                    </Button>,
                    <Button
                      key="download"
                      size="small"
                      icon={<Download size={13} />}
                      loading={downloadingId === msg.message_id}
                      onClick={() => void downloadMedia(msg)}
                    >
                      {t('media.download')}
                    </Button>,
                  ]}
                >
                  <List.Item.Meta
                    avatar={
                      <div className="media-file-icon">
                        {mediaFilter === 'video' ? <Film size={18} /> : <FileText size={18} />}
                      </div>
                    }
                    title={
                      <Flex gap={8} wrap align="center">
                        <span>#{msg.message_id}</span>
                        <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>
                          {fmtTime(msg.date)}
                        </Typography.Text>
                      </Flex>
                    }
                    description={msg.text || t('messages.mediaMessage')}
                  />
                </List.Item>
              )}
            />
          )}
        </Flex>
      )}

      <Modal
        open={infoOpen}
        title={infoTarget ? t('media.detailsTitle', { id: infoTarget.message_id }) : ''}
        onCancel={() => setInfoOpen(false)}
        footer={null}
        width={540}
      >
        {infoLoading ? (
          <div className="loading-box">
            <Spin size="small" />
            {t('media.infoLoading')}
          </div>
        ) : infoError ? (
          <Alert type="error" showIcon message={infoError} />
        ) : infoData?.media ? (
          <Descriptions
            size="small"
            bordered
            column={1}
            items={mediaRows(infoData.media).map((row) => ({
              key: row.key,
              label: row.label,
              children: <span style={{ wordBreak: 'break-all' }}>{row.value}</span>,
            }))}
          />
        ) : (
          <Empty title={t('media.noInfo')} />
        )}
      </Modal>
    </Drawer>
  );
}
