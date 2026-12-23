import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Card, Checkbox, Col, Collapse, DatePicker, Descriptions, Flex, Form, Input, InputNumber, Row, Select, Spin, Tabs, Tag, Typography } from 'antd';
import type { Dayjs } from 'dayjs';
import { AtSign, Bot, CalendarDays, Compass, Database, FileText, Globe, Image as ImageIcon, Link2, Phone, Search as SearchIcon, ShieldCheck, UserCheck, Users } from 'lucide-react';
import { control, getArchive, mcpCall, unwrapMcp } from '../api';
import { ChatAvatar } from '../components/ChatAvatar';
import { useToast } from '../components/Toast';
import { Empty, Notice } from '../components/ui';
import { useApp } from '../state/AppContext';
import type { ArchivedMessage, Message } from '../types';
import { chatTypeLabel, fmtNum, fmtTime } from '../utils';

const FILTER_VALUES = [
  'all',
  'photo',
  'video',
  'photo_video',
  'document',
  'url',
  'gif',
  'voice',
  'music',
  'chat_photos',
  'phone_calls',
  'round_voice',
  'round_video',
  'mentions',
  'geo',
  'contacts',
  'pinned',
  'poll',
];

const SCOPE_VALUES = ['all', 'channels', 'groups', 'users'];

const LIMITS = [
  { value: 10, label: '10' },
  { value: 20, label: '20' },
  { value: 50, label: '50' },
];

interface SearchResult {
  query?: string;
  filter?: string;
  scope?: string;
  messages?: Message[];
  count?: number;
  total?: number;
  next_rate?: number;
  next_offset_id?: number;
  next_offset_peer?: any;
}

interface ContactUser {
  user_id?: string;
  name?: string;
  username?: string;
  phone?: string;
  is_contact?: boolean;
  bot?: boolean;
  verified?: boolean;
  premium?: boolean;
  is_self?: boolean;
}

function toUnix(date: Dayjs | null): number {
  if (!date) return 0;
  const t = date.valueOf();
  return Number.isNaN(t) ? 0 : Math.floor(t / 1000);
}

