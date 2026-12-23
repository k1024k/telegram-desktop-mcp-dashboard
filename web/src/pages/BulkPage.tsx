import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Collapse,
  DatePicker,
  Flex,
  Input,
  InputNumber,
  Row,
  Segmented,
  Select,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import type { TableProps } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { ListChecks, MailCheck, RefreshCw, Search, Send, Trash2, Users } from 'lucide-react';
import { control, mcpCall, unwrapMcp } from '../api';
import { useConfirm } from '../components/Confirm';
import { useToast } from '../components/Toast';
import { Empty, Notice, StatCard } from '../components/ui';
import { useApp } from '../state/AppContext';
import type {
  BulkDeleteMessagesResult,
  BulkForwardResult,
  BulkMemberResultItem,
  BulkSummary,
  Chat,
  ChatMember,
  Message,
} from '../types';
import { chatTypeLabel, fmtNum, fmtTime } from '../utils';

type MemberOp = 'remove' | 'add' | 'restrict' | 'approve';
type TargetMode = 'users' | 'filter' | 'inviteLink';
type MsgResult = { kind: 'forward'; data: BulkForwardResult } | { kind: 'delete'; data: BulkDeleteMessagesResult };
type MarkReadItem = { chat?: string; ok?: boolean; result?: Record<string, any>; error?: string };

const MEMBER_OPS: MemberOp[] = ['remove', 'add', 'restrict', 'approve'];
const TARGET_MODES: TargetMode[] = ['users', 'filter', 'inviteLink'];
const MEMBER_FILTERS = ['recent', 'admins', 'banned', 'kicked', 'bots', 'search'];
const RESTRICTIONS = [
  'view_messages',
  'send_stickers',
  'send_gifs',
  'send_games',
  'send_inline',
  'send_polls',
  'send_photos',
  'send_videos',
  'send_video_messages',
  'send_music',
  'send_voice_messages',
  'send_files',
  'send_other',
  'embed_links',
  'change_info',
  'add_participants',
  'pin_messages',
  'create_topics',
  'edit_rank',
  'send_reactions',
  'manage_linked_peers',
];

const SUBMIT_KEYS: Record<MemberOp, string> = {
  remove: 'members.submitRemove',
  add: 'members.submitAdd',
  restrict: 'members.submitRestrict',
  approve: 'members.submitApprove',
};

