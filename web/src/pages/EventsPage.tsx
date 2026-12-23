import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, Checkbox, Col, Flex, Row, Select, Space, Tag, Tooltip, Typography } from 'antd';
import { Pause, Play, RefreshCw, RotateCcw, Trash2, Zap } from 'lucide-react';
import { control, mcpCall } from '../api';
import { EventItem } from '../components/EventItem';
import { useToast } from '../components/Toast';
import { Empty, Notice, StatCard } from '../components/ui';
import { useApp } from '../state/AppContext';
import type { EventCursor, EventItem as EventItemType } from '../types';
import { EVENT_TYPES, eventLabel, fmtNum } from '../utils';

const LIMIT_VALUES = [20, 50, 100];

export function EventsPage() {
  const { t } = useTranslation(['events', 'common']);
  const { activeIndex, reloadKey } = useApp();
  const toast = useToast();

  const [cursor, setCursor] = useState<EventCursor | null>(null);
  const [items, setItems] = useState<EventItemType[]>([]);
  const [sinceId, setSinceId] = useState<number | null>(null);
  const [epoch, setEpoch] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [types, setTypes] = useState<string[]>([]);
  const [incomingOnly, setIncomingOnly] = useState(true);
  const [allAccounts, setAllAccounts] = useState(false);
  const [limit, setLimit] = useState(50);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [polling, setPolling] = useState(false);

  const runningRef = useRef(false);
  const sinceRef = useRef<number | null>(null);
  const epochRef = useRef<string | null>(null);
  const typesRef = useRef<string[]>([]);
  const incomingRef = useRef(true);
  const allAccountsRef = useRef(false);
  const limitRef = useRef(50);
  const activeIndexRef = useRef<number | null>(activeIndex);
  const pollingRef = useRef(false);
  const pollSeqRef = useRef(0);
  const pollRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    typesRef.current = types;
  }, [types]);
  useEffect(() => {
    incomingRef.current = incomingOnly;
  }, [incomingOnly]);
  useEffect(() => {
    allAccountsRef.current = allAccounts;
  }, [allAccounts]);
  useEffect(() => {
    limitRef.current = limit;
  }, [limit]);
  useEffect(() => {
    activeIndexRef.current = activeIndex;
  }, [activeIndex]);
  useEffect(() => {
    return () => {
      runningRef.current = false;
    };
  }, []);

  const initCursor = useCallback(async () => {
    pollSeqRef.current += 1;
    const res = await control<EventCursor>('get_event_cursor', {}, 10);
    if (!res.ok) {
      setError(res.error || t('cursorFailed'));
      return;
    }
    const cur = res.result || { head_event_id: 0 };
    setCursor(cur);
    sinceRef.current = cur.head_event_id;
    epochRef.current = cur.epoch || null;
    setSinceId(cur.head_event_id);
    setEpoch(cur.epoch || null);
  }, [t]);

  // 监听范围变化（切换账号且未监听全部账号，或切换“监听全部账号”）时暂停并重置游标
  const scopeKey = allAccounts ? 'all' : `account:${activeIndex ?? 'active'}`;
  useEffect(() => {
    runningRef.current = false;
    setRunning(false);
    void initCursor();
  }, [initCursor, reloadKey, scopeKey]);

  const pollOnce = useCallback(async () => {
    if (pollingRef.current) return;
    pollingRef.current = true;
    const seq = pollSeqRef.current;
    setPolling(true);
    try {
      const args: Record<string, any> = { limit: limitRef.current, incoming_only: incomingRef.current, timeout_ms: 0 };
      if (sinceRef.current !== null) args.since_id = sinceRef.current;
      if (epochRef.current) args.epoch = epochRef.current;
      if (typesRef.current.length > 0) args.types = typesRef.current;
      if (!allAccountsRef.current && activeIndexRef.current !== null) args.account_index = activeIndexRef.current;
      const res = await control<any>('get_events', args, 20);
      if (seq !== pollSeqRef.current) return;
      if (!res.ok) {
        setError(res.error || t('eventsFailed'));
        return;
      }
      setError('');
      const r = res.result || {};
      if (r.epoch_changed) {
        const newEpoch = r.epoch || r.new_epoch || null;
        epochRef.current = newEpoch;
        setEpoch(newEpoch);
        if (typeof r.next_event_id === 'number') {
          sinceRef.current = r.next_event_id;
          setSinceId(r.next_event_id);
        }
        toast.warn(t('epochChanged'));
      }
      const evs: EventItemType[] = Array.isArray(r.events) ? r.events : [];
      if (evs.length > 0) {
        setItems((prev) => [...evs.slice().reverse(), ...prev].slice(0, 500));
      }
      if (typeof r.next_event_id === 'number') {
        sinceRef.current = r.next_event_id;
        setSinceId(r.next_event_id);
      }
      if (r.epoch) {
        epochRef.current = r.epoch;
        setEpoch(r.epoch);
      }
      setCursor((prev) => ({
        head_event_id: r.head_event_id ?? prev?.head_event_id ?? 0,
        oldest_event_id: r.oldest_event_id ?? prev?.oldest_event_id,
        epoch: r.epoch ?? prev?.epoch,
        buffered_count: r.buffered_count ?? prev?.buffered_count,
        dropped_count: r.dropped_count ?? prev?.dropped_count,
      }));
      if (r.has_more && runningRef.current) {
        window.setTimeout(() => {
          if (runningRef.current) void pollRef.current();
        }, 80);
      }
    } finally {
      pollingRef.current = false;
      setPolling(false);
    }
  }, [t, toast]);

  useEffect(() => {
    pollRef.current = pollOnce;
  }, [pollOnce]);

  useEffect(() => {
    if (!running) return;
    void pollOnce();
    const timer = window.setInterval(() => {
      void pollOnce();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [running, pollOnce]);

  const startListening = async () => {
    if (sinceRef.current === null) await initCursor();
    runningRef.current = true;
    setRunning(true);
  };

  const stopListening = () => {
    runningRef.current = false;
    setRunning(false);
  };

  const replayBuffer = () => {
    if (!cursor || (cursor.buffered_count ?? 0) === 0) return;
    pollSeqRef.current += 1;
    sinceRef.current = 0;
    setSinceId(0);
    setItems([]);
    setError('');
    runningRef.current = true;
    setRunning(true);
  };

  const syncOffline = async () => {
    setSyncing(true);
    try {
      const args: Record<string, any> = { incoming_only: incomingOnly };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await mcpCall<{ count?: number; scanned_chats?: number; matched_chats?: number }>('sync_offline_events', args, 60);
      if (!res.ok) {
        toast.error(t('syncFailed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      toast.ok(
        t('syncDone', {
          n: res.structuredContent?.count ?? 0,
          scanned: res.structuredContent?.scanned_chats ?? '-',
        }),
      );
      if (!runningRef.current) void initCursor();
    } finally {
      setSyncing(false);
    }
  };

  const toggleType = (type: string, checked: boolean) => {
    setTypes((prev) => (checked ? (prev.includes(type) ? prev : [...prev, type]) : prev.filter((item) => item !== type)));
  };

  const limitOptions = LIMIT_VALUES.map((value) => ({ value, label: t('limitOption', { n: value }) }));

  const subText = (text: ReactNode) => (
    <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
      {text}
    </Typography.Text>
  );

  return (
    <Flex vertical gap={14}>
      <Card
        title={
          <span>
            {t('cursorTitle')} {subText('EventHub · get_events')}
          </span>
        }
        extra={
          <Space wrap size={6}>
            {running ? (
              <Button size="small" icon={<Pause size={14} />} onClick={stopListening}>
                {t('pause')}
              </Button>
            ) : (
              <Button size="small" type="primary" icon={<Play size={14} />} onClick={() => void startListening()}>
                {t('start')}
              </Button>
            )}
            <Button size="small" icon={<Zap size={14} />} loading={syncing} onClick={() => void syncOffline()}>
              {t('syncOffline')}
            </Button>
            <Tooltip title={t('replayHint')}>
              <Button
                size="small"
                icon={<RotateCcw size={14} />}
                disabled={!cursor || (cursor.buffered_count ?? 0) === 0}
                onClick={replayBuffer}
              >
                {t('replayBuffer')}
              </Button>
            </Tooltip>
            <Button size="small" icon={<RefreshCw size={14} />} onClick={() => void initCursor()}>
              {t('refreshCursor')}
            </Button>
            <Button size="small" icon={<Trash2 size={14} />} onClick={() => setItems([])} disabled={items.length === 0}>
              {t('clearList')}
            </Button>
          </Space>
        }
      >
        <Row gutter={[12, 12]}>
          <Col xs={24} sm={12} xl={6}>
            <StatCard label="head_event_id" value={cursor ? `#${cursor.head_event_id}` : '—'} sub={t('stat.headSub')} />
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <StatCard
              label="oldest_event_id"
              value={cursor?.oldest_event_id !== undefined ? `#${cursor.oldest_event_id}` : '—'}
              sub={t('stat.oldestSub')}
            />
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <StatCard
              label="buffered_count"
              value={cursor ? fmtNum(cursor.buffered_count) : '—'}
              sub={t('stat.bufferedSub')}
            />
          </Col>
          <Col xs={24} sm={12} xl={6}>
            <StatCard
              label="dropped_count"
              value={cursor ? fmtNum(cursor.dropped_count) : '—'}
              sub={t('stat.droppedSub')}
              tone={(cursor?.dropped_count ?? 0) > 0 ? 'warn' : undefined}
            />
          </Col>
        </Row>

        <Flex wrap align="center" gap={12} style={{ fontSize: 12.5, marginTop: 12 }}>
          <Typography.Text type="secondary">
            {t('epoch')}
            <span className="mono">{epoch || '—'}</span>
          </Typography.Text>
          <Typography.Text type="secondary">
            {t('consumedTo')}
            <span className="mono">{sinceId === null ? '—' : `#${sinceId}`}</span>
          </Typography.Text>
          <Tag color={running ? 'green' : 'default'} style={{ marginInlineEnd: 0 }}>
            {running ? (polling ? t('listeningPolling') : t('listening')) : t('paused')}
          </Tag>
          <span className="spacer" />
          <Checkbox checked={incomingOnly} onChange={(event) => setIncomingOnly(event.target.checked)}>
            {t('incomingOnly')}
          </Checkbox>
          <Checkbox checked={allAccounts} onChange={(event) => setAllAccounts(event.target.checked)}>
            {t('allAccounts')}
          </Checkbox>
          <Flex align="center" gap={6}>
            <Typography.Text type="secondary">{t('maxPerPoll')}</Typography.Text>
            <Select
              size="small"
              value={limit}
              onChange={(value) => setLimit(Number(value))}
              options={limitOptions}
              style={{ width: 90 }}
            />
          </Flex>
        </Flex>

        {error && (
          <div style={{ marginTop: 12 }}>
            <Alert type="error" showIcon message={error} />
          </div>
        )}
      </Card>

      <Card
        title={
          <span>
            {t('typeFilter')}{' '}
            {subText(types.length === 0 ? t('allTypes') : t('selectedTypes', { n: types.length }))}
          </span>
        }
        extra={
          types.length > 0 && (
            <Button size="small" type="link" onClick={() => setTypes([])}>
              {t('clearFilter')}
            </Button>
          )
        }
      >
        <Flex wrap gap={6}>
          {EVENT_TYPES.map((type) => (
            <Tag.CheckableTag key={type} checked={types.includes(type)} onChange={(checked) => toggleType(type, checked)}>
              {eventLabel(type)} <span className="mono" style={{ opacity: 0.75 }}>{type}</span>
            </Tag.CheckableTag>
          ))}
        </Flex>
      </Card>

      <Card title={<span>{t('streamTitle')} {subText(t('captured', { n: items.length }))}</span>}>
        {items.length === 0 ? (
          <Empty title={running ? t('waiting') : t('emptyTitle')} hint={t('emptyHint')} />
        ) : (
          <Flex vertical gap={8}>
            {items.map((ev) => (
              <EventItem key={ev.event_id} ev={ev} />
            ))}
          </Flex>
        )}
      </Card>
    </Flex>
  );
}
