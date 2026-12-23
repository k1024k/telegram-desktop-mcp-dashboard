import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, Checkbox, Col, Flex, Input, List, Modal, Row, Select, Space, Spin, Table, Tag, Tooltip, Typography } from 'antd';
import type { TableProps } from 'antd';
import { Database, Download, ExternalLink, RefreshCw, Search, Trash2 } from 'lucide-react';
import { archiveExportUrl, deleteArchiveChat, getArchive, getArchiveChats, syncOfflineArchive } from '../api';
import { ChatAvatar } from '../components/ChatAvatar';
import { useConfirm } from '../components/Confirm';
import { useToast } from '../components/Toast';
import { Empty, StatCard } from '../components/ui';
import { useApp } from '../state/AppContext';
import type { ArchiveChatSummary, ArchiveData, ArchivedMessage } from '../types';
import { chatTypeLabel, fmtAgo, fmtBytes, fmtNum, fmtTime } from '../utils';

const PAGE_SIZES = [20, 50, 100];

export function ArchivePage() {
  const { t } = useTranslation(['archive', 'common']);
  const { accounts, reloadKey, openChat } = useApp();
  const toast = useToast();
  const confirm = useConfirm();

  const [data, setData] = useState<ArchiveData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [keyword, setKeyword] = useState('');
  const [appliedKeyword, setAppliedKeyword] = useState('');
  const [chat, setChat] = useState('');
  const [appliedChat, setAppliedChat] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [auto, setAuto] = useState(true);
  const [syncing, setSyncing] = useState(false);

  // 按会话清理
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupChats, setCleanupChats] = useState<ArchiveChatSummary[]>([]);
  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [cleanupError, setCleanupError] = useState('');
  const [cleanupBusy, setCleanupBusy] = useState('');

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const res = await getArchive({
        q: appliedKeyword,
        chat: appliedChat,
        accountIndex: accountFilter === 'all' ? null : Number(accountFilter),
        status: statusFilter,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      if (!silent) setLoading(false);
      if (res.error || res.ok === false) {
        setError(res.error || t('loadFailed'));
        return;
      }
      setError('');
      setData(res);
    },
    [appliedKeyword, appliedChat, accountFilter, statusFilter, page, pageSize, t],
  );

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    if (!auto) return;
    const timer = window.setInterval(() => {
      void load(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [auto, load]);

  const applyKeyword = (value: string) => {
    setAppliedKeyword(value.trim());
    setPage(1);
  };

  const applyChat = (value: string) => {
    setAppliedChat(value.trim());
    setPage(1);
  };

  const resetFilters = () => {
    setKeyword('');
    setAppliedKeyword('');
    setChat('');
    setAppliedChat('');
    setStatusFilter('all');
    setAccountFilter('all');
    setPage(1);
  };

  const syncOffline = async () => {
    setSyncing(true);
    try {
      const res = await syncOfflineArchive({ accountIndex: accountFilter === 'all' ? null : Number(accountFilter) });
      if (!res.ok) {
        toast.error(t('syncFailed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      const result = res.result || {};
      toast.ok(t('syncDone', { n: result.count ?? 0, scanned: result.scanned_chats ?? '-' }));
      window.setTimeout(() => {
        void load(true);
      }, 1200);
    } finally {
      setSyncing(false);
    }
  };

  const collector = data?.collector;

  const loadCleanupChats = useCallback(async () => {
    setCleanupLoading(true);
    setCleanupError('');
    const res = await getArchiveChats();
    setCleanupLoading(false);
    if (!res.ok) {
      setCleanupError(t('cleanupLoadFailed', { error: res.error || t('common:common.unknownError') }));
      setCleanupChats([]);
      return;
    }
    setCleanupChats(res.chats || []);
  }, [t]);

  const openCleanup = () => {
    setCleanupOpen(true);
    void loadCleanupChats();
  };

  const cleanupOne = async (row: ArchiveChatSummary) => {
    const key = `${row.account_index}:${row.chat_id}`;
    const ok = await confirm({
      title: t('cleanupConfirmTitle'),
      message: t('cleanupConfirmMessage', {
        title: row.chat_title || row.chat_id,
        account: row.account_index,
        count: row.count,
        deleted: row.deleted,
      }),
      danger: true,
    });
    if (!ok) return;
    setCleanupBusy(key);
    const res = await deleteArchiveChat({ chat: row.chat_id, accountIndex: row.account_index });
    setCleanupBusy('');
    if (!res.ok) {
      toast.error(t('cleanupFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    toast.ok(t('cleanupDone', { removed: res.removed ?? 0 }));
    void loadCleanupChats();
    void load(true);
  };

  const exportCurrent = () => {
    const url = archiveExportUrl({
      q: appliedKeyword,
      chat: appliedChat,
      accountIndex: accountFilter === 'all' ? null : Number(accountFilter),
      status: statusFilter,
    });
    toast.info(t('exportStarted'));
    window.location.href = url;
  };
  const statusOptions = useMemo(
    () => [
      { value: 'all', label: t('filters.status.all') },
      { value: 'deleted', label: t('filters.status.deleted') },
      { value: 'kept', label: t('filters.status.kept') },
    ],
    [t],
  );
  const accountOptions = useMemo(
    () => [
      { value: 'all', label: t('filters.allAccounts') },
      ...accounts.map((account) => ({
        value: String(account.index),
        label: `#${account.index} · ${account.name || account.user_id || t('common:common.notLoggedIn')}`,
      })),
    ],
    [accounts, t],
  );

  const columns: TableProps<ArchivedMessage>['columns'] = [
    {
      title: t('table.status'),
      dataIndex: 'deleted',
      key: 'deleted',
      width: 92,
      render: (deleted: boolean) =>
        deleted ? <Tag color="red">{t('table.deleted')}</Tag> : <Tag color="green">{t('table.kept')}</Tag>,
    },
    {
      title: t('table.time'),
      dataIndex: 'date',
      key: 'date',
      width: 160,
      render: (date: number) => (
        <span className="mono" style={{ fontSize: 12 }}>
          {fmtTime(date)}
        </span>
      ),
    },
    {
      title: t('table.chat'),
      key: 'chat',
      width: 230,
      render: (_: unknown, record) => (
        <Flex align="center" gap={8} style={{ minWidth: 0 }}>
          <ChatAvatar
            chatId={record.chat_id}
            title={record.chat_title}
            type={record.chat_type}
            accountIndex={record.account_index}
            size={28}
          />
          <div style={{ minWidth: 0 }}>
            <div className="ellipsis" style={{ fontWeight: 500 }}>
              {record.chat_title || record.chat_id}
            </div>
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
              #{record.account_index} · {chatTypeLabel(record.chat_type)}
              {record.chat_username ? ` · @${record.chat_username}` : ''}
            </Typography.Text>
          </div>
        </Flex>
      ),
    },
    {
      title: t('table.sender'),
      key: 'sender',
      width: 170,
      render: (_: unknown, record) => (
        <div style={{ minWidth: 0 }}>
          <Flex align="center" gap={4}>
            <span className="ellipsis">{record.from_name || '—'}</span>
            {record.out && (
              <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                {t('table.outgoing')}
              </Tag>
            )}
          </Flex>
          {record.from_username && (
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
              @{record.from_username}
            </Typography.Text>
          )}
        </div>
      ),
    },
    {
      title: t('table.content'),
      key: 'content',
      render: (_: unknown, record) => {
        const text = record.text || (record.has_media ? t('table.mediaOnly') : '—');
        const clipped = text.length > 280 ? `${text.slice(0, 280)}…` : text;
        return (
          <div style={{ minWidth: 0 }}>
            {record.has_media && <Tag style={{ marginBottom: 4 }}>{t('table.media')}</Tag>}
            <Tooltip title={record.text && record.text.length > 280 ? record.text : undefined}>
              <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.5 }}>{clipped}</div>
            </Tooltip>
          </div>
        );
      },
    },
    {
      title: t('table.deletedAt'),
      dataIndex: 'deleted_at',
      key: 'deleted_at',
      width: 160,
      render: (ts: number | undefined, record) =>
        record.deleted && ts ? (
          <span className="mono" style={{ fontSize: 12 }}>
            {fmtTime(ts)}
          </span>
        ) : (
          '—'
        ),
    },
    {
      title: t('table.actions'),
      key: 'actions',
      width: 88,
      render: (_: unknown, record) => (
        <Tooltip title={t('openHint')}>
          <Button
            size="small"
            type="link"
            style={{ padding: '0 4px' }}
            icon={<ExternalLink size={13} />}
            onClick={() =>
              openChat({
                chat_id: record.chat_id,
                title: record.chat_title || record.chat_id,
                type: record.chat_type || 'unknown',
                username: record.chat_username,
                message_id: record.message_id,
              })
            }
          >
            {t('open')}
          </Button>
        </Tooltip>
      ),
    },
  ];

  return (
    <Flex vertical gap={14}>
      <Row gutter={[12, 12]}>
        <Col xs={12} md={6}>
          <StatCard label={t('stat.total')} value={data ? fmtNum(data.total) : '—'} sub={t('stat.totalSub')} />
        </Col>
        <Col xs={12} md={6}>
          <StatCard
            label={t('stat.deleted')}
            value={data ? fmtNum(data.deleted) : '—'}
            sub={t('stat.deletedSub')}
            tone={(data?.deleted ?? 0) > 0 ? 'warn' : undefined}
          />
        </Col>
        <Col xs={12} md={6}>
          <StatCard label={t('stat.kept')} value={data ? fmtNum(data.kept) : '—'} sub={t('stat.keptSub')} />
        </Col>
        <Col xs={12} md={6}>
          <StatCard label={t('stat.size')} value={data ? fmtBytes(data.size_bytes) : '—'} sub={t('stat.sizeSub')} />
        </Col>
      </Row>

      <Card
        title={
          <span>
            <Database size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />
            {t('collector.title')}
          </span>
        }
        extra={
          <Space wrap size={6}>
            <Checkbox checked={auto} onChange={(event) => setAuto(event.target.checked)}>
              {t('autoRefresh')}
            </Checkbox>
            <Button size="small" icon={<RefreshCw size={14} />} loading={loading} onClick={() => void load()}>
              {t('refresh')}
            </Button>
            <Button size="small" type="primary" icon={<Download size={14} />} loading={syncing} onClick={() => void syncOffline()}>
              {t('syncOffline')}
            </Button>
            <Button size="small" icon={<Download size={14} />} onClick={exportCurrent}>
              {t('exportJson')}
            </Button>
            <Button size="small" danger icon={<Trash2 size={14} />} onClick={openCleanup}>
              {t('cleanup')}
            </Button>
          </Space>
        }
      >
        <Flex wrap align="center" gap={10} style={{ fontSize: 12.5 }}>
          <Tag
            color={collector?.running ? (collector?.connected ? 'green' : 'orange') : 'default'}
            style={{ marginInlineEnd: 0 }}
          >
            {collector?.running
              ? collector?.connected
                ? t('collector.connected')
                : t('collector.disconnected')
              : t('collector.stopped')}
          </Tag>
          <Typography.Text type="secondary">
            {t('collector.since')}
            <span className="mono">#{collector?.since_id ?? 0}</span>
          </Typography.Text>
          <Typography.Text type="secondary">
            {t('collector.epoch')}
            <span className="mono">{collector?.epoch || '—'}</span>
          </Typography.Text>
          <Typography.Text type="secondary">
            {t('collector.lastEvent')}
            <span className="mono">
              {collector?.last_event_at ? `${fmtTime(collector.last_event_at)} (${fmtAgo(collector.last_event_at)})` : '—'}
            </span>
          </Typography.Text>
          <Typography.Text type="secondary">
            {t('collector.lastPoll')}
            <span className="mono">{collector?.last_poll_at ? fmtAgo(collector.last_poll_at) : '—'}</span>
          </Typography.Text>
        </Flex>
        <Flex wrap gap={12} style={{ fontSize: 12.5, marginTop: 8 }}>
          <Typography.Text type="secondary">{t('collector.processed', { n: fmtNum(collector?.events_processed) })}</Typography.Text>
          <Typography.Text type="secondary">{t('collector.applied', { n: fmtNum(collector?.messages_applied) })}</Typography.Text>
          {(collector?.dropped_count ?? 0) > 0 && (
            <Typography.Text type="warning">{t('collector.dropped', { n: fmtNum(collector?.dropped_count) })}</Typography.Text>
          )}
        </Flex>
        {collector?.last_error && (
          <div style={{ marginTop: 10 }}>
            <Alert type="warning" showIcon message={t('collector.error')} />
          </div>
        )}
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '10px 0 0' }}>
          {t('collector.hint')}
        </Typography.Paragraph>
        <Typography.Text type="secondary" className="mono" style={{ fontSize: 12 }}>
          {t('collector.path', { path: data?.path || collector?.data_dir || '—' })}
        </Typography.Text>
      </Card>

      <Card
        title={
          <span>
            <Search size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />
            {t('filters.title')}
          </span>
        }
      >
        <Flex wrap gap={10} align="center">
          <Input
            allowClear
            value={keyword}
            onChange={(event) => {
              const next = event.target.value;
              setKeyword(next);
              if (!next) applyKeyword('');
            }}
            onPressEnter={() => applyKeyword(keyword)}
            placeholder={t('filters.keywordPlaceholder')}
            style={{ width: 260 }}
          />
          <Input
            allowClear
            value={chat}
            onChange={(event) => {
              const next = event.target.value;
              setChat(next);
              if (!next) applyChat('');
            }}
            onPressEnter={() => applyChat(chat)}
            placeholder={t('filters.chatPlaceholder')}
            style={{ width: 220 }}
          />
          <Select
            value={statusFilter}
            onChange={(value) => {
              setStatusFilter(value);
              setPage(1);
            }}
            options={statusOptions}
            style={{ width: 140 }}
            aria-label={t('filters.statusLabel')}
          />
          <Select
            showSearch
            optionFilterProp="label"
            value={accountFilter}
            onChange={(value) => {
              setAccountFilter(value);
              setPage(1);
            }}
            options={accountOptions}
            style={{ width: 200 }}
            aria-label={t('filters.accountLabel')}
          />
          <Button
            type="primary"
            icon={<Search size={14} />}
            onClick={() => {
              applyKeyword(keyword);
              applyChat(chat);
            }}
          >
            {t('filters.search')}
          </Button>
          <Button onClick={resetFilters}>{t('filters.reset')}</Button>
        </Flex>
      </Card>

      <Card
        title={
          <span>
            {t('common:nav.archive')}{' '}
            {data && (
              <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
                {t('table.total', { n: fmtNum(data.matched) })}
              </Typography.Text>
            )}
          </span>
        }
      >
        {error ? (
          <Alert type="error" showIcon message={error} />
        ) : (
          <Table<ArchivedMessage>
            rowKey={(record) => `${record.account_index}:${record.chat_id}:${record.message_id}`}
            size="small"
            loading={loading}
            columns={columns}
            dataSource={data?.messages || []}
            scroll={{ x: 1060 }}
            locale={{ emptyText: <Empty title={t('table.empty')} hint={t('table.emptyHint')} /> }}
            pagination={{
              current: page,
              pageSize,
              total: data?.matched ?? 0,
              showSizeChanger: true,
              pageSizeOptions: PAGE_SIZES.map(String),
              showTotal: (total) => t('table.total', { n: fmtNum(total) }),
              onChange: (nextPage, nextSize) => {
                setPage(nextPage);
                if (nextSize !== pageSize) setPageSize(nextSize);
              },
            }}
          />
        )}
      </Card>

      <Modal
        open={cleanupOpen}
        title={t('cleanupTitle')}
        width={640}
        onCancel={() => setCleanupOpen(false)}
        footer={
          <Flex justify="flex-end" gap={8}>
            <Button size="small" icon={<RefreshCw size={13} />} loading={cleanupLoading} onClick={() => void loadCleanupChats()}>
              {t('refresh')}
            </Button>
            <Button size="small" onClick={() => setCleanupOpen(false)}>
              {t('common:common.cancel')}
            </Button>
          </Flex>
        }
      >
        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12.5, marginBottom: 10 }}>
          {t('cleanupHint')}
        </Typography.Text>
        {cleanupError && <Alert type="error" showIcon message={cleanupError} style={{ marginBottom: 10 }} />}
        {cleanupLoading && cleanupChats.length === 0 ? (
          <div className="loading-box">
            <Spin size="small" />
            {t('common:common.loading')}
          </div>
        ) : cleanupChats.length === 0 && !cleanupError ? (
          <Empty title={t('cleanupEmpty')} />
        ) : (
          <List
            size="small"
            dataSource={cleanupChats}
            rowKey={(row) => `${row.account_index}:${row.chat_id}`}
            style={{ maxHeight: 420, overflowY: 'auto' }}
            renderItem={(row) => {
              const key = `${row.account_index}:${row.chat_id}`;
              return (
                <List.Item
                  actions={[
                    <Button
                      key="cleanup"
                      size="small"
                      danger
                      icon={<Trash2 size={13} />}
                      loading={cleanupBusy === key}
                      disabled={cleanupBusy !== '' && cleanupBusy !== key}
                      onClick={() => void cleanupOne(row)}
                    >
                      {t('cleanupAction')}
                    </Button>,
                  ]}
                >
                  <Flex align="center" gap={10} style={{ minWidth: 0, flex: 1 }}>
                    <ChatAvatar
                      chatId={row.chat_id}
                      title={row.chat_title}
                      type={row.chat_type}
                      accountIndex={row.account_index}
                      size={32}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="ellipsis" style={{ fontWeight: 500 }}>
                        {row.chat_title || row.chat_id}
                      </div>
                      <Flex wrap gap={8}>
                        <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                          #{row.account_index} · {chatTypeLabel(row.chat_type)}
                        </Typography.Text>
                        <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                          {t('cleanupCount')}: {fmtNum(row.count)}
                        </Typography.Text>
                        {row.deleted > 0 && (
                          <Typography.Text type="danger" style={{ fontSize: 11.5 }}>
                            {t('cleanupDeleted')}: {fmtNum(row.deleted)}
                          </Typography.Text>
                        )}
                      </Flex>
                    </div>
                  </Flex>
                </List.Item>
              );
            }}
          />
        )}
      </Modal>
    </Flex>
  );
}
