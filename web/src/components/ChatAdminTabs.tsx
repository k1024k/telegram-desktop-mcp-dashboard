import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  App as AntdApp,
  Button,
  Checkbox,
  DatePicker,
  Flex,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { TableProps } from 'antd';
import type { Dayjs } from 'dayjs';
import { Copy, RefreshCw, UserPlus } from 'lucide-react';
import { control } from '../api';
import { ChatAvatar } from './ChatAvatar';
import { useConfirm } from './Confirm';
import { useToast } from './Toast';
import { Empty, Notice } from './ui';
import type { AdminLogEvent, Chat, ChatMember, InviteLink, JoinRequest } from '../types';
import { fmtTime } from '../utils';

export interface AdminTabProps {
  chat: Chat;
  accountIndex: number | null;
  isSuper: boolean;
  active: boolean;
  onChanged?: () => void;
}

const ADMIN_RIGHTS = [
  'change_info',
  'post_messages',
  'edit_messages',
  'delete_messages',
  'ban_users',
  'invite_by_link_or_add',
  'invite_users',
  'pin_messages',
  'add_admins',
  'anonymous',
  'manage_call',
  'other',
  'manage_topics',
  'post_stories',
  'edit_stories',
  'delete_stories',
  'manage_direct',
  'manage_ranks',
  'process_join_requests',
  'manage_linked_peers',
  'manage_welcome_messages',
];