export function SearchPage() {
  const { t } = useTranslation(['search', 'common']);
  const { activeIndex, openChat } = useApp();
  const toast = useToast();
  const [tab, setTab] = useState('messages');

  // 全局消息搜索
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('all');
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(20);
  const [minDate, setMinDate] = useState<Dayjs | null>(null);
  const [maxDate, setMaxDate] = useState<Dayjs | null>(null);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [lastArgs, setLastArgs] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);

  // 联系人搜索
  const [contactQuery, setContactQuery] = useState('');
  const [contacts, setContacts] = useState<ContactUser[] | null>(null);
  const [contactsTotal, setContactsTotal] = useState(0);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsError, setContactsError] = useState('');

  // 本地存档搜索
  const [archiveQuery, setArchiveQuery] = useState('');
  const [archiveStatus, setArchiveStatus] = useState('all');
  const [archiveRows, setArchiveRows] = useState<ArchivedMessage[] | null>(null);
  const [archiveTotal, setArchiveTotal] = useState(0);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveMore, setArchiveMore] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const [archiveSearched, setArchiveSearched] = useState(false);

  // 用户名解析
  const [resolveInput, setResolveInput] = useState('');
  const [resolveLoading, setResolveLoading] = useState(false);
  const [resolveError, setResolveError] = useState('');
  const [resolveData, setResolveData] = useState<Record<string, any> | null>(null);

  // 手机号解析
  const [phoneInput, setPhoneInput] = useState('');
  const [phoneLoading, setPhoneLoading] = useState(false);
  const [phoneError, setPhoneError] = useState('');
  const [phoneData, setPhoneData] = useState<Record<string, any> | null>(null);

  // 用户名可用性检查
  const [checkInput, setCheckInput] = useState('');
  const [checkChat, setCheckChat] = useState('');
  const [checkLoading, setCheckLoading] = useState(false);
  const [checkError, setCheckError] = useState('');
  const [checkData, setCheckData] = useState<Record<string, any> | null>(null);

  // 网页预览
  const [previewInput, setPreviewInput] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewData, setPreviewData] = useState<Record<string, any> | null>(null);
  const previewResultRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!previewData && !previewError) return;
    const timer = window.setTimeout(() => {
      previewResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [previewData, previewError]);

  // 频道推荐
  const [recsChat, setRecsChat] = useState('');
  const [recsLoading, setRecsLoading] = useState(false);
  const [recsError, setRecsError] = useState('');
  const [recsData, setRecsData] = useState<Record<string, any> | null>(null);

  // 管理的公开频道
  const [adminedByLocation, setAdminedByLocation] = useState(false);
  const [adminedCheckLimit, setAdminedCheckLimit] = useState(false);
  const [adminedLoading, setAdminedLoading] = useState(false);
  const [adminedError, setAdminedError] = useState('');
  const [adminedData, setAdminedData] = useState<Record<string, any> | null>(null);

  // 管理的机器人
  const [adminedBotsLoading, setAdminedBotsLoading] = useState(false);
  const [adminedBotsError, setAdminedBotsError] = useState('');
  const [adminedBotsData, setAdminedBotsData] = useState<Record<string, any> | null>(null);

  // 联系人状态
  const [contactStatusesLoading, setContactStatusesLoading] = useState(false);
  const [contactStatusesError, setContactStatusesError] = useState('');
  const [contactStatusesData, setContactStatusesData] = useState<Record<string, any> | null>(null);

  // 会话搜索日历与位置
  const [calChat, setCalChat] = useState('');
  const [calFilter, setCalFilter] = useState('photo');
  const [calOffsetId, setCalOffsetId] = useState<number | null>(null);
  const [calLoading, setCalLoading] = useState(false);
  const [calError, setCalError] = useState('');
  const [calData, setCalData] = useState<Record<string, any> | null>(null);
  const [posLoading, setPosLoading] = useState(false);
  const [posError, setPosError] = useState('');
  const [posData, setPosData] = useState<Record<string, any> | null>(null);

  // 已离开的频道（takeout 会话）
  const [leftOffset, setLeftOffset] = useState<number | null>(null);
  const [leftLoading, setLeftLoading] = useState(false);
  const [leftError, setLeftError] = useState('');
  const [leftCooldown, setLeftCooldown] = useState<number | null>(null);
  const [leftData, setLeftData] = useState<Record<string, any> | null>(null);

  // 会话摘要（get_chat_summary）
  const [sumChat, setSumChat] = useState('');
  const [sumLimit, setSumLimit] = useState<number>(10);
  const [sumFetch, setSumFetch] = useState(true);
  const [sumLoading, setSumLoading] = useState(false);
  const [sumError, setSumError] = useState('');
  const [sumData, setSumData] = useState<Record<string, any> | null>(null);

  // 邀请链接预览
  const [inviteInput, setInviteInput] = useState('');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [inviteData, setInviteData] = useState<Record<string, any> | null>(null);

  const doResolve = async () => {
    const value = resolveInput.trim();
    if (!value) {
      toast.warn(t('resolve.required'));
      return;
    }
    setResolveLoading(true);
    setResolveError('');
    setResolveData(null);
    const args: Record<string, any> = { username: value };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<Record<string, any>>('resolve_username', args, 20);
    setResolveLoading(false);
    if (!res.ok) {
      setResolveError(t('resolve.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setResolveData(res.result || {});
  };

  const doResolvePhone = async () => {
    const value = phoneInput.trim();
    if (!value) {
      toast.warn(t('phone.required'));
      return;
    }
    setPhoneLoading(true);
    setPhoneError('');
    setPhoneData(null);
    const args: Record<string, any> = { phone: value };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<Record<string, any>>('resolve_phone', args, 20);
    setPhoneLoading(false);
    if (!res.ok) {
      setPhoneError(t('phone.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setPhoneData(res.result || {});
  };

  const doCheckUsername = async () => {
    const value = checkInput.trim();
    if (!value) {
      toast.warn(t('check.required'));
      return;
    }
    setCheckLoading(true);
    setCheckError('');
    setCheckData(null);
    const args: Record<string, any> = { username: value };
    if (checkChat.trim()) args.chat = checkChat.trim();
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<Record<string, any>>('check_username', args, 20);
    setCheckLoading(false);
    if (!res.ok) {
      setCheckError(t('check.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setCheckData(res.result || {});
  };

  const doPreview = async (valueOverride?: string) => {
    const value = (valueOverride ?? previewInput).trim();
    if (!value) {
      toast.warn(t('preview.required'));
      return;
    }
    if (valueOverride !== undefined) setPreviewInput(valueOverride);
    setPreviewLoading(true);
    setPreviewError('');
    setPreviewData(null);
    const args: Record<string, any> = { url: value };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<Record<string, any>>('get_web_page_preview', args, 20);
    setPreviewLoading(false);
    if (!res.ok) {
      setPreviewError(t('preview.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setPreviewData(res.result || {});
  };

  const doChannelRecs = async () => {
    setRecsLoading(true);
    setRecsError('');
    setRecsData(null);
    const args: Record<string, any> = {};
    if (recsChat.trim()) args.chat = recsChat.trim();
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<Record<string, any>>('get_channel_recommendations', args, 20);
    setRecsLoading(false);
    if (!res.ok) {
      setRecsError(t('recs.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setRecsData(res.result || {});
  };

  const doAdmined = async () => {
    setAdminedLoading(true);
    setAdminedError('');
    setAdminedData(null);
    const args: Record<string, any> = {};
    if (adminedByLocation) args.by_location = true;
    if (adminedCheckLimit) args.check_limit = true;
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<Record<string, any>>('get_admined_public_channels', args, 20);
    setAdminedLoading(false);
    if (!res.ok) {
      setAdminedError(t('admined.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setAdminedData(res.result || {});
  };

  const doAdminedBots = async () => {
    setAdminedBotsLoading(true);
    setAdminedBotsError('');
    setAdminedBotsData(null);
    const args: Record<string, any> = {};
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<Record<string, any>>(await mcpCall('get_admined_bots', args, 20));
    setAdminedBotsLoading(false);
    if (!res.ok) {
      setAdminedBotsError(t('adminedBots.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setAdminedBotsData(res.data || {});
  };

  const doContactStatuses = async () => {
    setContactStatusesLoading(true);
    setContactStatusesError('');
    setContactStatusesData(null);
    const args: Record<string, any> = {};
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<Record<string, any>>(await mcpCall('get_contact_statuses', args, 20));
    setContactStatusesLoading(false);
    if (!res.ok) {
      setContactStatusesError(t('contactStatuses.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setContactStatusesData(res.data || {});
  };

  const doSearchCalendar = async (positions: boolean) => {
    const chat = calChat.trim();
    if (!chat) {
      toast.warn(t('calendar.chatRequired'));
      return;
    }
    const args: Record<string, any> = { chat, filter: calFilter };
    if (calOffsetId !== null && !Number.isNaN(calOffsetId)) args.offset_id = calOffsetId;
    if (positions) args.limit = 100;
    if (activeIndex !== null) args.account_index = activeIndex;
    if (positions) {
      setPosLoading(true);
      setPosError('');
    } else {
      setCalLoading(true);
      setCalError('');
    }
    const res = unwrapMcp<Record<string, any>>(
      await mcpCall(positions ? 'get_search_results_positions' : 'get_search_results_calendar', args, 25),
    );
    if (positions) {
      setPosLoading(false);
      if (!res.ok) {
        setPosData(null);
        setPosError(t('calendar.failed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      setPosData(res.data || {});
    } else {
      setCalLoading(false);
      if (!res.ok) {
        setCalData(null);
        setCalError(t('calendar.failed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      setCalData(res.data || {});
    }
  };

  const doLeftChannels = async () => {
    setLeftLoading(true);
    setLeftError('');
    setLeftCooldown(null);
    setLeftData(null);
    const args: Record<string, any> = {};
    if (leftOffset !== null && !Number.isNaN(leftOffset)) args.offset = leftOffset;
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<Record<string, any>>(await mcpCall('get_left_channels', args, 25));
    setLeftLoading(false);
    if (!res.ok) {
      const raw = res.error || '';
      const delay = raw.match(/TAKEOUT_INIT_DELAY_(\d+)/);
      if (delay) {
        setLeftCooldown(Number(delay[1]));
        return;
      }
      setLeftError(t('leftChannels.failed', { error: raw || t('common:common.unknownError') }));
      return;
    }
    setLeftData(res.data || {});
  };

  const doChatSummary = async () => {
    const chat = sumChat.trim();
    if (!chat) {
      toast.warn(t('chatSummary.required'));
      return;
    }
    setSumLoading(true);
    setSumError('');
    const args: Record<string, any> = { chat, limit: sumLimit || 10, fetch: sumFetch };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<Record<string, any>>(await mcpCall('get_chat_summary', args, 30));
    setSumLoading(false);
    if (!res.ok) {
      setSumData(null);
      setSumError(t('chatSummary.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setSumData(res.data || {});
  };

  const formatCooldown = (seconds: number) => {
    const total = Math.max(0, Math.floor(seconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return t('leftChannels.cooldownTime', { h, m, s });
  };

  const doInvite = async () => {
    const value = inviteInput.trim();
    if (!value) {
      toast.warn(t('invite.required'));
      return;
    }
    setInviteLoading(true);
    setInviteError('');
    setInviteData(null);
    const args: Record<string, any> = { link: value };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<Record<string, any>>('get_chat_invite_info', args, 20);
    setInviteLoading(false);
    if (!res.ok) {
      setInviteError(t('invite.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setInviteData(res.result || {});
  };

  const displayValue = (value: any): ReactNode => {
    if (value === undefined || value === null || value === '') return '—';
    if (typeof value === 'boolean') return value ? t('common:common.yes') : t('common:common.no');
    if (Array.isArray(value)) {
      return value
        .map((item) => (item && typeof item === 'object' ? JSON.stringify(item) : String(item)))
        .join(', ');
    }
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  };

  const describeRows = (data: Record<string, any>, keys: string[], labelPrefix: string) =>
    keys
      .filter((key) => {
        const value = data[key];
        if (value === undefined || value === null || value === '') return false;
        if (value === false) return key === 'already_member' || key === 'available';
        if (Array.isArray(value) && value.length === 0) return false;
        return true;
      })
      .map((key) => ({
        key,
        label: t(`${labelPrefix}.${key}`, { defaultValue: key }),
        children:
          (key === 'expires' || key === 'date') && typeof data[key] === 'number' && data[key] > 0
            ? fmtTime(data[key])
            : displayValue(data[key]),
      }));

  const RESOLVE_KEYS = [
    'chat_id',
    'peer_id',
    'type',
    'title',
    'name',
    'username',
    'about',
    'verified',
    'premium',
    'bot',
    'is_self',
    'user_id',
    'is_contact',
    'phone',
    'broadcast',
    'megagroup',
    'forum',
    'is_public',
    'am_in',
    'am_creator',
    'members_count',
    'usernames',
  ];

  const PHONE_KEYS = [...RESOLVE_KEYS, 'normalized_phone'];

  const INVITE_KEYS = [
    'hash',
    'already_member',
    'chat_id',
    'type',
    'title',
    'username',
    'about',
    'channel',
    'broadcast',
    'megagroup',
    'public',
    'request_needed',
    'verified',
    'scam',
    'fake',
    'participants_count',
    'subscription_required',
    'members_count',
    'photo_id',
    'peek',
    'expires',
    'participants',
  ];

  const filterOptions = FILTER_VALUES.map((value) => ({ value, label: t(`filters.${value}`) }));
  const scopeOptions = SCOPE_VALUES.map((value) => ({ value, label: t(`scopes.${value}`) }));

  const doSearch = async () => {
    if (filter === 'all' && !query.trim()) {
      toast.warn(t('queryRequired'));
      return;
    }
    const args: Record<string, any> = { query: query.trim(), filter, scope, limit };
    if (activeIndex !== null) args.account_index = activeIndex;
    const min = toUnix(minDate);
    const max = toUnix(maxDate);
    if (min) args.min_date = min;
    if (max) args.max_date = max;
    setLoading(true);
    setError('');
    const res = await mcpCall<SearchResult>('search_global_messages', args, 25);
    setLoading(false);
    setSearched(true);
    if (!res.ok) {
      setError(res.error || t('searchFailed'));
      setResult(null);
      setLastArgs(null);
      return;
    }
    setResult(res.structuredContent || {});
    setLastArgs(args);
  };

  const loadMore = async () => {
    if (!result || !lastArgs || result.next_rate === undefined) return;
    setLoadingMore(true);
    const args: Record<string, any> = { ...lastArgs, offset_rate: result.next_rate };
    if (result.next_offset_id !== undefined) args.offset_id = result.next_offset_id;
    if (result.next_offset_peer !== undefined) args.offset_peer = result.next_offset_peer;
    const res = await mcpCall<SearchResult>('search_global_messages', args, 25);
    setLoadingMore(false);
    if (!res.ok) {
      toast.error(t('loadMoreFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const next = res.structuredContent || {};
    setResult((prev) => ({
      ...(prev || {}),
      ...next,
      messages: [...(prev?.messages || []), ...(next.messages || [])],
      count: (prev?.count || 0) + (next.count || 0),
    }));
  };

  const searchContacts = async () => {
    const q = contactQuery.trim();
    if (!q) {
      toast.warn(t('contacts.queryRequired'));
      return;
    }
    setContactsLoading(true);
    setContactsError('');
    const args: Record<string, any> = { query: q, limit: 20 };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<{ contacts?: ContactUser[]; total?: number }>('search_contacts', args, 25);
    setContactsLoading(false);
    if (!res.ok) {
      setContactsError(t('contacts.failed', { error: res.error || t('common:common.unknownError') }));
      setContacts(null);
      return;
    }
    const items = res.result?.contacts || [];
    setContacts(items);
    setContactsTotal(res.result?.total ?? items.length);
  };

  const searchArchive = async (offset = 0) => {
    if (offset === 0) {
      setArchiveLoading(true);
      setArchiveError('');
    } else {
      setArchiveMore(true);
    }
    const res = await getArchive({
      q: archiveQuery.trim(),
      status: archiveStatus,
      limit: 50,
      offset,
    });
    if (offset === 0) {
      setArchiveLoading(false);
      setArchiveSearched(true);
    } else {
      setArchiveMore(false);
    }
    if (res.error || res.ok === false) {
      setArchiveError(t('archive.failed', { error: res.error || t('common:common.unknownError') }));
      if (offset === 0) {
        setArchiveRows([]);
        setArchiveTotal(0);
      }
      return;
    }
    const rows = res.messages || [];
    setArchiveRows((prev) => (offset === 0 ? rows : [...(prev || []), ...rows]));
    setArchiveTotal(res.matched ?? rows.length);
  };

  const messages = result?.messages || [];
  const hasMore = result?.next_rate !== undefined && result.next_rate !== null;

  const messagesTab = (
    <Flex vertical gap={14}>
      <Card>
        <Form layout="vertical" requiredMark={false} onFinish={() => void doSearch()}>
          <Row gutter={[12, 0]}>
            <Col span={24}>
              <Form.Item label={t('labels.keyword')} style={{ marginBottom: 12 }}>
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t('keywordPlaceholder')}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item label={t('labels.scope')} style={{ marginBottom: 12 }}>
                <Select value={scope} onChange={setScope} options={scopeOptions} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item label={t('labels.filter')} style={{ marginBottom: 12 }}>
                <Select value={filter} onChange={setFilter} options={filterOptions} style={{ width: '100%' }} showSearch optionFilterProp="label" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item label={t('labels.minDate')} style={{ marginBottom: 12 }}>
                <DatePicker showTime value={minDate} onChange={(value) => setMinDate(value)} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item label={t('labels.maxDate')} style={{ marginBottom: 12 }}>
                <DatePicker showTime value={maxDate} onChange={(value) => setMaxDate(value)} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item label={t('labels.limit')} style={{ marginBottom: 12 }}>
                <Select value={limit} onChange={(value) => setLimit(Number(value))} options={LIMITS} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col xs={12} md={4}>
              <Form.Item label=" " colon={false} style={{ marginBottom: 12 }}>
                <Button type="primary" htmlType="submit" loading={loading} icon={<SearchIcon size={14} />} block>
                  {t('submit')}
                </Button>
              </Form.Item>
            </Col>
          </Row>
        </Form>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('tipPrefix')}
          <span className="mono">search_global_messages</span>
          {t('tipSuffix')}
        </Typography.Text>
      </Card>

      {error && <Notice tone="bad">{error}</Notice>}

      {searched && result && (
        <Card
          title={
            <span>
              {t('resultsTitle')}{' '}
              <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
                {t('resultsSub', { total: fmtNum(result.total), loaded: messages.length })}
              </Typography.Text>
            </span>
          }
          extra={
            hasMore && (
              <Button size="small" loading={loadingMore} onClick={() => void loadMore()}>
                {t('loadMore')}
              </Button>
            )
          }
        >
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 10 }}>
            {t('locateHint')}
          </Typography.Text>
          {messages.length === 0 ? (
            <Empty title={t('emptyTitle')} hint={t('emptyHint')} />
          ) : (
            <Flex vertical gap={10}>
              {messages.map((msg, index) => (
                <Card
                  key={`${msg.chat_id}-${msg.message_id}-${index}`}
                  size="small"
                  hoverable
                  className="result-card"
                  styles={{ body: { padding: '12px 14px' } }}
                  onClick={() =>
                    openChat({
                      chat_id: msg.chat_id,
                      title: msg.chat_title || msg.chat_id,
                      type: msg.chat_type || 'unknown',
                      username: msg.chat_username,
                      message_id: msg.message_id,
                    })
                  }
                  title={
                    <Flex align="center" wrap gap={8}>
                      <span className="result-title">{msg.chat_title || msg.chat_id || t('unknownChat')}</span>
                      {msg.chat_type && <Tag style={{ marginInlineEnd: 0 }}>{chatTypeLabel(msg.chat_type)}</Tag>}
                      {msg.chat_username && (
                        <Typography.Text type="secondary" style={{ fontWeight: 400 }}>
                          @{msg.chat_username}
                        </Typography.Text>
                      )}
                    </Flex>
                  }
                  extra={
                    <Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
                      {fmtTime(msg.date)}
                    </Typography.Text>
                  }
                >
                  <div className="result-text">
                    {msg.text || (msg.has_media ? t('mediaMessage') : t('emptyMessage'))}
                  </div>
                  <Flex wrap gap={10} style={{ marginTop: 6 }}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {msg.out ? t('me') : msg.from_name || msg.from_id || t('unknownSender')}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t('messageId', { id: msg.message_id })}
                    </Typography.Text>
                    {msg.has_media && (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {t('hasMedia')}
                      </Typography.Text>
                    )}
                    {msg.grouped_id && (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {t('album')}
                      </Typography.Text>
                    )}
                  </Flex>
                </Card>
              ))}
            </Flex>
          )}
        </Card>
      )}
    </Flex>
  );

  const contactsTab = (
    <Flex vertical gap={14}>
      <Card>
        <Form layout="vertical" requiredMark={false} onFinish={() => void searchContacts()}>
          <Row gutter={[12, 0]} align="bottom">
            <Col xs={24} md={16}>
              <Form.Item label={t('contacts.keywordLabel')} style={{ marginBottom: 12 }}>
                <Input
                  value={contactQuery}
                  onChange={(event) => setContactQuery(event.target.value)}
                  placeholder={t('contacts.placeholder')}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item label=" " colon={false} style={{ marginBottom: 12 }}>
                <Button type="primary" htmlType="submit" loading={contactsLoading} icon={<Users size={14} />} block>
                  {t('contacts.submit')}
                </Button>
              </Form.Item>
            </Col>
          </Row>
        </Form>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('contacts.tipPrefix')}
          <span className="mono">search_contacts</span>
          {t('contacts.tipSuffix')}
        </Typography.Text>
      </Card>

      {contactsError && <Notice tone="bad">{contactsError}</Notice>}

      {contacts !== null && (
        <Card
          title={
            <span>
              {t('contacts.resultsTitle')}{' '}
              <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
                {t('contacts.resultsSub', { total: fmtNum(contactsTotal) })}
              </Typography.Text>
            </span>
          }
        >
          {contacts.length === 0 ? (
            <Empty title={t('contacts.emptyTitle')} hint={t('contacts.emptyHint')} />
          ) : (
            <Flex vertical gap={10}>
              {contacts.map((user) => {
                const name = user.name || (user.username ? `@${user.username}` : user.user_id || '—');
                return (
                  <Card
                    key={user.user_id || user.username || name}
                    size="small"
                    hoverable={!!user.user_id}
                    className="result-card"
                    styles={{ body: { padding: '12px 14px' } }}
                    onClick={() => {
                      if (!user.user_id) return;
                      openChat({
                        chat_id: user.user_id,
                        title: name,
                        type: 'user',
                        username: user.username,
                      });
                    }}
                  >
                    <Flex align="center" wrap gap={10}>
                      <ChatAvatar
                        chatId={user.user_id || ''}
                        title={name}
                        type="user"
                        accountIndex={activeIndex}
                        size={36}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <Flex align="center" wrap gap={6}>
                          <span className="result-title">{name}</span>
                          {user.username && (
                            <Typography.Text type="secondary">@{user.username}</Typography.Text>
                          )}
                          {user.is_self && <Tag color="blue">{t('contacts.tags.self')}</Tag>}
                          {user.bot && <Tag>{t('contacts.tags.bot')}</Tag>}
                          {user.verified && <Tag color="blue">{t('contacts.tags.verified')}</Tag>}
                          {user.premium && <Tag color="gold">{t('contacts.tags.premium')}</Tag>}
                          {user.is_contact && <Tag color="green">{t('contacts.tags.contact')}</Tag>}
                        </Flex>
                        <Flex wrap gap={12} style={{ marginTop: 4 }}>
                          {user.user_id && (
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                              {t('contacts.userId')}: <span className="mono">{user.user_id}</span>
                            </Typography.Text>
                          )}
                          {user.phone && (
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                              {t('contacts.phone')}: <span className="mono">+{user.phone}</span>
                            </Typography.Text>
                          )}
                        </Flex>
                      </div>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {t('contacts.openHint')}
                      </Typography.Text>
                    </Flex>
                  </Card>
                );
              })}
            </Flex>
          )}
        </Card>
      )}
    </Flex>
  );

  const archiveTab = (
    <Flex vertical gap={14}>
      <Card>
        <Form layout="vertical" requiredMark={false} onFinish={() => void searchArchive(0)}>
          <Row gutter={[12, 0]} align="bottom">
            <Col xs={24} md={12}>
              <Form.Item label={t('labels.keyword')} style={{ marginBottom: 12 }}>
                <Input
                  value={archiveQuery}
                  onChange={(event) => setArchiveQuery(event.target.value)}
                  placeholder={t('archive.keywordPlaceholder')}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col xs={12} md={5}>
              <Form.Item label={t('archive.statusLabel')} style={{ marginBottom: 12 }}>
                <Select
                  value={archiveStatus}
                  onChange={setArchiveStatus}
                  style={{ width: '100%' }}
                  options={[
                    { value: 'all', label: t('common:common.all') },
                    { value: 'deleted', label: t('archive.deleted') },
                    { value: 'kept', label: t('archive.kept') },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col xs={12} md={7}>
              <Form.Item label=" " colon={false} style={{ marginBottom: 12 }}>
                <Button type="primary" htmlType="submit" loading={archiveLoading} icon={<Database size={14} />} block>
                  {t('archive.submit')}
                </Button>
              </Form.Item>
            </Col>
          </Row>
        </Form>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('archive.tip')}
        </Typography.Text>
      </Card>

      {archiveError && <Notice tone="bad">{archiveError}</Notice>}

      {archiveSearched && archiveRows !== null && (
        <Card
          title={
            <span>
              {t('archive.resultsTitle')}{' '}
              <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
                {t('archive.resultsSub', { total: fmtNum(archiveTotal), loaded: archiveRows.length })}
              </Typography.Text>
            </span>
          }
          extra={
            archiveRows.length < archiveTotal && (
              <Button size="small" loading={archiveMore} onClick={() => void searchArchive(archiveRows.length)}>
                {t('archive.loadMore')}
              </Button>
            )
          }
        >
          {archiveLoading ? (
            <div className="loading-box">
              <Spin size="small" />
              {t('common:common.loading')}
            </div>
          ) : archiveRows.length === 0 ? (
            <Empty title={t('archive.emptyTitle')} hint={t('archive.emptyHint')} />
          ) : (
            <Flex vertical gap={10}>
              {archiveRows.map((row) => (
                <Card
                  key={`${row.account_index}:${row.chat_id}:${row.message_id}`}
                  size="small"
                  hoverable
                  className="result-card"
                  styles={{ body: { padding: '12px 14px' } }}
                  onClick={() =>
                    openChat({
                      chat_id: row.chat_id,
                      title: row.chat_title || row.chat_id,
                      type: row.chat_type || 'unknown',
                      username: row.chat_username,
                      message_id: row.message_id,
                    })
                  }
                  title={
                    <Flex align="center" wrap gap={8}>
                      <span className="result-title">{row.chat_title || row.chat_id}</span>
                      {row.chat_type && <Tag style={{ marginInlineEnd: 0 }}>{chatTypeLabel(row.chat_type)}</Tag>}
                      {row.chat_username && (
                        <Typography.Text type="secondary" style={{ fontWeight: 400 }}>
                          @{row.chat_username}
                        </Typography.Text>
                      )}
                      {row.deleted ? (
                        <Tag color="red" style={{ marginInlineEnd: 0 }}>
                          {t('archive.deleted')}
                        </Tag>
                      ) : (
                        <Tag color="green" style={{ marginInlineEnd: 0 }}>
                          {t('archive.kept')}
                        </Tag>
                      )}
                    </Flex>
                  }
                  extra={
                    <Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
                      {fmtTime(row.date)}
                    </Typography.Text>
                  }
                >
                  <div className="result-text">
                    {row.text || (row.has_media ? t('archive.mediaOnly') : t('emptyMessage'))}
                  </div>
                  <Flex wrap gap={10} style={{ marginTop: 6 }}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {row.out ? t('me') : row.from_name || row.from_id || t('unknownSender')}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t('messageId', { id: row.message_id })}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      #{row.account_index}
                    </Typography.Text>
                    {row.deleted && row.deleted_at && (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {fmtTime(row.deleted_at)}
                      </Typography.Text>
                    )}
                  </Flex>
                </Card>
              ))}
            </Flex>
          )}
        </Card>
      )}
    </Flex>
  );

  const renderResolved = (data: Record<string, any>, keys: string[], labelPrefix: string) => (
    <Flex vertical gap={10} style={{ marginTop: 12 }}>
      <Flex align="center" wrap gap={8}>
        <ChatAvatar
          chatId={String(data.chat_id || data.peer_id || '')}
          title={data.title || data.name}
          type={data.type || 'unknown'}
          accountIndex={activeIndex}
          size={36}
        />
        <span className="result-title">{data.title || data.name || data.username || '—'}</span>
        {data.username && <Typography.Text type="secondary">@{data.username}</Typography.Text>}
        {data.verified && <Tag color="blue">{t('resolve.tags.verified')}</Tag>}
        {data.premium && <Tag color="gold">{t('resolve.tags.premium')}</Tag>}
        {data.bot && <Tag>{t('resolve.tags.bot')}</Tag>}
        {data.is_self && <Tag color="blue">{t('resolve.tags.self')}</Tag>}
        {data.is_contact && <Tag color="green">{t('resolve.tags.contact')}</Tag>}
        <span className="spacer" />
        {data.chat_id && (
          <Button
            size="small"
            type="primary"
            onClick={() =>
              openChat({
                chat_id: String(data.chat_id),
                title: data.title || data.name || String(data.chat_id),
                type: data.type || 'unknown',
                username: data.username,
              })
            }
          >
            {t('resolve.openChat')}
          </Button>
        )}
      </Flex>
      <Descriptions size="small" bordered column={1} items={describeRows(data, keys, labelPrefix)} />
    </Flex>
  );

  const PREVIEW_EXAMPLES = ['https://telegram.org', 'https://github.com', 'https://t.me/telegram'];

  const PREVIEW_KEYS = [
    'url',
    'found',
    'pending',
    'empty',
    'not_modified',
    'page_url',
    'display_url',
    'type',
    'site_name',
    'title',
    'description',
    'author',
    'duration',
    'has_large_media',
    'embed_url',
    'embed_type',
    'photo_id',
    'photo_width',
    'photo_height',
    'document_id',
    'file_name',
    'size',
    'mime',
    'id',
    'date',
  ];

  const resolveTab = (
    <Flex vertical gap={14}>
      <Card title={<Flex align="center" gap={8}><AtSign size={15} />{t('resolve.title')}</Flex>}>
        <Form layout="vertical" requiredMark={false} onFinish={() => void doResolve()}>
          <Row gutter={[12, 0]} align="bottom">
            <Col xs={24} md={16}>
              <Form.Item label={t('resolve.inputLabel')} style={{ marginBottom: 12 }}>
                <Input
                  value={resolveInput}
                  onChange={(event) => setResolveInput(event.target.value)}
                  placeholder={t('resolve.placeholder')}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item label=" " colon={false} style={{ marginBottom: 12 }}>
                <Button type="primary" htmlType="submit" loading={resolveLoading} icon={<AtSign size={14} />} block>
                  {t('resolve.submit')}
                </Button>
              </Form.Item>
            </Col>
          </Row>
        </Form>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('resolve.tipPrefix')}
          <span className="mono">resolve_username</span>
          {t('resolve.tipSuffix')}
        </Typography.Text>
        {resolveError && <Alert type="error" showIcon message={resolveError} style={{ marginTop: 12 }} />}
        {resolveData && renderResolved(resolveData, RESOLVE_KEYS, 'resolve.fields')}
      </Card>

      <Card title={<Flex align="center" gap={8}><Phone size={15} />{t('phone.title')}</Flex>}>
        <Form layout="vertical" requiredMark={false} onFinish={() => void doResolvePhone()}>
          <Row gutter={[12, 0]} align="bottom">
            <Col xs={24} md={16}>
              <Form.Item label={t('phone.inputLabel')} style={{ marginBottom: 12 }}>
                <Input
                  value={phoneInput}
                  onChange={(event) => setPhoneInput(event.target.value)}
                  placeholder={t('phone.placeholder')}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item label=" " colon={false} style={{ marginBottom: 12 }}>
                <Button type="primary" htmlType="submit" loading={phoneLoading} icon={<Phone size={14} />} block>
                  {t('phone.submit')}
                </Button>
              </Form.Item>
            </Col>
          </Row>
        </Form>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('phone.tipPrefix')}
          <span className="mono">resolve_phone</span>
          {t('phone.tipSuffix')}
        </Typography.Text>
        {phoneError && <Alert type="error" showIcon message={phoneError} style={{ marginTop: 12 }} />}
        {phoneData && renderResolved(phoneData, PHONE_KEYS, 'resolve.fields')}
      </Card>

      <Card title={<Flex align="center" gap={8}><UserCheck size={15} />{t('check.title')}</Flex>}>
        <Form layout="vertical" requiredMark={false} onFinish={() => void doCheckUsername()}>
          <Row gutter={[12, 0]} align="bottom">
            <Col xs={24} md={10}>
              <Form.Item label={t('check.usernameLabel')} style={{ marginBottom: 12 }}>
                <Input
                  value={checkInput}
                  onChange={(event) => setCheckInput(event.target.value)}
                  placeholder={t('check.usernamePlaceholder')}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item label={t('check.chatLabel')} style={{ marginBottom: 12 }}>
                <Input
                  value={checkChat}
                  onChange={(event) => setCheckChat(event.target.value)}
                  placeholder={t('check.chatPlaceholder')}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={6}>
              <Form.Item label=" " colon={false} style={{ marginBottom: 12 }}>
                <Button type="primary" htmlType="submit" loading={checkLoading} icon={<UserCheck size={14} />} block>
                  {t('check.submit')}
                </Button>
              </Form.Item>
            </Col>
          </Row>
        </Form>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('check.tipPrefix')}
          <span className="mono">check_username</span>
          {t('check.tipSuffix')}
        </Typography.Text>
        {checkError && <Alert type="error" showIcon message={checkError} style={{ marginTop: 12 }} />}
        {checkData && (
          <Flex vertical gap={10} style={{ marginTop: 12 }}>
            <Flex align="center" wrap gap={8}>
              <span className="result-title">{checkData.username || '—'}</span>
              {checkData.available ? (
                <Tag color="green">{t('check.available')}</Tag>
              ) : (
                <Tag color="red">{t('check.taken')}</Tag>
              )}
              <Tag>{checkData.target === 'channel' ? t('check.targetChannel') : t('check.targetAccount')}</Tag>
              {checkData.chat_id && (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('resolve.fields.chat_id')}: <span className="mono">{checkData.chat_id}</span>
                </Typography.Text>
              )}
            </Flex>
            <Descriptions
              size="small"
              bordered
              column={1}
              items={describeRows(checkData, ['checked', 'available', 'username', 'target', 'chat_id'], 'check.fields')}
            />
          </Flex>
        )}
      </Card>

      <Card title={<Flex align="center" gap={8}><Link2 size={15} />{t('invite.title')}</Flex>}>
        <Form layout="vertical" requiredMark={false} onFinish={() => void doInvite()}>
          <Row gutter={[12, 0]} align="bottom">
            <Col xs={24} md={16}>
              <Form.Item label={t('invite.inputLabel')} style={{ marginBottom: 12 }}>
                <Input
                  value={inviteInput}
                  onChange={(event) => setInviteInput(event.target.value)}
                  placeholder={t('invite.placeholder')}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item label=" " colon={false} style={{ marginBottom: 12 }}>
                <Button type="primary" htmlType="submit" loading={inviteLoading} icon={<Link2 size={14} />} block>
                  {t('invite.submit')}
                </Button>
              </Form.Item>
            </Col>
          </Row>
        </Form>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('invite.tipPrefix')}
          <span className="mono">get_chat_invite_info</span>
          {t('invite.tipSuffix')}
        </Typography.Text>
        {inviteError && <Alert type="error" showIcon message={inviteError} style={{ marginTop: 12 }} />}
        {inviteData && (
          <Flex vertical gap={10} style={{ marginTop: 12 }}>
            <Flex align="center" wrap gap={8}>
              <span className="result-title">{inviteData.title || inviteData.chat_id || inviteData.hash || '—'}</span>
              {inviteData.already_member ? (
                <Tag color="green">{t('invite.memberYes')}</Tag>
              ) : (
                <Tag>{t('invite.memberNo')}</Tag>
              )}
              {inviteData.verified && <Tag color="blue">{t('resolve.tags.verified')}</Tag>}
              {inviteData.request_needed && <Tag color="orange">{t('invite.requestTag')}</Tag>}
            </Flex>
            <Descriptions size="small" bordered column={1} items={describeRows(inviteData, INVITE_KEYS, 'invite.fields')} />
          </Flex>
        )}
      </Card>

      <Card title={<Flex align="center" gap={8}><Globe size={15} />{t('preview.title')}</Flex>}>
        <Form layout="vertical" requiredMark={false} onFinish={() => void doPreview()}>
          <Row gutter={[12, 0]} align="bottom">
            <Col xs={24} md={16}>
              <Form.Item label={t('preview.inputLabel')} style={{ marginBottom: 12 }}>
                <Input
                  value={previewInput}
                  onChange={(event) => setPreviewInput(event.target.value)}
                  placeholder={t('preview.placeholder')}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item label=" " colon={false} style={{ marginBottom: 12 }}>
                <Button type="primary" htmlType="submit" loading={previewLoading} icon={<Globe size={14} />} block>
                  {t('preview.submit')}
                </Button>
              </Form.Item>
            </Col>
          </Row>
        </Form>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('preview.tipPrefix')}
          <span className="mono">get_web_page_preview</span>
          {t('preview.tipSuffix')}
        </Typography.Text>
        <Flex align="center" wrap gap={6} style={{ marginTop: 8 }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('preview.examples')}
          </Typography.Text>
          {PREVIEW_EXAMPLES.map((example) => (
            <Button key={example} size="small" disabled={previewLoading} onClick={() => void doPreview(example)}>
              {example}
            </Button>
          ))}
        </Flex>
        <div ref={previewResultRef}>
          {previewError && <Alert type="error" showIcon message={previewError} style={{ marginTop: 12 }} />}
          {previewData &&
            (() => {
              const isFound = !!previewData.found && !previewData.pending && !previewData.not_modified;
              const pageUrl = previewData.page_url || previewData.url || '';
              return (
                <Flex vertical gap={10} style={{ marginTop: 12 }}>
                  <Flex align="center" wrap gap={8}>
                    <span className="result-title">
                      {previewData.title || previewData.site_name || previewData.page_url || previewData.url || '—'}
                    </span>
                    {previewData.found ? (
                      <Tag color="green">{t('preview.found')}</Tag>
                    ) : previewData.pending ? (
                      <Tag color="orange">{t('preview.pending')}</Tag>
                    ) : previewData.not_modified ? (
                      <Tag color="blue">{t('preview.notModified')}</Tag>
                    ) : previewData.empty ? (
                      <Tag>{t('preview.empty')}</Tag>
                    ) : (
                      <Tag>{t('preview.notFound')}</Tag>
                    )}
                    {previewData.type && <Tag>{previewData.type}</Tag>}
                    {previewData.site_name && (
                      <Typography.Text type="secondary">{previewData.site_name}</Typography.Text>
                    )}
                  </Flex>
                  {isFound ? (
                    <Card size="small" styles={{ body: { padding: 12 } }}>
                      <Flex gap={12} align="flex-start">
                        <div
                          style={{
                            width: 92,
                            height: 92,
                            flex: '0 0 92px',
                            borderRadius: 8,
                            background: 'var(--panel-2)',
                            border: '1px solid var(--line-soft)',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 4,
                            color: 'var(--muted)',
                            fontSize: 11,
                            padding: 4,
                          }}
                        >
                          {previewData.photo_width ? (
                            <>
                              <ImageIcon size={22} />
                              <span>
                                {previewData.photo_width}×{previewData.photo_height}
                              </span>
                            </>
                          ) : previewData.file_name ? (
                            <>
                              <FileText size={22} />
                              <span
                                style={{
                                  maxWidth: 82,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {previewData.file_name}
                              </span>
                            </>
                          ) : previewData.embed_type ? (
                            <>
                              <Link2 size={22} />
                              <span>{previewData.embed_type}</span>
                            </>
                          ) : (
                            <>
                              <Globe size={22} />
                              <span>{t('preview.noMedia')}</span>
                            </>
                          )}
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            {previewData.site_name || previewData.display_url || pageUrl}
                          </Typography.Text>
                          <div style={{ fontWeight: 600, fontSize: 15, margin: '2px 0 4px', color: 'var(--text)' }}>
                            {previewData.title || pageUrl || '—'}
                          </div>
                          {previewData.description && (
                            <Typography.Paragraph
                              style={{
                                marginBottom: 6,
                                color: 'var(--text-2)',
                                whiteSpace: 'pre-wrap',
                                display: '-webkit-box',
                                WebkitLineClamp: 5,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                              }}
                            >
                              {previewData.description}
                            </Typography.Paragraph>
                          )}
                          <Flex align="center" wrap gap={8}>
                            {pageUrl && (
                              <Typography.Link href={pageUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
                                {previewData.display_url || pageUrl}
                              </Typography.Link>
                            )}
                            {previewData.author && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {t('preview.authorLabel')}: {previewData.author}
                              </Typography.Text>
                            )}
                            {typeof previewData.duration === 'number' && previewData.duration > 0 && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {t('preview.durationLabel')}: {previewData.duration}s
                              </Typography.Text>
                            )}
                            {previewData.has_large_media && <Tag color="blue">{t('preview.largeMedia')}</Tag>}
                            {previewData.embed_type && (
                              <Tag>
                                {t('preview.embedLabel')}: {previewData.embed_type}
                              </Tag>
                            )}
                          </Flex>
                        </div>
                      </Flex>
                    </Card>
                  ) : previewData.pending ? (
                    <Alert type="info" showIcon message={t('preview.pendingHint')} />
                  ) : previewData.not_modified ? (
                    <Alert type="info" showIcon message={t('preview.notModifiedHint')} />
                  ) : (
                    <Empty title={t('preview.emptyTitle')} hint={t('preview.emptyHint')} />
                  )}
                  <Descriptions
                    size="small"
                    bordered
                    column={1}
                    items={describeRows(previewData, PREVIEW_KEYS, 'preview.fields')}
                  />
                </Flex>
              );
            })()}
        </div>
      </Card>

      <Card title={<Flex align="center" gap={8}><Compass size={15} />{t('recs.title')}</Flex>}>
        <Form layout="vertical" requiredMark={false} onFinish={() => void doChannelRecs()}>
          <Row gutter={[12, 0]} align="bottom">
            <Col xs={24} md={16}>
              <Form.Item label={t('recs.chatLabel')} style={{ marginBottom: 12 }}>
                <Input
                  value={recsChat}
                  onChange={(event) => setRecsChat(event.target.value)}
                  placeholder={t('recs.chatPlaceholder')}
                  allowClear
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item label=" " colon={false} style={{ marginBottom: 12 }}>
                <Button type="primary" htmlType="submit" loading={recsLoading} icon={<Compass size={14} />} block>
                  {t('recs.submit')}
                </Button>
              </Form.Item>
            </Col>
          </Row>
        </Form>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('recs.tipPrefix')}
          <span className="mono">get_channel_recommendations</span>
          {t('recs.tipSuffix')}
        </Typography.Text>
        {recsError && <Alert type="error" showIcon message={recsError} style={{ marginTop: 12 }} />}
        {recsData && (
          <Flex vertical gap={10} style={{ marginTop: 12 }}>
            <Flex align="center" wrap gap={8}>
              <Tag>{t('recs.count', { n: recsData.count ?? recsData.recommendations?.length ?? 0 })}</Tag>
              <Tag>{t('recs.total', { n: recsData.total ?? 0 })}</Tag>
              {recsData.chat_id && (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('resolve.fields.chat_id')}: <span className="mono">{recsData.chat_id}</span>
                </Typography.Text>
              )}
            </Flex>
            {(recsData.recommendations || []).length === 0 ? (
              <Empty title={t('recs.emptyTitle')} hint={t('recs.emptyHint')} />
            ) : (
              <Flex vertical gap={8}>
                {(recsData.recommendations || []).map((item: any) => {
                  const name = item.title || item.username || item.chat_id || '—';
                  return (
                    <Card key={item.chat_id || name} size="small" styles={{ body: { padding: '10px 12px' } }}>
                      <Flex align="center" wrap gap={10}>
                        <ChatAvatar
                          chatId={String(item.chat_id || '')}
                          title={item.title}
                          type={item.type || 'channel'}
                          accountIndex={activeIndex}
                          size={36}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Flex align="center" wrap gap={6}>
                            <span className="result-title">{name}</span>
                            {item.username && <Typography.Text type="secondary">@{item.username}</Typography.Text>}
                            {item.verified && <Tag color="blue">{t('resolve.tags.verified')}</Tag>}
                            {item.premium && <Tag color="gold">{t('resolve.tags.premium')}</Tag>}
                            {item.broadcast && <Tag>{t('recs.tags.broadcast')}</Tag>}
                            {item.megagroup && <Tag>{t('recs.tags.megagroup')}</Tag>}
                            {item.is_public && <Tag color="green">{t('recs.tags.public')}</Tag>}
                            {item.am_in && <Tag color="blue">{t('recs.tags.joined')}</Tag>}
                            {item.am_creator && <Tag color="purple">{t('recs.tags.creator')}</Tag>}
                          </Flex>
                          <Flex wrap gap={10} style={{ marginTop: 4 }}>
                            {item.chat_id && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {t('resolve.fields.chat_id')}: <span className="mono">{item.chat_id}</span>
                              </Typography.Text>
                            )}
                            {item.members_count !== undefined && item.members_count !== null && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {t('resolve.fields.members_count')}: {fmtNum(item.members_count)}
                              </Typography.Text>
                            )}
                          </Flex>
                          {item.about && (
                            <Typography.Paragraph
                              type="secondary"
                              style={{ marginBottom: 0, marginTop: 4, fontSize: 12.5, whiteSpace: 'pre-wrap' }}
                            >
                              {item.about}
                            </Typography.Paragraph>
                          )}
                        </div>
                        {item.chat_id && (
                          <Button
                            size="small"
                            type="primary"
                            onClick={() =>
                              openChat({
                                chat_id: String(item.chat_id),
                                title: item.title || String(item.chat_id),
                                type: item.type || 'channel',
                                username: item.username,
                              })
                            }
                          >
                            {t('resolve.openChat')}
                          </Button>
                        )}
                      </Flex>
                    </Card>
                  );
                })}
              </Flex>
            )}
          </Flex>
        )}
      </Card>

      <Card title={<Flex align="center" gap={8}><ShieldCheck size={15} />{t('admined.title')}</Flex>}>
        <Flex vertical gap={10}>
          <Flex align="center" wrap gap={16}>
            <Checkbox checked={adminedByLocation} onChange={(event) => setAdminedByLocation(event.target.checked)}>
              {t('admined.byLocation')}
            </Checkbox>
            <Checkbox checked={adminedCheckLimit} onChange={(event) => setAdminedCheckLimit(event.target.checked)}>
              {t('admined.checkLimit')}
            </Checkbox>
            <Button type="primary" loading={adminedLoading} icon={<ShieldCheck size={14} />} onClick={() => void doAdmined()}>
              {t('admined.submit')}
            </Button>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('admined.tipPrefix')}
            <span className="mono">get_admined_public_channels</span>
            {t('admined.tipSuffix')}
          </Typography.Text>
        </Flex>
        {adminedError && <Alert type="error" showIcon message={adminedError} style={{ marginTop: 12 }} />}
        {adminedData && (
          <Flex vertical gap={10} style={{ marginTop: 12 }}>
            <Flex align="center" wrap gap={8}>
              <Tag>{t('admined.count', { n: adminedData.count ?? adminedData.channels?.length ?? 0 })}</Tag>
              <Tag>{t('admined.total', { n: adminedData.total ?? 0 })}</Tag>
            </Flex>
            {(adminedData.channels || []).length === 0 ? (
              <Empty title={t('admined.emptyTitle')} hint={t('admined.emptyHint')} />
            ) : (
              <Flex vertical gap={8}>
                {(adminedData.channels || []).map((item: any) => {
                  const name = item.title || item.username || item.chat_id || '—';
                  const usernames: string[] = (Array.isArray(item.usernames) ? item.usernames : [])
                    .map((entry: any) => (typeof entry === 'string' ? entry : entry?.username))
                    .filter(Boolean)
                    .map((entry: string) => `@${entry.replace(/^@/, '')}`);
                  return (
                    <Card key={item.chat_id || name} size="small" styles={{ body: { padding: '10px 12px' } }}>
                      <Flex align="center" wrap gap={10}>
                        <ChatAvatar
                          chatId={String(item.chat_id || '')}
                          title={item.title}
                          type={item.type || 'channel'}
                          accountIndex={activeIndex}
                          size={36}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Flex align="center" wrap gap={6}>
                            <span className="result-title">{name}</span>
                            {item.username && <Typography.Text type="secondary">@{item.username}</Typography.Text>}
                            {item.verified && <Tag color="blue">{t('resolve.tags.verified')}</Tag>}
                            {item.premium && <Tag color="gold">{t('resolve.tags.premium')}</Tag>}
                            {item.broadcast && <Tag>{t('recs.tags.broadcast')}</Tag>}
                            {item.megagroup && <Tag>{t('recs.tags.megagroup')}</Tag>}
                            {item.forum && <Tag>{t('admined.forum')}</Tag>}
                            {item.is_public && <Tag color="green">{t('recs.tags.public')}</Tag>}
                            {item.am_in && <Tag color="blue">{t('recs.tags.joined')}</Tag>}
                            {item.am_creator && <Tag color="purple">{t('recs.tags.creator')}</Tag>}
                          </Flex>
                          <Flex wrap gap={10} style={{ marginTop: 4 }}>
                            {item.chat_id && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {t('resolve.fields.chat_id')}: <span className="mono">{item.chat_id}</span>
                              </Typography.Text>
                            )}
                            {item.members_count !== undefined && item.members_count !== null && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {t('resolve.fields.members_count')}: {fmtNum(item.members_count)}
                              </Typography.Text>
                            )}
                            {usernames.length > 0 && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {t('admined.usernames')}: {usernames.join(', ')}
                              </Typography.Text>
                            )}
                          </Flex>
                          {item.about && (
                            <Typography.Paragraph
                              type="secondary"
                              style={{ marginBottom: 0, marginTop: 4, fontSize: 12.5, whiteSpace: 'pre-wrap' }}
                            >
                              {item.about}
                            </Typography.Paragraph>
                          )}
                        </div>
                        {item.chat_id && (
                          <Button
                            size="small"
                            type="primary"
                            onClick={() =>
                              openChat({
                                chat_id: String(item.chat_id),
                                title: item.title || String(item.chat_id),
                                type: item.type || 'channel',
                                username: item.username,
                              })
                            }
                          >
                            {t('resolve.openChat')}
                          </Button>
                        )}
                      </Flex>
                    </Card>
                  );
                })}
              </Flex>
            )}
          </Flex>
        )}
      </Card>

      <Card title={<Flex align="center" gap={8}><Bot size={15} />{t('adminedBots.title')}</Flex>}>
        <Flex vertical gap={10}>
          <Flex align="center" wrap gap={16}>
            <Button type="primary" loading={adminedBotsLoading} icon={<Bot size={14} />} onClick={() => void doAdminedBots()}>
              {t('adminedBots.submit')}
            </Button>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('adminedBots.tipPrefix')}
            <span className="mono">get_admined_bots</span>
            {t('adminedBots.tipSuffix')}
          </Typography.Text>
        </Flex>
        {adminedBotsError && <Alert type="error" showIcon message={adminedBotsError} style={{ marginTop: 12 }} />}
        {adminedBotsData && (
          <Flex vertical gap={10} style={{ marginTop: 12 }}>
            <Flex align="center" wrap gap={8}>
              <Tag>{t('adminedBots.count', { n: adminedBotsData.count ?? adminedBotsData.bots?.length ?? 0 })}</Tag>
            </Flex>
            {(adminedBotsData.bots || []).length === 0 ? (
              <Empty title={t('adminedBots.emptyTitle')} hint={t('adminedBots.emptyHint')} />
            ) : (
              <Flex vertical gap={8}>
                {(adminedBotsData.bots || []).map((item: any) => (
                  <Card key={item.user_id || item.username || item.name} size="small" styles={{ body: { padding: '10px 12px' } }}>
                    <Flex align="center" wrap gap={10}>
                      <ChatAvatar
                        chatId={String(item.user_id || '')}
                        title={item.name}
                        type="bot"
                        accountIndex={activeIndex}
                        size={36}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <Flex align="center" wrap gap={6}>
                          <span className="result-title">{item.name || item.username || item.user_id || '—'}</span>
                          {item.username && <Typography.Text type="secondary">@{item.username}</Typography.Text>}
                          {item.bot && <Tag color="blue">{t('resolve.tags.bot')}</Tag>}
                          {item.verified && <Tag color="blue">{t('resolve.tags.verified')}</Tag>}
                          {item.premium && <Tag color="gold">{t('resolve.tags.premium')}</Tag>}
                          {item.is_contact && <Tag>{t('resolve.tags.contact')}</Tag>}
                          {item.is_self && <Tag color="purple">{t('resolve.tags.self')}</Tag>}
                        </Flex>
                        <Flex wrap gap={10} style={{ marginTop: 4 }}>
                          {item.user_id && (
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                              {t('resolve.fields.user_id')}: <span className="mono">{item.user_id}</span>
                            </Typography.Text>
                          )}
                          {item.phone && (
                            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                              {t('resolve.fields.phone')}: <span className="mono">+{item.phone}</span>
                            </Typography.Text>
                          )}
                        </Flex>
                      </div>
                      {item.user_id && (
                        <Button
                          size="small"
                          type="primary"
                          onClick={() =>
                            openChat({
                              chat_id: String(item.user_id),
                              title: item.name || String(item.user_id),
                              type: 'bot',
                              username: item.username,
                            })
                          }
                        >
                          {t('resolve.openChat')}
                        </Button>
                      )}
                    </Flex>
                  </Card>
                ))}
              </Flex>
            )}
          </Flex>
        )}
      </Card>

      <Card title={<Flex align="center" gap={8}><Users size={15} />{t('contactStatuses.title')}</Flex>}>
        <Flex vertical gap={10}>
          <Flex align="center" wrap gap={16}>
            <Button
              type="primary"
              loading={contactStatusesLoading}
              icon={<Users size={14} />}
              onClick={() => void doContactStatuses()}
            >
              {t('contactStatuses.submit')}
            </Button>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('contactStatuses.tipPrefix')}
            <span className="mono">get_contact_statuses</span>
            {t('contactStatuses.tipSuffix')}
          </Typography.Text>
        </Flex>
        {contactStatusesError && <Alert type="error" showIcon message={contactStatusesError} style={{ marginTop: 12 }} />}
        {contactStatusesData && (
          <Flex vertical gap={10} style={{ marginTop: 12 }}>
            <Flex align="center" wrap gap={8}>
              <Tag>
                {t('contactStatuses.count', { n: contactStatusesData.count ?? contactStatusesData.statuses?.length ?? 0 })}
              </Tag>
            </Flex>
            {(contactStatusesData.statuses || []).length === 0 ? (
              <Empty title={t('contactStatuses.emptyTitle')} hint={t('contactStatuses.emptyHint')} />
            ) : (
              <Flex vertical gap={6}>
                {(contactStatusesData.statuses || []).map((item: any, index: number) => (
                  <Flex
                    key={`${item.user_id || index}`}
                    align="center"
                    wrap
                    gap={8}
                    style={{ padding: '6px 8px', border: '1px solid var(--line-soft)', borderRadius: 8 }}
                  >
                    <span className="result-title">{item.name || item.username || item.user_id || '—'}</span>
                    {item.username && <Typography.Text type="secondary">@{item.username}</Typography.Text>}
                    <Tag color={item.status === 'online' ? 'green' : item.status === 'offline' ? 'default' : 'blue'}>
                      {t(`contactStatuses.statuses.${item.status || 'empty'}`, {
                        defaultValue: item.status || 'empty',
                      })}
                    </Tag>
                    {item.was_online && (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {t('contactStatuses.wasOnline', { time: fmtTime(item.was_online) })}
                      </Typography.Text>
                    )}
                    {item.expires && (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {t('contactStatuses.expires', { time: fmtTime(item.expires) })}
                      </Typography.Text>
                    )}
                    {item.by_me && <Tag color="purple">{t('contactStatuses.byMe')}</Tag>}
                    {item.user_id && (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        <span className="mono">{item.user_id}</span>
                      </Typography.Text>
                    )}
                  </Flex>
                ))}
              </Flex>
            )}
          </Flex>
        )}
      </Card>

      <Card title={<Flex align="center" gap={8}><CalendarDays size={15} />{t('calendar.title')}</Flex>}>
        <Flex vertical gap={10}>
          <Flex align="center" wrap gap={10}>
            <Input
              style={{ width: 200 }}
              value={calChat}
              onChange={(event) => setCalChat(event.target.value)}
              placeholder={t('calendar.chatPlaceholder')}
            />
            <Select
              style={{ width: 170 }}
              value={calFilter}
              onChange={setCalFilter}
              options={filterOptions.filter((item) => item.value !== 'all')}
            />
            <InputNumber
              style={{ width: 150 }}
              min={0}
              value={calOffsetId}
              onChange={(value) => setCalOffsetId(typeof value === 'number' ? value : null)}
              placeholder={t('calendar.offsetPlaceholder')}
            />
            <Button
              type="primary"
              loading={calLoading}
              icon={<CalendarDays size={14} />}
              onClick={() => void doSearchCalendar(false)}
            >
              {t('calendar.submitCalendar')}
            </Button>
            <Button loading={posLoading} onClick={() => void doSearchCalendar(true)}>
              {t('calendar.submitPositions')}
            </Button>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('calendar.tipPrefix')}
            <span className="mono">get_search_results_calendar</span>
            {t('calendar.tipMid')}
            <span className="mono">get_search_results_positions</span>
            {t('calendar.tipSuffix')}
          </Typography.Text>
        </Flex>
        {calError && <Alert type="error" showIcon message={calError} style={{ marginTop: 12 }} />}
        {posError && <Alert type="error" showIcon message={posError} style={{ marginTop: 12 }} />}
        {calData && (
          <Flex vertical gap={8} style={{ marginTop: 12 }}>
            <Flex align="center" wrap gap={8}>
              <Tag>{t('calendar.filterTag', { filter: calData.filter || calFilter })}</Tag>
              <Tag>{t('calendar.count', { n: calData.count ?? 0 })}</Tag>
              <Tag>{t('calendar.messagesCount', { n: calData.messages_count ?? 0 })}</Tag>
              {calData.inexact && <Tag color="orange">{t('calendar.inexact')}</Tag>}
              {calData.min_date ? (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('calendar.minDate', { time: fmtTime(calData.min_date) })}
                </Typography.Text>
              ) : null}
              {calData.chat_id && (
                <Button
                  size="small"
                  type="link"
                  style={{ padding: 0 }}
                  onClick={() =>
                    openChat({
                      chat_id: String(calData.chat_id),
                      title: calChat.trim() || String(calData.chat_id),
                      type: 'group',
                    })
                  }
                >
                  {t('resolve.openChat')}
                </Button>
              )}
            </Flex>
            {(calData.periods || []).length === 0 ? (
              <Empty title={t('calendar.periodsEmpty')} hint={t('calendar.periodsEmptyHint')} />
            ) : (
              <Flex vertical gap={6}>
                {(calData.periods || []).map((period: any, index: number) => (
                  <Flex
                    key={`${period.date || index}`}
                    align="center"
                    wrap
                    gap={8}
                    style={{ padding: '6px 8px', border: '1px solid var(--line-soft)', borderRadius: 8 }}
                  >
                    <Typography.Text strong style={{ fontSize: 12.5 }}>
                      {fmtTime(period.date)}
                    </Typography.Text>
                    <Tag color="blue">{t('calendar.periodCount', { n: period.count ?? 0 })}</Tag>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      #{period.min_msg_id} – #{period.max_msg_id}
                    </Typography.Text>
                  </Flex>
                ))}
              </Flex>
            )}
            {(calData.messages || []).length > 0 && (
              <div>
                <Typography.Text strong style={{ fontSize: 12.5 }}>
                  {t('calendar.messagesTitle')}
                </Typography.Text>
                <Flex wrap gap={6} style={{ marginTop: 6 }}>
                  {(calData.messages || []).map((msg: any) => (
                    <Tag key={msg.message_id}>
                      #{msg.message_id} · {msg.text || (msg.has_media ? t('calendar.mediaMessage') : '—')}
                    </Tag>
                  ))}
                </Flex>
              </div>
            )}
          </Flex>
        )}
        {posData && (
          <Flex vertical gap={8} style={{ marginTop: 12 }}>
            <Flex align="center" wrap gap={8}>
              <Tag>{t('calendar.filterTag', { filter: posData.filter || calFilter })}</Tag>
              <Tag>{t('calendar.positionsCount', { n: posData.positions_count ?? 0 })}</Tag>
              <Tag>{t('calendar.limitTag', { n: posData.limit ?? 100 })}</Tag>
            </Flex>
            {(posData.positions || []).length === 0 ? (
              <Empty title={t('calendar.positionsEmpty')} hint={t('calendar.positionsEmptyHint')} />
            ) : (
              <Flex vertical gap={6}>
                {(posData.positions || []).map((item: any, index: number) => (
                  <Flex
                    key={`${item.msg_id || index}`}
                    align="center"
                    wrap
                    gap={8}
                    style={{ padding: '6px 8px', border: '1px solid var(--line-soft)', borderRadius: 8 }}
                  >
                    <Typography.Text strong style={{ fontSize: 12.5 }}>
                      #{item.msg_id}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {fmtTime(item.date)}
                    </Typography.Text>
                    <Tag>{t('calendar.offsetTag', { n: item.offset ?? index })}</Tag>
                    {posData.chat_id && (
                      <Button
                        size="small"
                        type="link"
                        style={{ padding: 0 }}
                        onClick={() =>
                          openChat({
                            chat_id: String(posData.chat_id),
                            title: calChat.trim() || String(posData.chat_id),
                            type: 'group',
                            message_id: item.msg_id,
                          })
                        }
                      >
                        {t('calendar.openMessage')}
                      </Button>
                    )}
                  </Flex>
                ))}
              </Flex>
            )}
          </Flex>
        )}
      </Card>

      <Card title={<Flex align="center" gap={8}><Compass size={15} />{t('leftChannels.title')}</Flex>}>
        <Flex vertical gap={10}>
          <Flex align="center" wrap gap={10}>
            <InputNumber
              style={{ width: 160 }}
              min={0}
              max={1000000}
              precision={0}
              value={leftOffset}
              onChange={(value) => setLeftOffset(typeof value === 'number' ? value : null)}
              placeholder={t('leftChannels.offsetPlaceholder')}
            />
            <Button
              type="primary"
              loading={leftLoading}
              icon={<Compass size={14} />}
              onClick={() => void doLeftChannels()}
            >
              {t('leftChannels.submit')}
            </Button>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('leftChannels.tipPrefix')}
            <span className="mono">get_left_channels</span>
            {t('leftChannels.tipSuffix')}
          </Typography.Text>
        </Flex>
        {leftCooldown !== null && (
          <Alert
            type="warning"
            showIcon
            style={{ marginTop: 12 }}
            message={t('leftChannels.cooldownTitle')}
            description={
              <Flex vertical gap={4}>
                <span>{formatCooldown(leftCooldown)}</span>
                <span>{t('leftChannels.cooldownHint')}</span>
                <span className="mono" style={{ fontSize: 12 }}>
                  Get left channels failed: TAKEOUT_INIT_DELAY_{leftCooldown}
                </span>
              </Flex>
            }
          />
        )}
        {leftError && <Alert type="error" showIcon message={leftError} style={{ marginTop: 12 }} />}
        {leftData && (
          <Flex vertical gap={10} style={{ marginTop: 12 }}>
            <Flex align="center" wrap gap={8}>
              <Tag>{t('leftChannels.count', { n: leftData.count ?? leftData.channels?.length ?? 0 })}</Tag>
              <Tag>{t('leftChannels.total', { n: leftData.total ?? 0 })}</Tag>
              <Tag>{t('leftChannels.offsetTag', { n: leftData.offset ?? 0 })}</Tag>
              {leftData.takeout && <Tag color="blue">{t('leftChannels.takeoutTag')}</Tag>}
            </Flex>
            {leftData.finish_error && (
              <Alert
                type="warning"
                showIcon
                message={t('leftChannels.finishError', { error: leftData.finish_error })}
              />
            )}
            {(leftData.channels || []).length === 0 ? (
              <Empty title={t('leftChannels.emptyTitle')} hint={t('leftChannels.emptyHint')} />
            ) : (
              <Flex vertical gap={8}>
                {(leftData.channels || []).map((item: any) => {
                  const name = item.title || item.username || item.chat_id || '—';
                  const usernames: string[] = (Array.isArray(item.usernames) ? item.usernames : [])
                    .map((entry: any) => (typeof entry === 'string' ? entry : entry?.username))
                    .filter(Boolean)
                    .map((entry: string) => `@${entry.replace(/^@/, '')}`);
                  return (
                    <Card key={item.chat_id || name} size="small" styles={{ body: { padding: '10px 12px' } }}>
                      <Flex align="center" wrap gap={10}>
                        <ChatAvatar
                          chatId={String(item.chat_id || '')}
                          title={item.title}
                          type={item.type || 'channel'}
                          accountIndex={activeIndex}
                          size={36}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Flex align="center" wrap gap={6}>
                            <span className="result-title">{name}</span>
                            {item.username && <Typography.Text type="secondary">@{item.username}</Typography.Text>}
                            {item.verified && <Tag color="blue">{t('resolve.tags.verified')}</Tag>}
                            {item.premium && <Tag color="gold">{t('resolve.tags.premium')}</Tag>}
                            {item.broadcast && <Tag>{t('recs.tags.broadcast')}</Tag>}
                            {item.megagroup && <Tag>{t('recs.tags.megagroup')}</Tag>}
                            {item.forum && <Tag>{t('admined.forum')}</Tag>}
                          </Flex>
                          <Flex wrap gap={10} style={{ marginTop: 4 }}>
                            {item.chat_id && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {t('leftChannels.chatId')}: <span className="mono">{item.chat_id}</span>
                              </Typography.Text>
                            )}
                            {item.members_count !== undefined && item.members_count !== null && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {t('leftChannels.members', { n: fmtNum(item.members_count) })}
                              </Typography.Text>
                            )}
                            {usernames.length > 0 && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {t('leftChannels.usernames')}: {usernames.join(', ')}
                              </Typography.Text>
                            )}
                          </Flex>
                        </div>
                        {item.chat_id && (
                          <Button
                            size="small"
                            type="primary"
                            onClick={() =>
                              openChat({
                                chat_id: String(item.chat_id),
                                title: item.title || String(item.chat_id),
                                type: item.type || 'channel',
                                username: item.username,
                              })
                            }
                          >
                            {t('resolve.openChat')}
                          </Button>
                        )}
                      </Flex>
                    </Card>
                  );
                })}
              </Flex>
            )}
          </Flex>
        )}
      </Card>

      <Card title={<Flex align="center" gap={8}><FileText size={15} />{t('chatSummary.title')}</Flex>}>
        <Flex vertical gap={10}>
          <Flex align="center" wrap gap={10}>
            <Input
              style={{ flex: '1 1 240px', maxWidth: 360 }}
              value={sumChat}
              onChange={(event) => setSumChat(event.target.value)}
              placeholder={t('chatSummary.chatPlaceholder')}
              onPressEnter={() => void doChatSummary()}
              allowClear
            />
            <InputNumber
              style={{ width: 130 }}
              min={1}
              max={50}
              precision={0}
              value={sumLimit}
              onChange={(value) => setSumLimit(typeof value === 'number' ? value : 10)}
              addonBefore="limit"
            />
            <Checkbox checked={sumFetch} onChange={(event) => setSumFetch(event.target.checked)}>
              {t('chatSummary.fetchLabel')}
            </Checkbox>
            <Button
              type="primary"
              loading={sumLoading}
              icon={<FileText size={14} />}
              onClick={() => void doChatSummary()}
            >
              {t('chatSummary.submit')}
            </Button>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('chatSummary.hint')}
          </Typography.Text>
        </Flex>
        {sumError && <Alert type="error" showIcon message={sumError} style={{ marginTop: 12 }} />}
        {sumData && (
          <Flex vertical gap={10} style={{ marginTop: 12 }}>
            <Flex align="center" wrap gap={8}>
              <ChatAvatar
                chatId={String(sumData.chat_id || '')}
                title={sumData.title}
                type={sumData.type || 'unknown'}
                accountIndex={activeIndex}
                size={36}
              />
              <span className="result-title">{sumData.title || sumData.chat_id || '—'}</span>
              {sumData.chat_id && (
                <Typography.Text type="secondary" className="mono" style={{ fontSize: 12 }}>
                  chat_id {sumData.chat_id}
                </Typography.Text>
              )}
              {sumData.type && <Tag style={{ marginInlineEnd: 0 }}>{chatTypeLabel(sumData.type)}</Tag>}
              {sumData.unread !== undefined && sumData.unread !== null && (
                <Tag>{t('chatSummary.unread', { n: sumData.unread })}</Tag>
              )}
              {sumData.muted && <Tag color="gold">{t('chatSummary.mutedTag')}</Tag>}
              <Tag>{t('chatSummary.count', { n: sumData.count ?? sumData.messages?.length ?? 0 })}</Tag>
              <Tag>{t('chatSummary.total', { n: sumData.total ?? 0 })}</Tag>
              <span className="spacer" />
              {sumData.chat_id && (
                <Button
                  size="small"
                  type="primary"
                  onClick={() =>
                    openChat({
                      chat_id: String(sumData.chat_id),
                      title: sumData.title || String(sumData.chat_id),
                      type: sumData.type || 'unknown',
                      username: sumData.info?.username,
                    })
                  }
                >
                  {t('resolve.openChat')}
                </Button>
              )}
            </Flex>
            {sumData.info && (
              <Collapse
                ghost
                size="small"
                items={[
                  {
                    key: 'info',
                    label: (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {t('chatSummary.infoRaw')}
                      </Typography.Text>
                    ),
                    children: <pre className="code">{JSON.stringify(sumData.info, null, 2)}</pre>,
                  },
                ]}
              />
            )}
            {(sumData.messages || []).length === 0 ? (
              <Empty title={t('chatSummary.emptyTitle')} hint={t('chatSummary.emptyHint')} />
            ) : (
              <Flex vertical gap={8}>
                {(sumData.messages || []).map((msg: Message, index: number) => (
                  <Card key={msg.message_id ?? index} size="small" styles={{ body: { padding: '10px 12px' } }}>
                    <Flex wrap gap={8} align="center">
                      <Typography.Text strong style={{ fontSize: 13 }}>
                        {msg.out ? t('me') : msg.from_name || msg.from_username || msg.from_id || t('unknownSender')}
                      </Typography.Text>
                      {msg.date && (
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {fmtTime(msg.date)}
                        </Typography.Text>
                      )}
                      <Typography.Text type="secondary" className="mono" style={{ fontSize: 12 }}>
                        #{msg.message_id}
                      </Typography.Text>
                      {msg.has_media && <Tag style={{ marginInlineEnd: 0 }}>{t('chatSummary.mediaTag')}</Tag>}
                    </Flex>
                    <div className="result-text" style={{ marginTop: 4 }}>
                      {msg.text || (msg.has_media ? t('mediaMessage') : t('emptyMessage'))}
                    </div>
                  </Card>
                ))}
              </Flex>
            )}
          </Flex>
        )}
      </Card>
    </Flex>
  );

  return (
    <Flex vertical gap={14}>
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'messages', label: t('tabs.messages'), children: messagesTab },
          { key: 'contacts', label: t('tabs.contacts'), children: contactsTab },
          { key: 'resolve', label: t('tabs.resolve'), children: resolveTab },
          { key: 'archive', label: t('tabs.archive'), children: archiveTab },
        ]}
      />
    </Flex>
  );
}
