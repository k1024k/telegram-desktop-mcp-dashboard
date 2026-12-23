import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Alert, Badge, Button, Card, Col, Flex, List, Progress, Row, Table, Tag, Tooltip, Typography } from 'antd';
import type { TableProps } from 'antd';
import { Play, RefreshCw, Wrench, Zap } from 'lucide-react';
import { getOverview, mcpCall, startTelegram } from '../api';
import { ChatAvatar } from '../components/ChatAvatar';
import { EventItem } from '../components/EventItem';
import { useToast } from '../components/Toast';
import { Empty, LoadingBox, Notice, StatCard } from '../components/ui';
import { useApp } from '../state/AppContext';
import type { AuditEntry, Chat, OverviewData, OverviewTrendBucket } from '../types';
import {
  chatTypeLabel,
  eventLabel,
  fmtAgo,
  fmtBytes,
  fmtMs,
  fmtNum,
  fmtPct,
  fmtShort,
  fmtTime,
} from '../utils';

function CardSub({ children }: { children: ReactNode }) {
  return (
    <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
      {children}
    </Typography.Text>
  );
}

function TrendChart({ buckets }: { buckets: OverviewTrendBucket[] }) {
  const { t } = useTranslation(['overview', 'common']);
  const W = 720;
  const H = 170;
  const PAD_TOP = 12;
  const PAD_BOTTOM = 8;
  const baseY = H - PAD_BOTTOM;
  const plotH = baseY - PAD_TOP;
  const max = Math.max(1, ...buckets.map((bucket) => Math.max(bucket.in, bucket.out)));
  const count = buckets.length;
  const xAt = (index: number) => (count <= 1 ? W / 2 : (index / (count - 1)) * W);
  const yAt = (value: number) => baseY - (value / max) * plotH;
  const linePath = (key: 'in' | 'out') =>
    buckets
      .map((bucket, index) => `${index === 0 ? 'M' : 'L'}${xAt(index).toFixed(1)},${yAt(bucket[key]).toFixed(1)}`)
      .join(' ');
  const areaPath = (key: 'in' | 'out') => `${linePath(key)} L${W},${baseY} L0,${baseY} Z`;
  const gridYs = [PAD_TOP, PAD_TOP + plotH / 2, baseY];

  return (
    <>
      <div className="trend-chart">
        <svg
          className="trend-svg"
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={t('dashboard.trendTitle')}
        >
          <defs>
            <linearGradient id="trend-in-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="trend-out-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--ok)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--ok)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {gridYs.map((y) => (
            <line
              key={y}
              x1={0}
              x2={W}
              y1={y}
              y2={y}
              stroke="var(--line-soft)"
              strokeDasharray="3 4"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path d={areaPath('in')} fill="url(#trend-in-grad)" />
          <path d={areaPath('out')} fill="url(#trend-out-grad)" />
          <path
            d={linePath('in')}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={linePath('out')}
            fill="none"
            stroke="var(--ok)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className="trend-hover">
          {buckets.map((bucket) => (
            <Tooltip
              key={bucket.t}
              title={t('dashboard.trendTooltip', {
                time: fmtShort(bucket.t),
                total: bucket.total,
                in: bucket.in,
                out: bucket.out,
              })}
            >
              <div className="trend-hover-col" data-trend-t={bucket.t}>
                <span
                  className="trend-dot in"
                  style={{ bottom: `${((bucket.in / max) * plotH * 100) / H}%` }}
                />
                <span
                  className="trend-dot out"
                  style={{ bottom: `${((bucket.out / max) * plotH * 100) / H}%` }}
                />
              </div>
            </Tooltip>
          ))}
        </div>
      </div>
      <Flex justify="space-between" className="timeline-axis">
        <span>{t('dashboard.trendAxis24h')}</span>
        <span>{t('dashboard.trendAxisNow')}</span>
      </Flex>
    </>
  );
}

export function OverviewPage() {
  const { t } = useTranslation(['overview', 'common', 'audit']);
  const { reloadKey, activeIndex, openChat, bumpReload, checkHealth, setSettingsOpen } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await getOverview();
    setData(res);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const syncOffline = async () => {
    setSyncing(true);
    try {
      const args: Record<string, any> = {};
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await mcpCall<{ count?: number }>('sync_offline_events', args, 60);
      if (!res.ok) {
        toast.error(t('syncFailed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      toast.ok(t('syncDone', { n: res.structuredContent?.count ?? 0 }));
      bumpReload();
    } finally {
      setSyncing(false);
    }
  };

  const launchTelegram = async () => {
    setStarting(true);
    try {
      const res = await startTelegram();
      if (!res.ok) {
        toast.error(t('telegramStartFailed', { error: res.error || t('common:common.unknownError') }));
        setSettingsOpen(true);
        return;
      }
      if (res.already_running) {
        toast.ok(t('common:settings.telegramAlreadyRunning'));
      } else if (res.healthy) {
        toast.ok(t('common:settings.telegramStarted'));
      } else {
        toast.warn(t('common:settings.telegramStartedPending', { pid: res.pid ?? '-' }));
      }
      await checkHealth();
      await load();
    } finally {
      setStarting(false);
    }
  };

  if (loading && !data) return <LoadingBox text={t('loading')} />;
  if (!data) return <Notice tone="bad">{t('loadFailed')}</Notice>;

  const auditColumns: TableProps<AuditEntry>['columns'] = [
    {
      title: t('auditColumns.time'),
      dataIndex: 'ts',
      key: 'ts',
      width: 180,
      render: (ts: number) => (
        <span className="mono nowrap" style={{ fontSize: 12.5 }}>
          {fmtTime(ts)}
        </span>
      ),
    },
    {
      title: t('auditColumns.command'),
      dataIndex: 'command',
      key: 'command',
      render: (command: string) => <span className="mono">{command}</span>,
    },
    {
      title: t('auditColumns.status'),
      dataIndex: 'ok',
      key: 'ok',
      width: 90,
      render: (ok: boolean) => (
        <Tag color={ok ? 'green' : 'red'} style={{ marginInlineEnd: 0 }}>
          {ok ? t('common:common.ok') : t('common:common.fail')}
        </Tag>
      ),
    },
    {
      title: t('auditColumns.duration'),
      dataIndex: 'duration_ms',
      key: 'duration_ms',
      align: 'right',
      width: 100,
      render: (ms: number) => fmtMs(ms),
    },
  ];

  const status = data.status?.ok ? data.status.result : undefined;
  const accounts = data.accounts?.ok ? data.accounts.result?.accounts || [] : [];
  const loggedIn = accounts.filter((item) => item.logged_in).length;
  const unreadChats: Chat[] = data.unread?.ok ? data.unread.structuredContent?.chats || [] : [];
  const unreadTotal = data.unread?.ok ? data.unread.structuredContent?.total ?? unreadChats.length : 0;
  const cursor = data.cursor?.ok ? data.cursor.result : undefined;
  const events = data.events?.ok ? data.events.result?.events || [] : [];
  const audit = data.audit;
  const summary = audit?.summary;
  const archive = data.archive || null;
  const trend = archive?.trend || [];
  const trendTotal = trend.reduce((sum, bucket) => sum + bucket.total, 0);
  const trendIn = trend.reduce((sum, bucket) => sum + bucket.in, 0);
  const trendOut = trend.reduce((sum, bucket) => sum + bucket.out, 0);
  const eventTypes = archive?.event_types || [];
  const eventTypeTotal = eventTypes.reduce((sum, item) => sum + item.count, 0);
  const eventTypeMax = Math.max(1, ...eventTypes.map((item) => item.count));
  const collector = archive?.collector;
  const topChats = archive?.top_chats || [];
  const auditTimeline = audit?.timeline || [];
  const auditTimelineMax = Math.max(1, ...auditTimeline.map((bucket) => bucket.total));
  const uidText = status?.active_account?.user_id
    ? t('loggedInUid', { uid: status.active_account.user_id })
    : t('common:common.notLoggedIn');

  return (
    <Flex vertical gap={14}>
      <Card>
        <Flex justify="space-between" align="flex-start" wrap gap={12}>
          <Flex align="center" gap={14}>
            <ChatAvatar
              chatId={status?.active_account?.user_id}
              title={status?.active_account?.name || 'T'}
              accountIndex={activeIndex}
              size={48}
            />
            <div>
              <Flex align="center" wrap gap={8}>
                <Typography.Text strong style={{ fontSize: 16 }}>
                  {status?.active_account?.name || t('notLoggedIn')}
                </Typography.Text>
                {status?.active_account?.username && (
                  <Typography.Text type="secondary">@{status.active_account.username}</Typography.Text>
                )}
                {status?.passcode_locked && <Tag color="red">{t('passcodeLocked')}</Tag>}
                {status && <Tag color={status.started ? 'green' : 'gold'}>{status.started ? t('started') : t('stopped')}</Tag>}
              </Flex>
              <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block', marginTop: 3 }}>
                {status
                  ? t('subtitle', {
                      app: status.app || 'Telegram Desktop',
                      version: status.version || '',
                      index: status.active_account_index ?? '-',
                      uid: uidText,
                    })
                  : data.status?.error || t('statusFailed')}
              </Typography.Text>
            </div>
          </Flex>
          <Flex wrap gap={8}>
            <Button size="small" icon={<RefreshCw size={14} />} loading={loading} onClick={() => void load()}>
              {t('refresh')}
            </Button>
            {!data.health?.ok && (
              <Button size="small" icon={<Play size={14} />} loading={starting} onClick={() => void launchTelegram()}>
                {t('startTelegram')}
              </Button>
            )}
            <Button size="small" icon={<Zap size={14} />} loading={syncing} onClick={() => void syncOffline()}>
              {t('syncOffline')}
            </Button>
            <Button size="small" type="primary" icon={<Wrench size={14} />} onClick={() => navigate('/tools')}>
              {t('openTools')}
            </Button>
          </Flex>
        </Flex>
        {!data.health?.ok && (
          <div style={{ marginTop: 12 }}>
            <Notice tone="bad">
              {t('healthFailed', { error: data.health?.error || t('cannotConnect'), url: data.health?.url })}
            </Notice>
          </div>
        )}
      </Card>

      <Row gutter={[14, 14]}>
        <Col xs={24} sm={12} xl={6}>
          <StatCard
            label={t('stat.accounts')}
            value={data.accounts?.ok ? `${loggedIn} / ${accounts.length}` : '—'}
            sub={
              data.accounts?.ok
                ? t('stat.accountsSub', { index: status?.active_account_index ?? '-' })
                : data.accounts?.error
            }
            tone="accent"
          />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <StatCard
            label={t('stat.unreadChats')}
            value={data.unread?.ok ? fmtNum(unreadTotal) : '—'}
            sub={
              data.unread?.ok
                ? t('stat.unreadSub', { n: unreadChats.length })
                : data.unread?.error || t('stat.unreadFailed')
            }
            tone={unreadTotal > 0 ? 'warn' : undefined}
          />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <StatCard
            label={t('stat.eventBuffer')}
            value={cursor ? fmtNum(cursor.buffered_count) : '—'}
            sub={
              cursor
                ? t('stat.eventBufferSub', {
                    head: cursor.head_event_id,
                    oldest: cursor.oldest_event_id ?? '-',
                    dropped: cursor.dropped_count ?? 0,
                  })
                : data.cursor?.error || t('stat.cursorFailed')
            }
          />
        </Col>
        <Col xs={24} sm={12} xl={6}>
          <StatCard
            label={t('stat.auditRequests')}
            value={audit?.exists ? fmtNum(summary?.total) : '—'}
            sub={
              audit?.exists
                ? t('stat.auditSub', {
                    rate: fmtPct(summary?.success_rate),
                    avg: fmtMs(summary?.avg_ms),
                    fail: fmtNum(summary?.fail),
                  })
                : t('stat.auditMissing')
            }
            tone={audit?.exists && (summary?.fail ?? 0) > 0 ? 'warn' : undefined}
          />
        </Col>
      </Row>

      <Row gutter={[14, 14]}>
        <Col xs={24} lg={12}>
          <Card
            title={
              <span>
                {t('unreadCard.title')} <CardSub>unread &gt; 0</CardSub>
              </span>
            }
            extra={
              <Button type="link" size="small" onClick={() => navigate('/chats')}>
                {t('unreadCard.open')}
              </Button>
            }
          >
            {!data.unread?.ok ? (
              <Notice tone="bad">{data.unread?.error || t('unreadCard.loadFailed')}</Notice>
            ) : unreadChats.length === 0 ? (
              <Empty title={t('unreadCard.emptyTitle')} hint={t('unreadCard.emptyHint')} />
            ) : (
              <List
                split={false}
                dataSource={unreadChats.slice(0, 7)}
                renderItem={(chat) => (
                  <List.Item className="chat-row" onClick={() => openChat(chat)}>
                    <ChatAvatar chatId={chat.chat_id} title={chat.title} type={chat.type} accountIndex={activeIndex} />
                    <div className="chat-row-main">
                      <div className="chat-row-top">
                        <span className="chat-row-title">{chat.title || chat.chat_id}</span>
                        <span className="chat-row-time">{fmtAgo(chat.last_message?.date)}</span>
                      </div>
                      <div className="chat-row-preview">
                        {chat.last_message?.text ||
                          (chat.last_message?.has_media ? t('mediaMessage') : chatTypeLabel(chat.type))}
                      </div>
                    </div>
                    {!!chat.unread && (
                      <Badge count={chat.unread} overflowCount={999} style={{ backgroundColor: 'var(--accent)', flex: '0 0 auto' }} />
                    )}
                  </List.Item>
                )}
              />
            )}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card
            title={
              <span>
                {t('eventsCard.title')} <CardSub>EventHub</CardSub>
              </span>
            }
            extra={
              <Button type="link" size="small" onClick={() => navigate('/events')}>
                {t('eventsCard.open')}
              </Button>
            }
          >
            {!data.events?.ok ? (
              <Notice tone="bad">{data.events?.error || data.cursor?.error || t('eventsCard.loadFailed')}</Notice>
            ) : events.length === 0 ? (
              <Empty title={t('eventsCard.emptyTitle')} hint={t('eventsCard.emptyHint')} />
            ) : (
              <Flex vertical gap={8}>
                {events
                  .slice(-5)
                  .reverse()
                  .map((ev) => (
                    <EventItem key={ev.event_id} ev={ev} />
                  ))}
              </Flex>
            )}
          </Card>
        </Col>
      </Row>

      <Row gutter={[14, 14]}>
        <Col xs={24} xl={16}>
          <Card
            style={{ height: '100%' }}
            title={
              <span>
                {t('dashboard.trendTitle')} <CardSub>{t('dashboard.trendSub')}</CardSub>
              </span>
            }
            extra={
              <Flex align="center" wrap gap={12} style={{ fontSize: 12 }}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('dashboard.trendTotal', { n: fmtNum(trendTotal) })}
                </Typography.Text>
                <span className="trend-legend">
                  <i className="trend-swatch in" />
                  {t('dashboard.trendLegendIn')} {fmtNum(trendIn)}
                </span>
                <span className="trend-legend">
                  <i className="trend-swatch out" />
                  {t('dashboard.trendLegendOut')} {fmtNum(trendOut)}
                </span>
              </Flex>
            }
          >
            {!archive || trendTotal === 0 ? (
              <Empty title={t('dashboard.trendEmpty')} />
            ) : (
              <TrendChart buckets={trend} />
            )}
          </Card>
        </Col>
        <Col xs={24} xl={8}>
          <Card
            style={{ height: '100%' }}
            title={
              <span>
                {t('dashboard.eventTypesTitle')} <CardSub>{t('dashboard.eventTypesSub')}</CardSub>
              </span>
            }
          >
            {eventTypes.length === 0 ? (
              <Empty title={t('dashboard.eventTypesEmpty')} />
            ) : (
              <Flex vertical gap={10}>
                {eventTypes.slice(0, 8).map((item) => (
                  <div key={item.type}>
                    <Flex justify="space-between" align="center" gap={8} style={{ fontSize: 12.5, marginBottom: 3 }}>
                      <span className="ellipsis">{eventLabel(item.type)}</span>
                      <span className="mono" style={{ color: 'var(--muted)', flex: '0 0 auto' }}>
                        {fmtNum(item.count)} · {fmtPct(item.count / Math.max(1, eventTypeTotal))}
                      </span>
                    </Flex>
                    <Progress
                      percent={Math.round((item.count / eventTypeMax) * 100)}
                      showInfo={false}
                      size="small"
                      strokeColor="var(--accent)"
                      trailColor="var(--panel-3)"
                    />
                  </div>
                ))}
              </Flex>
            )}
          </Card>
        </Col>
      </Row>

      <Row gutter={[14, 14]}>
        <Col xs={24} lg={12}>
          <Card
            style={{ height: '100%' }}
            title={
              <span>
                {t('dashboard.collectorTitle')} <CardSub>{archive?.path || 'archive.jsonl'}</CardSub>
              </span>
            }
          >
            {!archive ? (
              <Empty title={t('dashboard.collectorStopped')} />
            ) : (
              <>
                <Flex wrap gap={8} align="center" style={{ marginBottom: 12 }}>
                  <Tag
                    color={collector?.running ? (collector?.connected ? 'green' : 'orange') : 'default'}
                    style={{ marginInlineEnd: 0 }}
                  >
                    {collector?.running ? t('dashboard.collectorRunning') : t('dashboard.collectorStopped')}
                  </Tag>
                  <Tag color={collector?.connected ? 'green' : 'default'} style={{ marginInlineEnd: 0 }}>
                    {collector?.connected
                      ? t('dashboard.collectorConnected')
                      : t('dashboard.collectorDisconnected')}
                  </Tag>
                  <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                    {t('dashboard.collectorSince', { id: collector?.since_id ?? 0 })}
                  </Typography.Text>
                  {!!collector?.last_poll_at && (
                    <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                      {t('dashboard.collectorLastPoll', { time: fmtAgo(collector.last_poll_at) })}
                    </Typography.Text>
                  )}
                </Flex>
                <Row gutter={[10, 10]}>
                  <Col xs={12} xl={6}>
                    <StatCard label={t('dashboard.archiveTotal')} value={fmtNum(archive.total)} tone="accent" />
                  </Col>
                  <Col xs={12} xl={6}>
                    <StatCard
                      label={t('dashboard.archiveDeleted')}
                      value={fmtNum(archive.deleted)}
                      tone={archive.deleted > 0 ? 'warn' : undefined}
                    />
                  </Col>
                  <Col xs={12} xl={6}>
                    <StatCard label={t('dashboard.archiveKept')} value={fmtNum(archive.kept)} />
                  </Col>
                  <Col xs={12} xl={6}>
                    <StatCard label={t('dashboard.archiveSize')} value={fmtBytes(archive.size_bytes)} />
                  </Col>
                </Row>
                <Flex wrap gap={16} style={{ fontSize: 12.5, marginTop: 10 }}>
                  <Typography.Text type="secondary">
                    {t('dashboard.collectorProcessed')}:{' '}
                    <span className="mono">{fmtNum(collector?.events_processed)}</span>
                  </Typography.Text>
                  <Typography.Text type="secondary">
                    {t('dashboard.collectorApplied')}:{' '}
                    <span className="mono">{fmtNum(collector?.messages_applied)}</span>
                  </Typography.Text>
                  <Typography.Text type={collector?.dropped_count ? 'warning' : 'secondary'}>
                    {t('dashboard.collectorDropped')}:{' '}
                    <span className="mono">{fmtNum(collector?.dropped_count)}</span>
                  </Typography.Text>
                </Flex>
                {collector?.last_error && (
                  <div style={{ marginTop: 10 }}>
                    <Alert
                      type="warning"
                      showIcon
                      message={t('dashboard.collectorLastError', { error: collector.last_error })}
                    />
                  </div>
                )}
                {archive.path && (
                  <Typography.Text
                    type="secondary"
                    className="mono"
                    style={{ display: 'block', fontSize: 12, marginTop: 8, wordBreak: 'break-all' }}
                  >
                    {t('dashboard.archivePath', { path: archive.path })}
                  </Typography.Text>
                )}
              </>
            )}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card
            style={{ height: '100%' }}
            title={
              <span>
                {t('dashboard.auditHealthTitle')}{' '}
                <CardSub>{audit?.path || 'control_audit.jsonl'}</CardSub>
              </span>
            }
            extra={
              <Button type="link" size="small" onClick={() => navigate('/audit')}>
                {t('auditCard.open')}
              </Button>
            }
          >
            {!audit?.exists || !summary ? (
              <Notice tone="warn">{t('dashboard.auditMissing')}</Notice>
            ) : (
              <>
                <Row gutter={[10, 10]}>
                  <Col xs={12} xl={6}>
                    <StatCard
                      label={t('dashboard.auditSuccess')}
                      value={fmtPct(summary.success_rate)}
                      tone={summary.fail > 0 ? 'warn' : 'ok'}
                    />
                  </Col>
                  <Col xs={12} xl={6}>
                    <StatCard label={t('dashboard.auditAvg')} value={fmtMs(summary.avg_ms)} />
                  </Col>
                  <Col xs={12} xl={6}>
                    <StatCard label={t('dashboard.auditP95')} value={fmtMs(summary.p95_ms)} />
                  </Col>
                  <Col xs={12} xl={6}>
                    <StatCard label={t('dashboard.auditMax')} value={fmtMs(summary.max_ms)} />
                  </Col>
                </Row>
                <div style={{ marginTop: 12 }}>
                  <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12.5 }}>
                    {t('dashboard.auditTimeline')}
                  </Typography.Text>
                  <Flex className="timeline" align="flex-end" gap={2}>
                    {auditTimeline.map((bucket) => {
                      const totalHeight =
                        bucket.total === 0 ? 0 : Math.max(3, (bucket.total / auditTimelineMax) * 100);
                      const failHeight = bucket.total === 0 ? 0 : (bucket.fail / bucket.total) * totalHeight;
                      return (
                        <Tooltip
                          key={bucket.t}
                          title={
                            t('audit:timelineTooltip', { time: fmtShort(bucket.t), total: bucket.total }) +
                            (bucket.fail ? t('audit:timelineTooltipFail', { fail: bucket.fail }) : '')
                          }
                        >
                          <div className="tl-col">
                            {bucket.total > 0 && (
                              <>
                                {bucket.fail > 0 && (
                                  <div className="tl-bar fail" style={{ height: `${failHeight}%` }} />
                                )}
                                <div className="tl-bar" style={{ height: `${totalHeight - failHeight}%` }} />
                              </>
                            )}
                          </div>
                        </Tooltip>
                      );
                    })}
                  </Flex>
                  <Flex justify="space-between" className="timeline-axis">
                    <span>{t('audit:axis.m60')}</span>
                    <span>{t('audit:axis.m30')}</span>
                    <span>{t('audit:axis.now')}</span>
                  </Flex>
                </div>
              </>
            )}
          </Card>
        </Col>
      </Row>

      <Card
        title={
          <span>
            {t('dashboard.topChatsTitle')} <CardSub>{t('dashboard.topChatsSub')}</CardSub>
          </span>
        }
      >
        {topChats.length === 0 ? (
          <Empty title={t('dashboard.topChatsEmpty')} />
        ) : (
          <List
            grid={{ gutter: 12, xs: 1, sm: 2, lg: 4 }}
            dataSource={topChats}
            renderItem={(chat, index) => (
              <List.Item>
                <div
                  className="dash-chat-item"
                  onClick={() =>
                    openChat({
                      chat_id: chat.chat_id,
                      title: chat.chat_title || chat.chat_id,
                      type: chat.chat_type || 'unknown',
                    })
                  }
                >
                  <span className="dash-chat-rank">#{index + 1}</span>
                  <ChatAvatar
                    chatId={chat.chat_id}
                    title={chat.chat_title}
                    type={chat.chat_type}
                    accountIndex={activeIndex}
                    size={32}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="ellipsis" style={{ fontWeight: 500, fontSize: 13 }}>
                      {chat.chat_title || chat.chat_id}
                    </div>
                    <Flex wrap gap={6} align="center">
                      <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                        {t('dashboard.topChatsCount', { n: fmtNum(chat.count) })}
                      </Typography.Text>
                      {chat.deleted > 0 && (
                        <Typography.Text type="danger" style={{ fontSize: 11.5 }}>
                          {t('dashboard.topChatsDeleted', { n: fmtNum(chat.deleted) })}
                        </Typography.Text>
                      )}
                    </Flex>
                  </div>
                </div>
              </List.Item>
            )}
          />
        )}
      </Card>

      <Card
        title={
          <span>
            {t('auditCard.title')} <CardSub>{audit?.path || 'control_audit.jsonl'}</CardSub>
          </span>
        }
        extra={
          <Button type="link" size="small" onClick={() => navigate('/audit')}>
            {t('auditCard.open')}
          </Button>
        }
      >
        {!audit?.exists ? (
          <Notice tone="warn">{t('auditCard.missing')}</Notice>
        ) : audit.recent.length === 0 ? (
          <Empty title={t('auditCard.emptyTitle')} />
        ) : (
          <Table<AuditEntry>
            size="small"
            pagination={false}
            rowKey={(entry, index) => `${entry.ts}-${entry.command}-${index}`}
            dataSource={audit.recent}
            columns={auditColumns}
            rowClassName={(entry) => (entry.ok ? '' : 'row-fail')}
          />
        )}
        {audit?.exists && (
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 8 }}>
            {t('auditCard.footer', { lines: fmtNum(audit.total_lines), time: fmtShort(audit.generated_at) })}
          </Typography.Text>
        )}
      </Card>
    </Flex>
  );
}