function parseIds(text: string): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const token of text.split(/[\s,，;]+/)) {
    const clean = token.replace(/^#/, '').trim();
    if (!/^\d+$/.test(clean)) continue;
    const value = Number(clean);
    if (!Number.isSafeInteger(value) || value <= 0 || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

function cleanUsers(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = String(raw).trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

function MemberResultCard({ op, data }: { op: MemberOp; data: BulkSummary }) {
  const { t } = useTranslation(['bulk', 'common']);
  const results = Array.isArray(data.results) ? data.results : [];
  const skippedCount = Array.isArray(data.skipped) ? data.skipped.length : Number(data.skipped ?? 0) || 0;
  const remainingCount = Array.isArray(data.remaining) ? data.remaining.length : Number(data.remaining ?? 0) || 0;
  const dryRun = !!data.dry_run;
  const okCount = Number(data.succeeded ?? 0);
  const failCount = Number(data.failed ?? 0);

  const columns: TableProps<BulkMemberResultItem>['columns'] = [
    {
      title: t('members.colUser'),
      key: 'user',
      width: 260,
      render: (_: unknown, item) => {
        const title = item.name || (item.username ? `@${item.username}` : '') || item.user || '—';
        const sub = [item.username ? `@${item.username}` : '', item.user_id ? `ID ${item.user_id}` : '']
          .filter(Boolean)
          .join(' · ');
        return (
          <div style={{ minWidth: 0 }}>
            <div className="ellipsis" style={{ fontWeight: 500 }}>
              {title}
            </div>
            {sub && (
              <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                {sub}
              </Typography.Text>
            )}
          </div>
        );
      },
    },
    {
      title: t('members.colStatus'),
      dataIndex: 'ok',
      key: 'ok',
      width: 90,
      render: (ok: boolean) => (
        <Tag color={ok ? 'green' : 'red'} style={{ marginInlineEnd: 0 }}>
          {ok ? t('members.ok') : t('members.fail')}
        </Tag>
      ),
    },
    {
      title: t('members.colDetail'),
      key: 'detail',
      render: (_: unknown, item) => {
        const extraKeys = Object.keys(item).filter(
          (key) => !['user', 'user_id', 'name', 'username', 'ok', 'error', 'dry_run'].includes(key),
        );
        const parts = extraKeys.map(
          (key) => `${key}=${typeof item[key] === 'object' ? JSON.stringify(item[key]) : String(item[key])}`,
        );
        if (item.error) {
          return (
            <Typography.Text type="danger" style={{ fontSize: 12, wordBreak: 'break-word' }}>
              {item.error}
            </Typography.Text>
          );
        }
        return (
          <Flex wrap align="center" gap={6}>
            {item.dry_run && (
              <Tag color="gold" style={{ marginInlineEnd: 0 }}>
                {t('members.dryRunTag')}
              </Tag>
            )}
            <span className="mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>
              {parts.length ? parts.join(' · ') : item.dry_run ? '' : '—'}
            </span>
          </Flex>
        );
      },
    },
  ];

  return (
    <Card
      size="small"
      title={
        <span>
          {t('members.resultTitle')}{' '}
          <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
            {t(`members.ops.${op}`)}
          </Typography.Text>
        </span>
      }
    >
      <Flex vertical gap={12}>
        {dryRun && <Notice tone="warn">{t('members.dryRunNotice')}</Notice>}
        {data.paused && (
          <Alert
            type="warning"
            showIcon
            message={
              t('members.paused') +
              (data.flood_wait_seconds ? ` · ${t('members.floodWait', { s: data.flood_wait_seconds })}` : '')
            }
          />
        )}
        <Row gutter={[10, 10]}>
          <Col flex="1 1 130px">
            <StatCard label={t('members.selected')} value={fmtNum(data.selected ?? 0)} />
          </Col>
          <Col flex="1 1 130px">
            <StatCard label={t('members.processed')} value={fmtNum(data.processed ?? 0)} />
          </Col>
          <Col flex="1 1 130px">
            <StatCard label={t('members.succeeded')} value={fmtNum(okCount)} tone={okCount > 0 ? 'ok' : undefined} />
          </Col>
          <Col flex="1 1 130px">
            <StatCard label={t('members.failedCount')} value={fmtNum(failCount)} tone={failCount > 0 ? 'bad' : undefined} />
          </Col>
          {skippedCount > 0 && (
            <Col flex="1 1 130px">
              <StatCard label={t('members.skipped')} value={fmtNum(skippedCount)} tone="warn" />
            </Col>
          )}
          {remainingCount > 0 && (
            <Col flex="1 1 130px">
              <StatCard label={t('members.remaining')} value={fmtNum(remainingCount)} tone="warn" />
            </Col>
          )}
        </Row>
        {results.length > 0 && (
          <div>
            <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12.5, marginBottom: 6 }}>
              {t('members.resultsTitle')}
            </Typography.Text>
            <Table<BulkMemberResultItem>
              size="small"
              pagination={false}
              rowKey={(item, index) => `${item.user || item.user_id || 'row'}-${index}`}
              dataSource={results}
              columns={columns}
              scroll={{ x: 620, y: 320 }}
              rowClassName={(item) => (item.ok ? '' : 'row-fail')}
            />
          </div>
        )}
        <Collapse
          ghost
          size="small"
          items={[
            {
              key: 'raw',
              label: (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('members.rawResult')}
                </Typography.Text>
              ),
              children: <pre className="code">{JSON.stringify(data, null, 2)}</pre>,
            },
          ]}
        />
      </Flex>
    </Card>
  );
}

export function BulkPage() {
  const { t } = useTranslation(['bulk', 'common']);
  const { activeIndex, reloadKey } = useApp();
  const toast = useToast();
  const confirm = useConfirm();

  const [chats, setChats] = useState<Chat[]>([]);
  const [chatsLoading, setChatsLoading] = useState(false);

  // 消息批量操作
  const [msgChat, setMsgChat] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesLoaded, setMessagesLoaded] = useState(false);
  const [checkedIds, setCheckedIds] = useState<number[]>([]);
  const [manualInput, setManualInput] = useState('');
  const [forwardChat, setForwardChat] = useState('');
  const [silent, setSilent] = useState(false);
  const [scheduleAt, setScheduleAt] = useState<Dayjs | null>(null);
  const [revoke, setRevoke] = useState(true);
  const [msgBusy, setMsgBusy] = useState<'forward' | 'delete' | ''>('');
  const [msgResult, setMsgResult] = useState<MsgResult | null>(null);

  // 群成员批量操作
  const [memberChat, setMemberChat] = useState('');
  const [memberOp, setMemberOp] = useState<MemberOp>('remove');
  const [targetMode, setTargetMode] = useState<TargetMode>('users');
  const [users, setUsers] = useState<string[]>([]);
  const [members, setMembers] = useState<ChatMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersLoaded, setMembersLoaded] = useState(false);
  const [filterKind, setFilterKind] = useState('recent');
  const [filterQuery, setFilterQuery] = useState('');
  const [inviteLink, setInviteLink] = useState('');
  const [excludeAdmins, setExcludeAdmins] = useState(true);
  const [excludeUsers, setExcludeUsers] = useState<string[]>([]);
  const [delayMs, setDelayMs] = useState<number>(1000);
  const [limit, setLimit] = useState<number>(100);
  const [dryRun, setDryRun] = useState(false);
  const [revokeHistory, setRevokeHistory] = useState(false);
  const [forwardCount, setForwardCount] = useState<number>(0);
  const [restrictions, setRestrictions] = useState<string[]>([]);
  const [until, setUntil] = useState<Dayjs | null>(null);
  const [approveQuery, setApproveQuery] = useState('');
  const [approveLink, setApproveLink] = useState('');
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberResult, setMemberResult] = useState<{ op: MemberOp; data: BulkSummary } | null>(null);

  // 批量已读（mark_chats_read）
  const [readSelected, setReadSelected] = useState<string[]>([]);
  const [readManual, setReadManual] = useState('');
  const [readBusy, setReadBusy] = useState(false);
  const [readResult, setReadResult] = useState<Record<string, any> | null>(null);

  const loadChats = useCallback(async () => {
    setChatsLoading(true);
    const args: Record<string, any> = { limit: 100, type: 'all' };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<{ chats?: Chat[] }>('list_chats', args, 25);
    setChatsLoading(false);
    if (!res.ok) {
      toast.error(t('chatsFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setChats(res.result?.chats || []);
  }, [activeIndex, t, toast]);

  useEffect(() => {
    void loadChats();
  }, [loadChats, reloadKey]);

  const chatOptions = chats.map((chat) => ({
    value: chat.chat_id,
    label: `${chat.title || chat.chat_id}${chat.username ? ` @${chat.username}` : ''} · ${chatTypeLabel(chat.type)}`,
  }));
  const memberChatOptions = chats
    .filter((chat) => chat.type === 'group' || chat.type === 'channel')
    .map((chat) => ({
      value: chat.chat_id,
      label: `${chat.title || chat.chat_id}${chat.username ? ` @${chat.username}` : ''} · ${chatTypeLabel(chat.type)}`,
    }));
  const memberOptions = members.map((member) => ({
    value: member.user_id,
    label: `${member.name || member.username || member.user_id}${
      member.username ? ` (@${member.username})` : ''
    } · ${member.user_id}`,
  }));

  const chatTitle = (chatId: string) => chats.find((chat) => chat.chat_id === chatId)?.title || chatId;

  const selectedIds = useMemo(() => {
    const set = new Set<number>(parseIds(manualInput));
    checkedIds.forEach((id) => set.add(id));
    return Array.from(set).sort((a, b) => a - b);
  }, [checkedIds, manualInput]);

  const resetMessages = () => {
    setMessages([]);
    setMessagesLoaded(false);
    setCheckedIds([]);
    setManualInput('');
    setMsgResult(null);
  };

  const handleMsgChatChange = (value: string) => {
    setMsgChat(value);
    resetMessages();
  };

  const loadMessages = async () => {
    if (!msgChat) {
      toast.warn(t('chatRequired'));
      return;
    }
    setMessagesLoading(true);
    const args: Record<string, any> = { chat: msgChat, limit: 50, fetch: true };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<{ messages?: Message[] }>('get_messages', args, 30);
    setMessagesLoading(false);
    if (!res.ok) {
      toast.error(t('messages.messagesFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const list = res.result?.messages || [];
    setMessages(list);
    setMessagesLoaded(true);
    setCheckedIds([]);
    if (list.length === 0) toast.info(t('messages.messagesEmpty'));
    else toast.ok(t('messages.messagesLoaded', { n: list.length }));
  };

  const msgColumns: TableProps<Message>['columns'] = [
    {
      title: t('messages.columns.id'),
      dataIndex: 'message_id',
      key: 'message_id',
      width: 90,
      render: (id: number) => <span className="mono">#{id}</span>,
    },
    {
      title: t('messages.columns.time'),
      dataIndex: 'date',
      key: 'date',
      width: 160,
      render: (date: number) => (
        <span className="mono nowrap" style={{ fontSize: 12 }}>
          {fmtTime(date)}
        </span>
      ),
    },
    {
      title: t('messages.columns.sender'),
      key: 'sender',
      width: 150,
      render: (_: unknown, msg) => (
        <span className="ellipsis" style={{ display: 'block', maxWidth: 150 }}>
          {msg.out ? t('messages.me') : msg.from_name || msg.from_username || t('messages.unknownSender')}
        </span>
      ),
    },
    {
      title: t('messages.columns.content'),
      key: 'content',
      render: (_: unknown, msg) => {
        const text = msg.text || (msg.has_media ? t('messages.mediaMessage') : msg.is_service ? '—' : '');
        const clipped = text.length > 140 ? `${text.slice(0, 140)}…` : text;
        return (
          <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{clipped || '—'}</span>
        );
      },
    },
  ];

  const submitForward = async () => {
    if (!msgChat) {
      toast.warn(t('chatRequired'));
      return;
    }
    if (!forwardChat) {
      toast.warn(t('messages.toChatRequired'));
      return;
    }
    if (selectedIds.length === 0) {
      toast.warn(t('messages.selectedEmpty'));
      return;
    }
    if (selectedIds.length > 100) {
      toast.warn(t('messages.selectedTooMany'));
      return;
    }
    if (scheduleAt && scheduleAt.valueOf() <= Date.now()) {
      toast.warn(t('messages.scheduleFuture'));
      return;
    }
    const extra =
      (silent ? t('messages.silentSuffix') : '') +
      (scheduleAt ? t('messages.scheduleSuffix', { time: scheduleAt.format('YYYY-MM-DD HH:mm') }) : '');
    const ok = await confirm({
      title: t('messages.forwardConfirmTitle'),
      message: t('messages.forwardConfirm', {
        n: selectedIds.length,
        from: chatTitle(msgChat),
        to: chatTitle(forwardChat),
        extra,
      }),
      confirmText: t('messages.forwardSubmit'),
    });
    if (!ok) return;
    setMsgBusy('forward');
    try {
      const args: Record<string, any> = {
        from_chat: msgChat,
        to_chat: forwardChat,
        message_ids: selectedIds,
      };
      if (silent) args.silent = true;
      if (scheduleAt) args.schedule_date = Math.floor(scheduleAt.valueOf() / 1000);
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await mcpCall<BulkForwardResult>('forward_messages_bulk', args, 90);
      const out = unwrapMcp(res);
      if (!out.ok || !out.data) {
        toast.error(t('messages.forwardFailed', { error: out.error || t('common:common.unknownError') }));
        return;
      }
      const data = out.data;
      setMsgResult({ kind: 'forward', data });
      if (data.queued) {
        toast.warn(t('messages.forwardQueued'));
      } else {
        const count = data.count ?? data.forwarded_message_ids?.length ?? data.message_ids?.length ?? selectedIds.length;
        toast.ok(t('messages.forwardOk', { n: count }));
      }
    } finally {
      setMsgBusy('');
    }
  };

  const submitDelete = async () => {
    if (!msgChat) {
      toast.warn(t('chatRequired'));
      return;
    }
    if (selectedIds.length === 0) {
      toast.warn(t('messages.selectedEmpty'));
      return;
    }
    if (selectedIds.length > 100) {
      toast.warn(t('messages.selectedTooMany'));
      return;
    }
    const ok = await confirm({
      title: t('messages.deleteConfirmTitle'),
      message: t('messages.deleteConfirm', {
        n: selectedIds.length,
        scope: revoke ? t('messages.revokeAll') : t('messages.revokeLocal'),
      }),
      confirmText: t('messages.deleteSubmit'),
      danger: true,
    });
    if (!ok) return;
    setMsgBusy('delete');
    try {
      const args: Record<string, any> = { chat: msgChat, message_ids: selectedIds, revoke };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await mcpCall<BulkDeleteMessagesResult>('delete_messages_bulk', args, 90);
      const out = unwrapMcp(res);
      if (!out.ok || !out.data) {
        toast.error(t('messages.deleteFailed', { error: out.error || t('common:common.unknownError') }));
        return;
      }
      const data = out.data;
      setMsgResult({ kind: 'delete', data });
      const okCount = data.deleted_count ?? data.deleted?.length ?? 0;
      const failCount = data.failed_count ?? data.failed?.length ?? 0;
      toast.ok(t('messages.deleteOk', { ok: okCount, fail: failCount }));
      const deletedSet = new Set(data.deleted || []);
      setMessages((prev) => prev.filter((msg) => !deletedSet.has(msg.message_id)));
      setCheckedIds([]);
      setManualInput('');
    } finally {
      setMsgBusy('');
    }
  };

  const resetMemberTargets = () => {
    setUsers([]);
    setExcludeUsers([]);
    setInviteLink('');
    setApproveQuery('');
    setApproveLink('');
    setFilterQuery('');
    setRestrictions([]);
    setUntil(null);
    setRevokeHistory(false);
    setForwardCount(0);
  };

  const handleMemberChatChange = (value: string) => {
    setMemberChat(value);
    setMembers([]);
    setMembersLoaded(false);
    setMemberResult(null);
    resetMemberTargets();
  };

  const handleOpChange = (op: MemberOp) => {
    setMemberOp(op);
    setTargetMode('users');
    resetMemberTargets();
  };

  const loadMembers = async () => {
    if (!memberChat) {
      toast.warn(t('chatRequired'));
      return;
    }
    setMembersLoading(true);
    const args: Record<string, any> = { chat: memberChat, limit: 200 };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<{ members?: ChatMember[]; total?: number; has_more?: boolean }>(
      'get_chat_members',
      args,
      25,
    );
    setMembersLoading(false);
    if (!res.ok) {
      toast.error(t('members.membersFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const list = res.result?.members || [];
    setMembers(list);
    setMembersLoaded(true);
    if (list.length === 0) toast.info(t('members.membersEmpty'));
    else toast.ok(t('members.membersLoaded', { n: list.length }));
  };

  const submitMembers = async () => {
    if (!memberChat) {
      toast.warn(t('chatRequired'));
      return;
    }
    let tool = '';
    let args: Record<string, any> = {};
    let summaryText = '';
    if (memberOp === 'remove' || memberOp === 'restrict') {
      if (memberOp === 'restrict' && restrictions.length === 0) {
        toast.warn(t('members.restrictionsRequired'));
        return;
      }
      if (memberOp === 'restrict' && until && until.valueOf() <= Date.now()) {
        toast.warn(t('members.untilFuture'));
        return;
      }
      args = { chat: memberChat, delay_ms: delayMs, limit, dry_run: dryRun };
      if (targetMode === 'users') {
        if (users.length === 0) {
          toast.warn(t('members.usersRequired'));
          return;
        }
        args.users = users;
        summaryText = t('members.confirmSummaryTargets', { n: users.length });
      } else if (targetMode === 'filter') {
        if (filterKind === 'search' && !filterQuery.trim()) {
          toast.warn(t('members.filterQueryRequired'));
          return;
        }
        args.filter = filterKind;
        if (filterKind === 'search') args.query = filterQuery.trim();
        summaryText = `${t('members.filterLabel')}: ${filterKind}${
          filterKind === 'search' ? ` (${filterQuery.trim()})` : ''
        }`;
      } else {
        if (!inviteLink.trim()) {
          toast.warn(t('members.inviteLinkRequired'));
          return;
        }
        args.invite_link = inviteLink.trim();
        summaryText = `${t('members.inviteLinkLabel')}: ${inviteLink.trim()}`;
      }
      if (excludeAdmins) args.exclude_admins = true;
      if (excludeUsers.length > 0) args.exclude_users = excludeUsers;
      if (memberOp === 'remove') {
        tool = 'bulk_remove_members';
        if (revokeHistory) args.revoke_history = true;
      } else {
        tool = 'bulk_restrict_members';
        args.restrictions = restrictions;
        if (until) args.until_date = Math.floor(until.valueOf() / 1000);
      }
    } else if (memberOp === 'add') {
      if (users.length === 0) {
        toast.warn(t('members.usersRequired'));
        return;
      }
      tool = 'bulk_add_members';
      args = { chat: memberChat, members: users, delay_ms: delayMs, limit, dry_run: dryRun };
      if (forwardCount > 0) args.forward_messages = forwardCount;
      summaryText = t('members.confirmSummaryTargets', { n: users.length });
    } else {
      tool = 'bulk_approve_join_requests';
      args = { chat: memberChat, delay_ms: delayMs, limit, dry_run: dryRun };
      if (approveQuery.trim()) args.query = approveQuery.trim();
      if (approveLink.trim()) args.link = approveLink.trim();
      const parts: string[] = [];
      if (approveQuery.trim()) parts.push(`query=${approveQuery.trim()}`);
      if (approveLink.trim()) parts.push(`link=${approveLink.trim()}`);
      if (parts.length === 0) parts.push(`${t('members.limitLabel')}: ${limit}`);
      summaryText = parts.join(' · ');
    }
    if (activeIndex !== null) args.account_index = activeIndex;

    if (!dryRun) {
      const ok = await confirm({
        title: t('members.confirmTitle'),
        message: t('members.confirmMessage', {
          chat: chatTitle(memberChat),
          op: t(`members.ops.${memberOp}`),
          summary: summaryText,
        }),
        confirmText: t(SUBMIT_KEYS[memberOp]),
        danger: true,
      });
      if (!ok) return;
    }

    setMemberBusy(true);
    try {
      const res = await mcpCall<BulkSummary>(tool, args, 180);
      const out = unwrapMcp(res);
      if (!out.ok || !out.data) {
        toast.error(t('members.failed', { error: out.error || t('common:common.unknownError') }));
        return;
      }
      const data = out.data;
      setMemberResult({ op: memberOp, data });
      toast.ok(t('members.done', { ok: data.succeeded ?? 0, fail: data.failed ?? 0 }));
    } finally {
      setMemberBusy(false);
    }
  };

  const submitMarkRead = async () => {
    const targets = cleanUsers([...readSelected, ...readManual.split(/[\s,，;；]+/).map((item) => item.trim())]);
    if (targets.length === 0) {
      toast.warn(t('read.targetsRequired'));
      return;
    }
    if (targets.length > 100) {
      toast.warn(t('read.tooMany'));
      return;
    }
    const ok = await confirm({
      title: t('read.confirmTitle', { n: targets.length }),
      message: t('read.confirmMessage', { list: targets.join(', ') }),
      confirmText: t('read.submit'),
      danger: true,
    });
    if (!ok) return;
    setReadBusy(true);
    setReadResult(null);
    try {
      const args: Record<string, any> = { chats: targets };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = unwrapMcp<Record<string, any>>(await mcpCall('mark_chats_read', args, 60));
      if (!res.ok) {
        toast.error(t('read.failed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      const data = res.data || {};
      setReadResult(data);
      toast.ok(t('read.done', { ok: data.marked_count ?? 0, fail: data.failed_count ?? 0 }));
    } finally {
      setReadBusy(false);
    }
  };

  const readColumns: TableProps<MarkReadItem>['columns'] = [
    {
      title: t('read.colChat'),
      key: 'chat',
      width: 260,
      render: (_: unknown, item) => (
        <div style={{ minWidth: 0 }}>
          <div className="ellipsis" style={{ fontWeight: 500 }}>
            {chatTitle(item.chat || '')}
          </div>
          <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
            {item.chat}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: t('read.colStatus'),
      dataIndex: 'ok',
      key: 'ok',
      width: 90,
      render: (ok: boolean) => (
        <Tag color={ok ? 'green' : 'red'} style={{ marginInlineEnd: 0 }}>
          {ok ? t('read.ok') : t('read.fail')}
        </Tag>
      ),
    },
    {
      title: t('read.colDetail'),
      key: 'detail',
      render: (_: unknown, item) => {
        if (item.error) {
          return (
            <Typography.Text type="danger" style={{ fontSize: 12, wordBreak: 'break-word' }}>
              {item.error}
            </Typography.Text>
          );
        }
        const parts = Object.entries(item.result || {})
          .filter(([key]) => key !== 'chat_id')
          .map(([key, value]) => `${key}=${typeof value === 'object' ? JSON.stringify(value) : String(value)}`);
        return (
          <span className="mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>
            {parts.length ? parts.join(' · ') : '—'}
          </span>
        );
      },
    },
  ];

  const userField = (
    <div>
      <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
        {t('members.usersLabel')}
      </Typography.Text>
      <Select
        mode="tags"
        tokenSeparators={[',', ' ']}
        value={users}
        onChange={(values) => setUsers(cleanUsers(values))}
        options={memberOptions}
        placeholder={t('members.usersPlaceholder')}
        style={{ width: '100%', marginTop: 4 }}
        notFoundContent={null}
      />
    </div>
  );

  const msgResultCard = msgResult ? (
    <Card size="small" title={t('messages.resultTitle')}>
      <Flex vertical gap={10}>
        {msgResult.kind === 'forward' ? (
          <>
            {msgResult.data.queued && <Notice tone="warn">{t('messages.forwardQueued')}</Notice>}
            <Flex wrap gap={8} align="center">
              <Tag color="green" style={{ marginInlineEnd: 0 }}>
                {t('messages.forwardOk', {
                  n:
                    msgResult.data.count ??
                    msgResult.data.forwarded_message_ids?.length ??
                    msgResult.data.message_ids?.length ??
                    0,
                })}
              </Tag>
              {(msgResult.data.forwarded_message_ids || msgResult.data.message_ids || []).length > 0 && (
                <Flex wrap gap={4} align="center">
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t('messages.columns.id')}
                  </Typography.Text>
                  {(msgResult.data.forwarded_message_ids || msgResult.data.message_ids || []).map((id) => (
                    <Tag key={id} className="mono" style={{ marginInlineEnd: 0 }}>
                      #{id}
                    </Tag>
                  ))}
                </Flex>
              )}
            </Flex>
          </>
        ) : (
          <>
            <Flex wrap gap={8} align="center">
              <Tag color="green" style={{ marginInlineEnd: 0 }}>
                {t('messages.deleteOk', {
                  ok: msgResult.data.deleted_count ?? msgResult.data.deleted?.length ?? 0,
                  fail: msgResult.data.failed_count ?? msgResult.data.failed?.length ?? 0,
                })}
              </Tag>
              {msgResult.data.revoked !== undefined && (
                <Tag color={msgResult.data.revoked ? 'blue' : 'default'} style={{ marginInlineEnd: 0 }}>
                  {msgResult.data.revoked ? t('messages.revokeAll') : t('messages.revokeLocal')}
                </Tag>
              )}
            </Flex>
            {(msgResult.data.deleted || []).length > 0 && (
              <div>
                <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
                  {t('messages.deletedIds')}
                </Typography.Text>
                <Flex wrap gap={4}>
                  {(msgResult.data.deleted || []).map((id) => (
                    <Tag key={id} className="mono" style={{ marginInlineEnd: 0 }}>
                      #{id}
                    </Tag>
                  ))}
                </Flex>
              </div>
            )}
            {(msgResult.data.failed || []).length > 0 && (
              <div>
                <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
                  {t('messages.failedItems')}
                </Typography.Text>
                <Flex vertical gap={4}>
                  {(msgResult.data.failed || []).map((item) => (
                    <Flex key={item.message_id} wrap gap={6} align="center">
                      <Tag color="red" className="mono" style={{ marginInlineEnd: 0 }}>
                        #{item.message_id}
                      </Tag>
                      <Typography.Text type="danger" style={{ fontSize: 12 }}>
                        {item.error || t('messages.error')}
                      </Typography.Text>
                    </Flex>
                  ))}
                </Flex>
              </div>
            )}
          </>
        )}
        <Collapse
          ghost
          size="small"
          items={[
            {
              key: 'raw',
              label: (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('messages.rawResult')}
                </Typography.Text>
              ),
              children: <pre className="code">{JSON.stringify(msgResult.data, null, 2)}</pre>,
            },
          ]}
        />
      </Flex>
    </Card>
  ) : null;

  const messagesTab = (
    <Flex vertical gap={14}>
      <Card>
        <Flex wrap gap={10} align="flex-end">
          <div style={{ flex: '1 1 320px', minWidth: 240 }}>
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t('messages.chatLabel')}
            </Typography.Text>
            <Select
              showSearch
              optionFilterProp="label"
              value={msgChat || undefined}
              onChange={handleMsgChatChange}
              options={chatOptions}
              placeholder={t('messages.chatPlaceholder')}
              style={{ width: '100%', marginTop: 4 }}
            />
          </div>
          <Button
            icon={<Search size={14} />}
            loading={messagesLoading}
            disabled={!msgChat}
            onClick={() => void loadMessages()}
          >
            {messagesLoading ? t('messages.loadingMessages') : t('messages.loadMessages')}
          </Button>
        </Flex>

        {messages.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <Table<Message>
              size="small"
              rowKey="message_id"
              dataSource={messages}
              columns={msgColumns}
              pagination={false}
              scroll={{ x: 640, y: 300 }}
              rowSelection={{
                selectedRowKeys: checkedIds,
                onChange: (keys) => setCheckedIds(keys.map((key) => Number(key))),
              }}
            />
          </div>
        )}
        {messagesLoaded && messages.length === 0 && (
          <div style={{ marginTop: 12 }}>
            <Empty title={t('messages.messagesEmpty')} />
          </div>
        )}

        <div style={{ marginTop: 12 }}>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {t('messages.manualIdsLabel')}
          </Typography.Text>
          <Input
            value={manualInput}
            onChange={(event) => setManualInput(event.target.value)}
            placeholder={t('messages.manualIdsPlaceholder')}
            style={{ marginTop: 4 }}
            allowClear
          />
        </div>
        <Typography.Text
          type={selectedIds.length > 100 ? 'danger' : 'secondary'}
          style={{ display: 'block', fontSize: 12.5, marginTop: 8 }}
        >
          {selectedIds.length > 100
            ? t('messages.selectedTooMany')
            : t('messages.selectedCount', { n: selectedIds.length })}
        </Typography.Text>
      </Card>

      <Row gutter={[14, 14]}>
        <Col xs={24} lg={12}>
          <Card size="small" title={t('messages.forwardTitle')} style={{ height: '100%' }}>
            <Flex vertical gap={10}>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('messages.toChatLabel')}
                </Typography.Text>
                <Select
                  showSearch
                  optionFilterProp="label"
                  value={forwardChat || undefined}
                  onChange={setForwardChat}
                  options={chatOptions}
                  placeholder={t('messages.toChatPlaceholder')}
                  style={{ width: '100%', marginTop: 4 }}
                />
              </div>
              <Checkbox checked={silent} onChange={(event) => setSilent(event.target.checked)}>
                {t('messages.silent')}
              </Checkbox>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('messages.scheduleLabel')}
                </Typography.Text>
                <DatePicker
                  showTime={{ format: 'HH:mm' }}
                  format="YYYY-MM-DD HH:mm"
                  value={scheduleAt}
                  onChange={(value) => setScheduleAt(value)}
                  disabledDate={(current) => !!current && current < dayjs().startOf('day')}
                  style={{ width: '100%', marginTop: 4 }}
                />
              </div>
              <Flex justify="flex-end">
                <Button
                  type="primary"
                  icon={<Send size={14} />}
                  loading={msgBusy === 'forward'}
                  disabled={msgBusy !== ''}
                  onClick={() => void submitForward()}
                >
                  {t('messages.forwardSubmit')}
                </Button>
              </Flex>
            </Flex>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card size="small" title={t('messages.deleteTitle')} style={{ height: '100%' }}>
            <Flex vertical gap={10}>
              <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: 0 }}>
                {t('messages.deleteConfirm', {
                  n: selectedIds.length,
                  scope: revoke ? t('messages.revokeAll') : t('messages.revokeLocal'),
                })}
              </Typography.Paragraph>
              <Checkbox checked={revoke} onChange={(event) => setRevoke(event.target.checked)}>
                {t('messages.revoke')}
              </Checkbox>
              <Flex justify="flex-end">
                <Button
                  danger
                  icon={<Trash2 size={14} />}
                  loading={msgBusy === 'delete'}
                  disabled={msgBusy !== ''}
                  onClick={() => void submitDelete()}
                >
                  {t('messages.deleteSubmit')}
                </Button>
              </Flex>
            </Flex>
          </Card>
        </Col>
      </Row>

      {msgResultCard}
    </Flex>
  );

  const membersTab = (
    <Flex vertical gap={14}>
      <Card>
        <Flex vertical gap={12}>
          <Flex wrap gap={10} align="flex-end">
            <div style={{ flex: '1 1 320px', minWidth: 240 }}>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {t('members.chatLabel')}
              </Typography.Text>
              <Select
                showSearch
                optionFilterProp="label"
                value={memberChat || undefined}
                onChange={handleMemberChatChange}
                options={memberChatOptions}
                placeholder={t('members.chatPlaceholder')}
                style={{ width: '100%', marginTop: 4 }}
              />
            </div>
            <Button
              icon={<Users size={14} />}
              loading={membersLoading}
              disabled={!memberChat}
              onClick={() => void loadMembers()}
            >
              {membersLoading ? t('members.loadingMembers') : t('members.loadMembers')}
            </Button>
          </Flex>
          {membersLoaded && members.length === 0 && <Empty title={t('members.membersEmpty')} />}
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t('members.opLabel')}
            </Typography.Text>
            <div style={{ marginTop: 6, overflowX: 'auto' }}>
              <Segmented
                value={memberOp}
                onChange={(value) => handleOpChange(value as MemberOp)}
                options={MEMBER_OPS.map((op) => ({ value: op, label: t(`members.ops.${op}`) }))}
              />
            </div>
            <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 6 }}>
              {t(`members.opHints.${memberOp}`)}
            </Typography.Text>
          </div>
        </Flex>
      </Card>

      <Card size="small">
        <Flex vertical gap={12}>
          {(memberOp === 'remove' || memberOp === 'restrict') && (
            <>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('members.targetMode')}
                </Typography.Text>
                <div style={{ marginTop: 4, overflowX: 'auto' }}>
                  <Segmented
                    value={targetMode}
                    onChange={(value) => setTargetMode(value as TargetMode)}
                    options={TARGET_MODES.map((mode) => ({ value: mode, label: t(`members.modes.${mode}`) }))}
                  />
                </div>
              </div>
              {targetMode === 'users' && userField}
              {targetMode === 'filter' && (
                <Row gutter={[12, 12]}>
                  <Col xs={24} md={filterKind === 'search' ? 12 : 24}>
                    <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                      {t('members.filterLabel')}
                    </Typography.Text>
                    <Select
                      value={filterKind}
                      onChange={setFilterKind}
                      options={MEMBER_FILTERS.map((item) => ({
                        value: item,
                        label: t(`members.filterOptions.${item}`),
                      }))}
                      style={{ width: '100%', marginTop: 4 }}
                    />
                  </Col>
                  {filterKind === 'search' && (
                    <Col xs={24} md={12}>
                      <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                        {t('members.filterQueryLabel')}
                      </Typography.Text>
                      <Input
                        value={filterQuery}
                        onChange={(event) => setFilterQuery(event.target.value)}
                        placeholder={t('members.filterQueryPlaceholder')}
                        style={{ marginTop: 4 }}
                      />
                    </Col>
                  )}
                </Row>
              )}
              {targetMode === 'inviteLink' && (
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                    {t('members.inviteLinkLabel')}
                  </Typography.Text>
                  <Input
                    value={inviteLink}
                    onChange={(event) => setInviteLink(event.target.value)}
                    placeholder={t('members.inviteLinkPlaceholder')}
                    style={{ marginTop: 4 }}
                  />
                </div>
              )}
              <Checkbox checked={excludeAdmins} onChange={(event) => setExcludeAdmins(event.target.checked)}>
                {t('members.excludeAdmins')}
              </Checkbox>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('members.excludeUsersLabel')}
                </Typography.Text>
                <Select
                  mode="tags"
                  tokenSeparators={[',', ' ']}
                  value={excludeUsers}
                  onChange={(values) => setExcludeUsers(cleanUsers(values))}
                  options={memberOptions}
                  placeholder={t('members.excludeUsersPlaceholder')}
                  style={{ width: '100%', marginTop: 4 }}
                  notFoundContent={null}
                />
              </div>
            </>
          )}

          {memberOp === 'add' && (
            <>
              {userField}
              <div style={{ maxWidth: 260 }}>
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('members.forwardMessagesLabel')}
                </Typography.Text>
                <InputNumber
                  min={0}
                  max={100}
                  value={forwardCount}
                  onChange={(value) => setForwardCount(Number(value ?? 0))}
                  style={{ width: '100%', marginTop: 4 }}
                />
              </div>
            </>
          )}

          {memberOp === 'restrict' && (
            <Row gutter={[12, 12]}>
              <Col xs={24} md={14}>
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('members.restrictionsLabel')}
                </Typography.Text>
                <Select
                  mode="multiple"
                  value={restrictions}
                  onChange={setRestrictions}
                  options={RESTRICTIONS.map((item) => ({ value: item, label: item }))}
                  placeholder={t('members.restrictionsPlaceholder')}
                  style={{ width: '100%', marginTop: 4 }}
                  maxTagCount="responsive"
                />
              </Col>
              <Col xs={24} md={10}>
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('members.untilLabel')}
                </Typography.Text>
                <DatePicker
                  showTime={{ format: 'HH:mm' }}
                  format="YYYY-MM-DD HH:mm"
                  value={until}
                  onChange={(value) => setUntil(value)}
                  disabledDate={(current) => !!current && current < dayjs().startOf('day')}
                  style={{ width: '100%', marginTop: 4 }}
                />
              </Col>
            </Row>
          )}

          {memberOp === 'remove' && (
            <Checkbox checked={revokeHistory} onChange={(event) => setRevokeHistory(event.target.checked)}>
              {t('members.revokeHistory')}
            </Checkbox>
          )}

          {memberOp === 'approve' && (
            <>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('members.approveFilterLabel')}
                </Typography.Text>
                <Input
                  value={approveQuery}
                  onChange={(event) => setApproveQuery(event.target.value)}
                  placeholder={t('members.approveQueryPlaceholder')}
                  style={{ marginTop: 4 }}
                />
              </div>
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('members.inviteLinkLabel')}
                </Typography.Text>
                <Input
                  value={approveLink}
                  onChange={(event) => setApproveLink(event.target.value)}
                  placeholder={t('members.approveLinkPlaceholder')}
                  style={{ marginTop: 4 }}
                />
              </div>
            </>
          )}

          <Row gutter={[12, 12]}>
            <Col xs={12} sm={8} md={6}>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {t('members.delayLabel')}
              </Typography.Text>
              <InputNumber
                min={0}
                max={60000}
                step={100}
                value={delayMs}
                onChange={(value) => setDelayMs(Number(value ?? 0))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </Col>
            <Col xs={12} sm={8} md={6}>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {t('members.limitLabel')}
              </Typography.Text>
              <InputNumber
                min={1}
                max={1000}
                value={limit}
                onChange={(value) => setLimit(Number(value ?? 1))}
                style={{ width: '100%', marginTop: 4 }}
              />
            </Col>
            <Col xs={24} sm={8} md={12}>
              <Flex align="center" wrap gap={8} style={{ marginTop: 24 }}>
                <Checkbox checked={dryRun} onChange={(event) => setDryRun(event.target.checked)}>
                  {t('members.dryRun')}
                </Checkbox>
                {dryRun && (
                  <Tag color="gold" style={{ marginInlineEnd: 0 }}>
                    {t('members.dryRunTag')}
                  </Tag>
                )}
              </Flex>
            </Col>
          </Row>

          <Flex justify="flex-end">
            <Button
              type={dryRun ? 'default' : 'primary'}
              danger={!dryRun}
              icon={<Send size={14} />}
              loading={memberBusy}
              onClick={() => void submitMembers()}
            >
              {t(SUBMIT_KEYS[memberOp])}
            </Button>
          </Flex>
        </Flex>
      </Card>

      {memberResult && <MemberResultCard op={memberResult.op} data={memberResult.data} />}
    </Flex>
  );

  const readTab = (
    <Flex vertical gap={14}>
      <Card>
        <Flex vertical gap={12}>
          <Flex wrap gap={10} align="flex-end">
            <div style={{ flex: '1 1 360px', minWidth: 260 }}>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {t('read.selectLabel')}
              </Typography.Text>
              <Select
                mode="multiple"
                showSearch
                optionFilterProp="label"
                allowClear
                maxTagCount="responsive"
                value={readSelected}
                onChange={(values) => setReadSelected(values)}
                options={chatOptions}
                placeholder={t('read.selectPlaceholder')}
                style={{ width: '100%', marginTop: 4 }}
              />
            </div>
            <div style={{ flex: '1 1 280px', minWidth: 220 }}>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {t('read.manualLabel')}
              </Typography.Text>
              <Input
                value={readManual}
                onChange={(event) => setReadManual(event.target.value)}
                placeholder={t('read.manualPlaceholder')}
                style={{ marginTop: 4 }}
                allowClear
              />
            </div>
            <Button
              type="primary"
              danger
              icon={<MailCheck size={14} />}
              loading={readBusy}
              onClick={() => void submitMarkRead()}
            >
              {t('read.submit')}
            </Button>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {t('read.hint')}
          </Typography.Text>
        </Flex>
      </Card>

      {readResult && (
        <Card size="small" title={t('read.resultTitle')}>
          <Flex vertical gap={12}>
            <Row gutter={[10, 10]}>
              <Col flex="1 1 130px">
                <StatCard label={t('read.total')} value={fmtNum(readResult.count ?? readResult.results?.length ?? 0)} />
              </Col>
              <Col flex="1 1 130px">
                <StatCard
                  label={t('read.marked')}
                  value={fmtNum(readResult.marked_count ?? 0)}
                  tone={(readResult.marked_count ?? 0) > 0 ? 'ok' : undefined}
                />
              </Col>
              <Col flex="1 1 130px">
                <StatCard
                  label={t('read.failedCount')}
                  value={fmtNum(readResult.failed_count ?? 0)}
                  tone={(readResult.failed_count ?? 0) > 0 ? 'bad' : undefined}
                />
              </Col>
            </Row>
            {(readResult.results || []).length > 0 && (
              <Table<MarkReadItem>
                size="small"
                pagination={false}
                rowKey={(item, index) => `${item.chat || 'row'}-${index}`}
                dataSource={readResult.results || []}
                columns={readColumns}
                scroll={{ x: 560 }}
                rowClassName={(item) => (item.ok ? '' : 'row-fail')}
              />
            )}
            <Collapse
              ghost
              size="small"
              items={[
                {
                  key: 'raw',
                  label: (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t('read.rawResult')}
                    </Typography.Text>
                  ),
                  children: <pre className="code">{JSON.stringify(readResult, null, 2)}</pre>,
                },
              ]}
            />
          </Flex>
        </Card>
      )}
    </Flex>
  );

  return (
    <Flex vertical gap={14}>
      <Card>
        <Flex justify="space-between" align="flex-start" wrap gap={12}>
          <Flex align="center" gap={12}>
            <span className="palette-item-icon" style={{ width: 40, height: 40 }}>
              <ListChecks size={20} />
            </span>
            <div>
              <Typography.Text strong style={{ fontSize: 16 }}>
                {t('title')}
              </Typography.Text>
              <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block', marginTop: 3, maxWidth: 820 }}>
                {t('subtitle')}
              </Typography.Text>
            </div>
          </Flex>
          <Button
            size="small"
            icon={<RefreshCw size={14} />}
            loading={chatsLoading}
            onClick={() => void loadChats()}
          >
            {t('refreshChats')}
          </Button>
        </Flex>
      </Card>

      <Tabs
        className="bulk-tabs"
        items={[
          { key: 'messages', label: t('tabs.messages'), children: messagesTab },
          { key: 'members', label: t('tabs.members'), children: membersTab },
          { key: 'read', label: t('tabs.read'), children: readTab },
        ]}
      />
    </Flex>
  );
}