const RESTRICTION_NAMES = [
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

const MEMBER_FILTERS = ['recent', 'admins', 'search', 'banned', 'kicked', 'bots'];

const LOG_FILTERS = [
  'join',
  'leave',
  'invite',
  'ban',
  'unban',
  'kick',
  'unkick',
  'promote',
  'demote',
  'info',
  'settings',
  'pinned',
  'edit',
  'delete',
  'group_call',
  'invites',
  'send',
  'forums',
  'sub_extend',
  'edit_rank',
];

const MEMBER_PAGE = 50;

function withAccount(args: Record<string, any>, accountIndex: number | null): Record<string, any> {
  if (accountIndex !== null) args.account_index = accountIndex;
  return args;
}

function memberLabel(member: { name?: string; username?: string; user_id?: string }): string {
  if (member.name) return member.name;
  if (member.username) return `@${member.username}`;
  return member.user_id || '—';
}

function toUnix(date: Dayjs | null): number {
  if (!date) return 0;
  const t = date.valueOf();
  return Number.isNaN(t) ? 0 : Math.floor(t / 1000);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/* ------------------------------------------------------------------ */
/* 成员                                                                */
/* ------------------------------------------------------------------ */

export function ChatMembersTab({ chat, accountIndex, isSuper, active, onChanged }: AdminTabProps) {
  const { t } = useTranslation(['chats', 'common']);
  const { message: antdMessage } = AntdApp.useApp();
  const toast = useToast();
  const confirm = useConfirm();

  const [filter, setFilter] = useState('recent');
  const [queryInput, setQueryInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [members, setMembers] = useState<ChatMember[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const reqRef = useRef(0);

  const [addOpen, setAddOpen] = useState(false);
  const [addMembers, setAddMembers] = useState<string[]>([]);
  const [addForward, setAddForward] = useState<number>(0);
  const [addBusy, setAddBusy] = useState(false);

  const [promoteTarget, setPromoteTarget] = useState<ChatMember | null>(null);
  const [promoteRights, setPromoteRights] = useState<string[]>([]);
  const [promoteRank, setPromoteRank] = useState('');
  const [promoteBusy, setPromoteBusy] = useState(false);

  const [restrictTarget, setRestrictTarget] = useState<ChatMember | null>(null);
  const [restrictList, setRestrictList] = useState<string[]>([]);
  const [restrictUntil, setRestrictUntil] = useState<Dayjs | null>(null);
  const [restrictBusy, setRestrictBusy] = useState(false);

  const [removeTarget, setRemoveTarget] = useState<ChatMember | null>(null);
  const [removeRevoke, setRemoveRevoke] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState('');

  const load = useCallback(
    async (offset: number, append: boolean) => {
      if (filter === 'search' && !appliedQuery) return;
      const reqId = ++reqRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError('');
      const args: Record<string, any> = { chat: chat.chat_id, filter, limit: MEMBER_PAGE, offset };
      if (filter === 'search') args.query = appliedQuery;
      withAccount(args, accountIndex);
      const res = await control<{ members?: ChatMember[]; total?: number; has_more?: boolean }>('get_chat_members', args, 25);
      if (reqId !== reqRef.current) return;
      setLoading(false);
      setLoadingMore(false);
      if (!res.ok) {
        setError(t('admin.loadFailed', { error: res.error || 'unknown' }));
        if (!append) {
          setMembers([]);
          setTotal(0);
          setHasMore(false);
        }
        return;
      }
      const items = res.result?.members || [];
      setMembers((prev) => (append ? [...prev, ...items] : items));
      setTotal(res.result?.total ?? items.length);
      setHasMore(Boolean(res.result?.has_more));
    },
    [accountIndex, appliedQuery, chat.chat_id, filter, t],
  );

  useEffect(() => {
    if (!active) return;
    void load(0, false);
  }, [active, load]);

  // 切换会话或筛选条件时重置搜索框
  useEffect(() => {
    setFilter('recent');
    setQueryInput('');
    setAppliedQuery('');
    setMembers([]);
    setTotal(0);
    setHasMore(false);
    setError('');
  }, [chat.chat_id, accountIndex]);

  const submitSearch = () => {
    if (filter !== 'search') {
      void load(0, false);
      return;
    }
    const q = queryInput.trim();
    if (!q) {
      antdMessage.warning(t('admin.members.queryRequired'));
      return;
    }
    if (appliedQuery === q) void load(0, false);
    else setAppliedQuery(q);
  };

  const refresh = () => void load(0, false);

  const openAdd = () => {
    setAddMembers([]);
    setAddForward(0);
    setAddOpen(true);
  };

  const submitAdd = async () => {
    const list = addMembers.map((item) => item.trim()).filter(Boolean);
    if (!list.length) {
      antdMessage.warning(t('admin.members.addMembersRequired'));
      return;
    }
    setAddBusy(true);
    const args: Record<string, any> = { chat: chat.chat_id, members: list };
    if (addForward > 0) args.forward_messages = addForward;
    withAccount(args, accountIndex);
    const res = await control<{ count?: number; missing_invitees?: any[] }>('add_chat_members', args, 40);
    setAddBusy(false);
    if (!res.ok) {
      antdMessage.error(t('admin.members.addFailed', { error: res.error || 'unknown' }));
      return;
    }
    const count = res.result?.count ?? list.length;
    toast.ok(t('admin.members.addOk', { n: count }));
    const missing = res.result?.missing_invitees || [];
    if (missing.length) toast.warn(t('admin.members.missingInvitees', { n: missing.length }));
    setAddOpen(false);
    void load(0, false);
    onChanged?.();
  };

  const submitPromote = async () => {
    if (!promoteTarget) return;
    setPromoteBusy(true);
    const args: Record<string, any> = { chat: chat.chat_id, user: promoteTarget.user_id };
    if (isSuper && promoteRights.length) args.rights = promoteRights;
    if (isSuper && promoteRank.trim()) args.rank = promoteRank.trim();
    withAccount(args, accountIndex);
    const res = await control('promote_chat_member', args, 30);
    setPromoteBusy(false);
    if (!res.ok) {
      antdMessage.error(t('admin.members.promoteFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(t('admin.members.promoteOk'));
    setPromoteTarget(null);
    void load(0, false);
    onChanged?.();
  };

  const demoteMember = async (member: ChatMember) => {
    const ok = await confirm({
      title: t('admin.members.demoteTitle'),
      message: t('admin.members.demoteMessage', { name: memberLabel(member) }),
      danger: true,
    });
    if (!ok) return;
    setRowBusy(member.user_id);
    const res = await control('demote_chat_member', withAccount({ chat: chat.chat_id, user: member.user_id }, accountIndex), 30);
    setRowBusy('');
    if (!res.ok) {
      antdMessage.error(t('admin.members.demoteFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(t('admin.members.demoteOk'));
    void load(0, false);
    onChanged?.();
  };

  const openRestrict = (member: ChatMember) => {
    setRestrictTarget(member);
    setRestrictList([]);
    setRestrictUntil(null);
  };

  const submitRestrict = async () => {
    if (!restrictTarget) return;
    if (!restrictList.length) {
      antdMessage.warning(t('admin.members.restrictListRequired'));
      return;
    }
    setRestrictBusy(true);
    const args: Record<string, any> = {
      chat: chat.chat_id,
      user: restrictTarget.user_id,
      restrictions: restrictList,
    };
    const until = toUnix(restrictUntil);
    if (until) args.until_date = until;
    withAccount(args, accountIndex);
    const res = await control('restrict_chat_member', args, 30);
    setRestrictBusy(false);
    if (!res.ok) {
      antdMessage.error(t('admin.members.restrictFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(t('admin.members.restrictOk'));
    setRestrictTarget(null);
    void load(0, false);
    onChanged?.();
  };

  const unrestrictMember = async (member: ChatMember) => {
    const ok = await confirm({
      title: t('admin.members.unrestrictTitle'),
      message: t('admin.members.unrestrictMessage', { name: memberLabel(member) }),
    });
    if (!ok) return;
    setRowBusy(member.user_id);
    const res = await control('unban_chat_member', withAccount({ chat: chat.chat_id, user: member.user_id }, accountIndex), 30);
    setRowBusy('');
    if (!res.ok) {
      antdMessage.error(t('admin.members.unrestrictFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(t('admin.members.unrestrictOk'));
    void load(0, false);
    onChanged?.();
  };

  const openRemove = (member: ChatMember) => {
    setRemoveTarget(member);
    setRemoveRevoke(false);
  };

  const submitRemove = async () => {
    if (!removeTarget) return;
    setRemoveBusy(true);
    const args: Record<string, any> = { chat: chat.chat_id, user: removeTarget.user_id };
    if (removeRevoke) args.revoke_history = true;
    withAccount(args, accountIndex);
    const res = await control('remove_chat_member', args, 30);
    setRemoveBusy(false);
    if (!res.ok) {
      antdMessage.error(t('admin.members.removeFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(t('admin.members.removeOk'));
    setRemoveTarget(null);
    void load(0, false);
    onChanged?.();
  };

  const columns: TableProps<ChatMember>['columns'] = [
    {
      title: t('admin.members.columns.member'),
      key: 'member',
      render: (_: unknown, member) => (
        <Flex align="center" gap={8} style={{ minWidth: 0 }}>
          <ChatAvatar chatId={member.user_id} title={member.name || member.username} type="user" accountIndex={accountIndex} size={28} />
          <div style={{ minWidth: 0 }}>
            <div className="ellipsis" style={{ fontWeight: 500 }}>
              {memberLabel(member)}
            </div>
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
              {member.username ? `@${member.username} · ` : ''}
              <span className="mono">{member.user_id}</span>
            </Typography.Text>
          </div>
        </Flex>
      ),
    },
    {
      title: t('admin.members.columns.role'),
      key: 'role',
      width: 150,
      render: (_: unknown, member) => (
        <Flex vertical gap={4} align="flex-start">
          <Tag
            color={member.type === 'creator' ? 'gold' : member.type === 'admin' ? 'blue' : member.type === 'banned' ? 'red' : undefined}
            style={{ marginInlineEnd: 0 }}
          >
            {t(`admin.members.types.${member.type}`, { defaultValue: member.type })}
          </Tag>
          {member.rank && (
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
              {t('admin.members.rank', { rank: member.rank })}
            </Typography.Text>
          )}
          {member.since ? (
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
              {t('admin.members.since', { time: fmtTime(member.since) })}
            </Typography.Text>
          ) : null}
          {member.admin_rights && member.admin_rights.length > 0 && (
            <Tooltip title={member.admin_rights.join(', ')}>
              <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                {member.admin_rights.slice(0, 3).join(', ')}
                {member.admin_rights.length > 3 ? ` +${member.admin_rights.length - 3}` : ''}
              </Typography.Text>
            </Tooltip>
          )}
          {member.restrictions && member.restrictions.length > 0 && (
            <Tooltip title={member.restrictions.join(', ')}>
              <Typography.Text type="warning" style={{ fontSize: 11.5 }}>
                {member.restrictions.slice(0, 3).join(', ')}
                {member.restrictions.length > 3 ? ` +${member.restrictions.length - 3}` : ''}
              </Typography.Text>
            </Tooltip>
          )}
        </Flex>
      ),
    },
    {
      title: t('admin.members.columns.actions'),
      key: 'actions',
      width: 190,
      render: (_: unknown, member) => {
        if (member.type === 'creator') return <Typography.Text type="secondary">—</Typography.Text>;
        const busy = rowBusy === member.user_id;
        const canPromote = member.type !== 'admin' && member.type !== 'kicked' && member.type !== 'left';
        const canDemote = member.type === 'admin';
        const canRestrict = isSuper && member.type === 'member';
        const canUnrestrict = member.type === 'restricted' || member.type === 'banned';
        const canRemove = member.type === 'member' || member.type === 'admin' || member.type === 'restricted';
        return (
          <Flex wrap gap={2}>
            {canPromote && (
              <Button
                size="small"
                type="link"
                style={{ padding: '0 4px' }}
                disabled={busy}
                onClick={() => {
                  setPromoteTarget(member);
                  setPromoteRights([]);
                  setPromoteRank('');
                }}
              >
                {t('admin.members.promote')}
              </Button>
            )}
            {canDemote && (
              <Button size="small" type="link" style={{ padding: '0 4px' }} loading={busy} onClick={() => void demoteMember(member)}>
                {t('admin.members.demote')}
              </Button>
            )}
            {canRestrict && (
              <Button size="small" type="link" style={{ padding: '0 4px' }} disabled={busy} onClick={() => openRestrict(member)}>
                {t('admin.members.restrict')}
              </Button>
            )}
            {canUnrestrict && (
              <Button
                size="small"
                type="link"
                style={{ padding: '0 4px' }}
                loading={busy}
                onClick={() => void unrestrictMember(member)}
              >
                {t('admin.members.unrestrict')}
              </Button>
            )}
            {canRemove && (
              <Button size="small" type="link" danger style={{ padding: '0 4px' }} disabled={busy} onClick={() => openRemove(member)}>
                {t('admin.members.remove')}
              </Button>
            )}
          </Flex>
        );
      },
    },
  ];

  return (
    <Flex vertical gap={12}>
      <Flex wrap gap={8} align="center">
        <Select
          value={filter}
          onChange={(value) => {
            setFilter(value);
            setQueryInput('');
            setAppliedQuery('');
          }}
          style={{ width: 150 }}
          options={MEMBER_FILTERS.map((value) => ({ value, label: t(`admin.members.filterLabels.${value}`) }))}
        />
        <Input
          value={queryInput}
          onChange={(event) => setQueryInput(event.target.value)}
          onPressEnter={submitSearch}
          placeholder={t('admin.members.queryPlaceholder')}
          style={{ width: 200 }}
          allowClear
        />
        <Button type="primary" size="small" onClick={submitSearch}>
          {t('common:common.search')}
        </Button>
        <Button size="small" icon={<RefreshCw size={13} />} loading={loading} onClick={refresh}>
          {t('admin.refresh')}
        </Button>
        <span style={{ flex: 1 }} />
        <Button size="small" icon={<UserPlus size={13} />} onClick={openAdd}>
          {t('admin.members.add')}
        </Button>
      </Flex>

      {error && <Notice tone="bad">{error}</Notice>}

      {loading && members.length === 0 ? (
        <div className="loading-box">
          <Spin size="small" />
          {t('common:common.loading')}
        </div>
      ) : members.length === 0 && !error ? (
        <Empty title={t('admin.members.filterLabels.' + filter)} />
      ) : (
        <Table<ChatMember>
          size="small"
          rowKey={(member) => member.user_id}
          loading={loading}
          columns={columns}
          dataSource={members}
          pagination={false}
          scroll={{ x: 520 }}
        />
      )}

      {hasMore && (
        <Button size="small" block loading={loadingMore} onClick={() => void load(members.length, true)}>
          {t('admin.members.loadMore', { shown: members.length, total })}
        </Button>
      )}

      <Modal
        open={addOpen}
        title={t('admin.members.addTitle')}
        onCancel={() => setAddOpen(false)}
        onOk={() => void submitAdd()}
        confirmLoading={addBusy}
        okText={t('common:common.confirm')}
        cancelText={t('common:common.cancel')}
        destroyOnHidden
      >
        <Flex vertical gap={12}>
          <div>
            <Typography.Text>{t('admin.members.addMembers')}</Typography.Text>
            <Select
              mode="tags"
              style={{ width: '100%', marginTop: 6 }}
              value={addMembers}
              onChange={(values) => setAddMembers(values)}
              placeholder={t('admin.members.addMembersPlaceholder')}
              tokenSeparators={[',', ' ', '\n']}
              open={false}
            />
          </div>
          <div>
            <Typography.Text>{t('admin.members.forwardMessages')}</Typography.Text>
            <InputNumber
              min={0}
              max={100}
              value={addForward}
              onChange={(value) => setAddForward(Number(value) || 0)}
              style={{ width: '100%', marginTop: 6 }}
            />
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('admin.members.addHint')}
          </Typography.Text>
        </Flex>
      </Modal>

      <Modal
        open={!!promoteTarget}
        title={promoteTarget ? t('admin.members.promoteTitle', { name: memberLabel(promoteTarget) }) : ''}
        onCancel={() => setPromoteTarget(null)}
        onOk={() => void submitPromote()}
        confirmLoading={promoteBusy}
        okText={t('common:common.confirm')}
        cancelText={t('common:common.cancel')}
        destroyOnHidden
      >
        <Flex vertical gap={12}>
          {isSuper && (
            <>
              <div>
                <Typography.Text>{t('admin.members.promoteRights')}</Typography.Text>
                <Select
                  mode="multiple"
                  allowClear
                  style={{ width: '100%', marginTop: 6 }}
                  value={promoteRights}
                  onChange={setPromoteRights}
                  options={ADMIN_RIGHTS.map((name) => ({ value: name, label: t(`admin.rights.${name}`) }))}
                />
                <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                  {t('admin.members.promoteRightsHint')}
                </Typography.Text>
              </div>
              <div>
                <Typography.Text>{t('admin.members.promoteRank')}</Typography.Text>
                <Input
                  value={promoteRank}
                  onChange={(event) => setPromoteRank(event.target.value)}
                  maxLength={16}
                  placeholder={t('admin.members.promoteRankPlaceholder')}
                  style={{ marginTop: 6 }}
                />
              </div>
            </>
          )}
        </Flex>
      </Modal>

      <Modal
        open={!!restrictTarget}
        title={restrictTarget ? t('admin.members.restrictTitle', { name: memberLabel(restrictTarget) }) : ''}
        onCancel={() => setRestrictTarget(null)}
        onOk={() => void submitRestrict()}
        confirmLoading={restrictBusy}
        okText={t('common:common.confirm')}
        cancelText={t('common:common.cancel')}
        destroyOnHidden
      >
        <Flex vertical gap={12}>
          <div>
            <Typography.Text>{t('admin.members.restrictList')}</Typography.Text>
            <Select
              mode="multiple"
              allowClear
              style={{ width: '100%', marginTop: 6 }}
              value={restrictList}
              onChange={setRestrictList}
              options={RESTRICTION_NAMES.map((name) => ({ value: name, label: t(`chatSettings.restriction.${name}`) }))}
            />
          </div>
          <div>
            <Typography.Text>{t('chatSettings.ttl')}</Typography.Text>
            <DatePicker
              showTime
              style={{ width: '100%', marginTop: 6 }}
              value={restrictUntil}
              onChange={(value) => setRestrictUntil(value)}
            />
          </div>
        </Flex>
      </Modal>

      <Modal
        open={!!removeTarget}
        title={t('admin.members.removeTitle')}
        onCancel={() => setRemoveTarget(null)}
        onOk={() => void submitRemove()}
        confirmLoading={removeBusy}
        okText={t('common:common.confirm')}
        cancelText={t('common:common.cancel')}
        okButtonProps={{ danger: true }}
      >
        {removeTarget && (
          <Typography.Paragraph style={{ marginBottom: 12 }}>
            {t('admin.members.removeMessage', { name: memberLabel(removeTarget), title: chat.title || chat.chat_id })}
          </Typography.Paragraph>
        )}
        <Checkbox checked={removeRevoke} onChange={(event) => setRemoveRevoke(event.target.checked)}>
          {t('admin.members.removeRevoke')}
        </Checkbox>
      </Modal>
    </Flex>
  );
}

/* ------------------------------------------------------------------ */
/* 邀请链接                                                            */
/* ------------------------------------------------------------------ */

export function ChatInvitesTab({ chat, accountIndex, active, onChanged }: AdminTabProps) {
  const { t } = useTranslation(['chats', 'common']);
  const { message: antdMessage } = AntdApp.useApp();
  const toast = useToast();
  const confirm = useConfirm();

  const [showRevoked, setShowRevoked] = useState(false);
  const [invites, setInvites] = useState<InviteLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const reqRef = useRef(0);

  const [exportOpen, setExportOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [usageLimit, setUsageLimit] = useState<number>(0);
  const [expireAt, setExpireAt] = useState<Dayjs | null>(null);
  const [requestNeeded, setRequestNeeded] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [revoking, setRevoking] = useState('');

  const load = useCallback(async () => {
    const reqId = ++reqRef.current;
    setLoading(true);
    setError('');
    const args: Record<string, any> = { chat: chat.chat_id, revoked: showRevoked, limit: 100 };
    withAccount(args, accountIndex);
    const res = await control<{ invites?: InviteLink[] }>('get_invite_links', args, 25);
    if (reqId !== reqRef.current) return;
    setLoading(false);
    if (!res.ok) {
      setError(t('admin.loadFailed', { error: res.error || 'unknown' }));
      setInvites([]);
      return;
    }
    setInvites(res.result?.invites || []);
  }, [accountIndex, chat.chat_id, showRevoked, t]);

  useEffect(() => {
    if (active) void load();
  }, [active, load, reload]);

  useEffect(() => {
    setInvites([]);
    setError('');
    setShowRevoked(false);
  }, [chat.chat_id, accountIndex]);

  const openExport = () => {
    setTitle('');
    setUsageLimit(0);
    setExpireAt(null);
    setRequestNeeded(false);
    setExportOpen(true);
  };

  const submitExport = async () => {
    setExportBusy(true);
    const args: Record<string, any> = { chat: chat.chat_id };
    if (title.trim()) args.title = title.trim();
    if (usageLimit > 0) args.usage_limit = usageLimit;
    const expire = toUnix(expireAt);
    if (expire) args.expire_date = expire;
    if (requestNeeded) args.request_needed = true;
    withAccount(args, accountIndex);
    const res = await control<InviteLink>('export_invite_link', args, 30);
    setExportBusy(false);
    if (!res.ok) {
      antdMessage.error(t('admin.invites.createdFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(t('admin.invites.created'));
    setExportOpen(false);
    setReload((n) => n + 1);
    onChanged?.();
  };

  const copyLink = async (link: string) => {
    const ok = await copyText(link);
    if (ok) antdMessage.success(t('admin.invites.copied'));
    else antdMessage.error(t('common:common.unknownError'));
  };

  const revokeLink = async (invite: InviteLink) => {
    const ok = await confirm({
      title: t('admin.invites.revokeTitle'),
      message: t('admin.invites.revokeMessage', { link: invite.link }),
      danger: true,
    });
    if (!ok) return;
    setRevoking(invite.link);
    const res = await control('revoke_invite_link', withAccount({ chat: chat.chat_id, link: invite.link }, accountIndex), 30);
    setRevoking('');
    if (!res.ok) {
      antdMessage.error(t('admin.invites.revokeFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(t('admin.invites.revokedOk'));
    setReload((n) => n + 1);
    onChanged?.();
  };

  const columns: TableProps<InviteLink>['columns'] = [
    {
      title: t('admin.invites.columns.link'),
      key: 'link',
      render: (_: unknown, invite) => (
        <Flex vertical gap={4} align="flex-start" style={{ minWidth: 0 }}>
          <Typography.Text className="mono" copyable={{ text: invite.link }} style={{ fontSize: 12, wordBreak: 'break-all' }}>
            {invite.link}
          </Typography.Text>
          <Flex wrap gap={4}>
            {invite.title && <Tag style={{ marginInlineEnd: 0 }}>{invite.title}</Tag>}
            {invite.revoked && (
              <Tag color="red" style={{ marginInlineEnd: 0 }}>
                {t('admin.invites.tags.revoked')}
              </Tag>
            )}
            {invite.request_needed && (
              <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                {t('admin.invites.tags.requestNeeded')}
              </Tag>
            )}
            {invite.permanent && (
              <Tag color="green" style={{ marginInlineEnd: 0 }}>
                {t('admin.invites.tags.permanent')}
              </Tag>
            )}
          </Flex>
        </Flex>
      ),
    },
    {
      title: t('admin.invites.columns.info'),
      key: 'info',
      width: 190,
      render: (_: unknown, invite) => (
        <Flex vertical gap={2}>
          <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
            {invite.usage_limit
              ? t('admin.invites.usage', { usage: invite.usage ?? 0, limit: invite.usage_limit })
              : t('admin.invites.usageNoLimit', { usage: invite.usage ?? 0 })}
          </Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
            {invite.expire_date ? t('admin.invites.expires', { time: fmtTime(invite.expire_date) }) : t('admin.invites.noExpire')}
          </Typography.Text>
          {invite.date ? (
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
              {fmtTime(invite.date)}
            </Typography.Text>
          ) : null}
          {invite.admin_id ? (
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }} className="mono">
              admin {invite.admin_id}
            </Typography.Text>
          ) : null}
        </Flex>
      ),
    },
    {
      title: t('admin.invites.columns.actions'),
      key: 'actions',
      width: 120,
      render: (_: unknown, invite) => (
        <Space size={2}>
          <Button size="small" type="link" style={{ padding: '0 4px' }} icon={<Copy size={12} />} onClick={() => void copyLink(invite.link)}>
            {t('admin.invites.copy')}
          </Button>
          {!invite.revoked && (
            <Button
              size="small"
              type="link"
              danger
              style={{ padding: '0 4px' }}
              loading={revoking === invite.link}
              onClick={() => void revokeLink(invite)}
            >
              {t('admin.invites.revoke')}
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <Flex vertical gap={12}>
      <Flex wrap gap={8} align="center">
        <Checkbox checked={showRevoked} onChange={(event) => setShowRevoked(event.target.checked)}>
          {t('admin.invites.showRevoked')}
        </Checkbox>
        <span style={{ flex: 1 }} />
        <Button size="small" icon={<RefreshCw size={13} />} loading={loading} onClick={() => setReload((n) => n + 1)}>
          {t('admin.refresh')}
        </Button>
        <Button size="small" type="primary" onClick={openExport}>
          {t('admin.invites.export')}
        </Button>
      </Flex>

      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {t('admin.invites.hint')}
      </Typography.Text>

      {error && <Notice tone="bad">{error}</Notice>}

      {loading && invites.length === 0 ? (
        <div className="loading-box">
          <Spin size="small" />
          {t('common:common.loading')}
        </div>
      ) : invites.length === 0 && !error ? (
        <Empty title={t('admin.invites.empty')} />
      ) : (
        <Table<InviteLink>
          size="small"
          rowKey={(invite) => invite.link}
          loading={loading}
          columns={columns}
          dataSource={invites}
          pagination={false}
          scroll={{ x: 500 }}
        />
      )}

      <Modal
        open={exportOpen}
        title={t('admin.invites.exportTitle')}
        onCancel={() => setExportOpen(false)}
        onOk={() => void submitExport()}
        confirmLoading={exportBusy}
        okText={t('admin.invites.submit')}
        cancelText={t('common:common.cancel')}
        destroyOnHidden
      >
        <Flex vertical gap={12}>
          <div>
            <Typography.Text>{t('admin.invites.title')}</Typography.Text>
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={32}
              placeholder={t('admin.invites.titlePlaceholder')}
              style={{ marginTop: 6 }}
            />
          </div>
          <div>
            <Typography.Text>{t('admin.invites.usageLimit')}</Typography.Text>
            <InputNumber
              min={0}
              value={usageLimit}
              onChange={(value) => setUsageLimit(Number(value) || 0)}
              style={{ width: '100%', marginTop: 6 }}
            />
          </div>
          <div>
            <Typography.Text>{t('admin.invites.expireDate')}</Typography.Text>
            <DatePicker showTime style={{ width: '100%', marginTop: 6 }} value={expireAt} onChange={(value) => setExpireAt(value)} />
          </div>
          <Checkbox checked={requestNeeded} onChange={(event) => setRequestNeeded(event.target.checked)}>
            {t('admin.invites.requestNeeded')}
          </Checkbox>
        </Flex>
      </Modal>
    </Flex>
  );
}

/* ------------------------------------------------------------------ */
/* 加入请求                                                            */
/* ------------------------------------------------------------------ */

export function ChatJoinRequestsTab({ chat, accountIndex, active, onChanged }: AdminTabProps) {
  const { t } = useTranslation(['chats', 'common']);
  const { message: antdMessage } = AntdApp.useApp();
  const confirm = useConfirm();

  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [busyUser, setBusyUser] = useState('');
  const reqRef = useRef(0);

  const load = useCallback(async () => {
    const reqId = ++reqRef.current;
    setLoading(true);
    setError('');
    const args: Record<string, any> = { chat: chat.chat_id, limit: 100 };
    withAccount(args, accountIndex);
    const res = await control<{ requests?: JoinRequest[]; total?: number }>('get_join_requests', args, 25);
    if (reqId !== reqRef.current) return;
    setLoading(false);
    if (!res.ok) {
      setError(t('admin.loadFailed', { error: res.error || 'unknown' }));
      setRequests([]);
      return;
    }
    const items = res.result?.requests || [];
    setRequests(items);
    setTotal(res.result?.total ?? items.length);
  }, [accountIndex, chat.chat_id, t]);

  useEffect(() => {
    if (active) void load();
  }, [active, load, reload]);

  useEffect(() => {
    setRequests([]);
    setError('');
  }, [chat.chat_id, accountIndex]);

  const decide = async (request: JoinRequest, approve: boolean) => {
    const name = request.name || (request.username ? `@${request.username}` : request.user_id);
    const ok = await confirm({
      title: approve ? t('admin.requests.approveTitle') : t('admin.requests.declineTitle'),
      message: approve
        ? t('admin.requests.approveMessage', { name, title: chat.title || chat.chat_id })
        : t('admin.requests.declineMessage', { name }),
      danger: !approve,
    });
    if (!ok) return;
    setBusyUser(request.user_id);
    const cmd = approve ? 'approve_join_request' : 'decline_join_request';
    const res = await control(cmd, withAccount({ chat: chat.chat_id, user: request.user_id }, accountIndex), 30);
    setBusyUser('');
    if (!res.ok) {
      antdMessage.error(
        approve
          ? t('admin.requests.approveFailed', { error: res.error || 'unknown' })
          : t('admin.requests.declineFailed', { error: res.error || 'unknown' }),
      );
      return;
    }
    antdMessage.success(approve ? t('admin.requests.approved') : t('admin.requests.declined'));
    setReload((n) => n + 1);
    onChanged?.();
  };

  const columns: TableProps<JoinRequest>['columns'] = [
    {
      title: t('admin.requests.columns.user'),
      key: 'user',
      render: (_: unknown, request) => (
        <Flex align="center" gap={8} style={{ minWidth: 0 }}>
          <ChatAvatar chatId={request.user_id} title={request.name || request.username} type="user" accountIndex={accountIndex} size={28} />
          <div style={{ minWidth: 0 }}>
            <div className="ellipsis" style={{ fontWeight: 500 }}>
              {request.name || (request.username ? `@${request.username}` : request.user_id)}
            </div>
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
              {request.username ? `@${request.username} · ` : ''}
              <span className="mono">{request.user_id}</span>
            </Typography.Text>
          </div>
        </Flex>
      ),
    },
    {
      title: t('admin.requests.columns.about'),
      dataIndex: 'about',
      key: 'about',
      render: (about?: string) => about || '—',
    },
    {
      title: t('admin.requests.columns.time'),
      dataIndex: 'date',
      key: 'date',
      width: 150,
      render: (date?: number) => (
        <span className="mono" style={{ fontSize: 12 }}>
          {date ? fmtTime(date) : '—'}
        </span>
      ),
    },
    {
      title: t('admin.requests.columns.actions'),
      key: 'actions',
      width: 130,
      render: (_: unknown, request) => (
        <Space size={2}>
          <Button
            size="small"
            type="link"
            style={{ padding: '0 4px' }}
            loading={busyUser === request.user_id}
            onClick={() => void decide(request, true)}
          >
            {t('admin.requests.approve')}
          </Button>
          <Button
            size="small"
            type="link"
            danger
            style={{ padding: '0 4px' }}
            disabled={busyUser === request.user_id}
            onClick={() => void decide(request, false)}
          >
            {t('admin.requests.decline')}
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Flex vertical gap={12}>
      <Flex wrap gap={8} align="center">
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('admin.requests.hint')}
        </Typography.Text>
        <span style={{ flex: 1 }} />
        <Button size="small" icon={<RefreshCw size={13} />} loading={loading} onClick={() => setReload((n) => n + 1)}>
          {t('admin.refresh')}
        </Button>
      </Flex>

      {error && <Notice tone="bad">{error}</Notice>}

      {loading && requests.length === 0 ? (
        <div className="loading-box">
          <Spin size="small" />
          {t('common:common.loading')}
        </div>
      ) : requests.length === 0 && !error ? (
        <Empty title={t('admin.requests.empty')} />
      ) : (
        <>
          <Table<JoinRequest>
            size="small"
            rowKey={(request) => request.user_id}
            loading={loading}
            columns={columns}
            dataSource={requests}
            pagination={false}
            scroll={{ x: 500 }}
          />
          {total > requests.length && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {requests.length} / {total}
            </Typography.Text>
          )}
        </>
      )}
    </Flex>
  );
}

/* ------------------------------------------------------------------ */
/* 管理日志                                                            */
/* ------------------------------------------------------------------ */

function describeAction(action?: AdminLogEvent['action']): string {
  if (!action) return '';
  const parts: string[] = [];
  Object.entries(action).forEach(([key, value]) => {
    if (key === 'type') return;
    if (value === undefined || value === null || value === '') return;
    if (Array.isArray(value) && value.length === 0) return;
    const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
    parts.push(`${key}: ${text}`);
  });
  return parts.join(' · ');
}

export function ChatAdminLogTab({ chat, accountIndex, active }: AdminTabProps) {
  const { t } = useTranslation(['chats', 'common']);

  const [queryInput, setQueryInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [eventsFilter, setEventsFilter] = useState<string[]>([]);
  const [events, setEvents] = useState<AdminLogEvent[]>([]);
  const [nextMaxId, setNextMaxId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);
  const reqRef = useRef(0);

  const load = useCallback(
    async (more: boolean, maxId?: number | null) => {
      const reqId = ++reqRef.current;
      if (more) setLoadingMore(true);
      else setLoading(true);
      setError('');
      const args: Record<string, any> = { chat: chat.chat_id, limit: 50 };
      if (appliedQuery) args.query = appliedQuery;
      if (eventsFilter.length) args.events_filter = eventsFilter;
      if (more && maxId) args.max_id = maxId;
      withAccount(args, accountIndex);
      const res = await control<{ events?: AdminLogEvent[]; next_max_id?: number }>('get_channel_admin_log', args, 30);
      if (reqId !== reqRef.current) return;
      setLoading(false);
      setLoadingMore(false);
      setSearched(true);
      if (!res.ok) {
        setError(t('admin.loadFailed', { error: res.error || 'unknown' }));
        if (!more) {
          setEvents([]);
          setNextMaxId(null);
        }
        return;
      }
      const items = res.result?.events || [];
      setEvents((prev) => (more ? [...prev, ...items] : items));
      setNextMaxId(res.result?.next_max_id ?? null);
    },
    [accountIndex, appliedQuery, chat.chat_id, eventsFilter, t],
  );

  useEffect(() => {
    if (active) void load(false);
  }, [active, load]);

  useEffect(() => {
    setQueryInput('');
    setAppliedQuery('');
    setEventsFilter([]);
    setEvents([]);
    setNextMaxId(null);
    setError('');
    setSearched(false);
  }, [chat.chat_id, accountIndex]);

  const submit = () => {
    setAppliedQuery(queryInput.trim());
    if (appliedQuery === queryInput.trim()) void load(false);
  };

  const columns: TableProps<AdminLogEvent>['columns'] = [
    {
      title: t('admin.log.columns.time'),
      dataIndex: 'date',
      key: 'date',
      width: 150,
      render: (date: number) => (
        <span className="mono" style={{ fontSize: 12 }}>
          {fmtTime(date)}
        </span>
      ),
    },
    {
      title: t('admin.log.columns.user'),
      key: 'user',
      width: 150,
      render: (_: unknown, event) => (
        <div style={{ minWidth: 0 }}>
          <div className="ellipsis">{event.user_name || event.user_id || '—'}</div>
          {event.user_username ? (
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
              @{event.user_username}
            </Typography.Text>
          ) : event.user_id ? (
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }} className="mono">
              {event.user_id}
            </Typography.Text>
          ) : null}
        </div>
      ),
    },
    {
      title: t('admin.log.columns.event'),
      key: 'event',
      width: 170,
      render: (_: unknown, event) => (
        <Flex vertical gap={2} align="flex-start">
          <Tag style={{ marginInlineEnd: 0 }}>{event.action?.type || t('admin.log.unknownAction')}</Tag>
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            #{event.event_id}
          </Typography.Text>
        </Flex>
      ),
    },
    {
      title: t('admin.log.columns.detail'),
      key: 'detail',
      render: (_: unknown, event) => {
        const detail = describeAction(event.action);
        return (
          <Typography.Text style={{ fontSize: 12, wordBreak: 'break-word' }} type={detail ? undefined : 'secondary'}>
            {detail || '—'}
          </Typography.Text>
        );
      },
    },
  ];

  return (
    <Flex vertical gap={12}>
      <Flex wrap gap={8} align="center">
        <Input
          value={queryInput}
          onChange={(event) => setQueryInput(event.target.value)}
          onPressEnter={submit}
          placeholder={t('admin.log.queryPlaceholder')}
          style={{ width: 190 }}
          allowClear
        />
        <Select
          mode="multiple"
          allowClear
          value={eventsFilter}
          onChange={setEventsFilter}
          placeholder={t('admin.log.eventsFilterPlaceholder')}
          style={{ minWidth: 190, flex: 1 }}
          maxTagCount="responsive"
          options={LOG_FILTERS.map((value) => ({ value, label: t(`admin.log.eventLabels.${value}`) }))}
        />
        <Button type="primary" size="small" onClick={submit}>
          {t('common:common.search')}
        </Button>
        <Button size="small" icon={<RefreshCw size={13} />} loading={loading} onClick={() => void load(false)}>
          {t('admin.refresh')}
        </Button>
      </Flex>

      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {t('admin.log.hint')}
      </Typography.Text>

      {error && <Notice tone="bad">{error}</Notice>}

      {loading && events.length === 0 ? (
        <div className="loading-box">
          <Spin size="small" />
          {t('common:common.loading')}
        </div>
      ) : events.length === 0 && searched && !error ? (
        <Empty title={t('admin.log.empty')} />
      ) : (
        <Table<AdminLogEvent>
          size="small"
          rowKey={(event) => event.event_id}
          loading={loading}
          columns={columns}
          dataSource={events}
          pagination={false}
          scroll={{ x: 540 }}
        />
      )}

      {nextMaxId ? (
        <Button size="small" block loading={loadingMore} onClick={() => void load(true, nextMaxId)}>
          {t('admin.log.loadMore', { shown: events.length })}
        </Button>
      ) : null}
    </Flex>
  );
}
