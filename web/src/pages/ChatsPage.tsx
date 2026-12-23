import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  Alert,
  App as AntdApp,
  Badge,
  Button,
  Card,
  Checkbox,
  DatePicker,
  Descriptions,
  Divider,
  Drawer,
  Dropdown,
  Flex,
  Input,
  InputNumber,
  List,
  Modal,
  Popover,
  Radio,
  Segmented,
  Select,
  Spin,
  Switch,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Bot,
  CheckCheck,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Info,
  Link2,
  Mail,
  MapPin,
  Menu as MenuIcon,
  MessageSquareText,
  MousePointerClick,
  NotebookPen,
  Paperclip,
  Pin,
  PinOff,
  RefreshCw,
  Save,
  Search as SearchIcon,
  Send,
  Settings as SettingsIcon,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { chatExportUrl, control, getArchive, mcpCall } from '../api';
import { ChatAvatar } from '../components/ChatAvatar';
import { ChatMediaDrawer } from '../components/ChatMediaDrawer';
import { QuickReplyDrawer } from '../components/QuickReplyDrawer';
import {
  ChatAdminLogTab,
  ChatInvitesTab,
  ChatJoinRequestsTab,
  ChatMembersTab,
} from '../components/ChatAdminTabs';
import { useConfirm } from '../components/Confirm';
import { useToast } from '../components/Toast';
import { Empty, Notice } from '../components/ui';
import { useApp } from '../state/AppContext';
import type {
  BotInfo,
  BotMenuButtonInfo,
  Chat,
  ChatNotifySettings,
  ClickBotButtonResult,
  DraftInfo,
  Message,
  MessageButton,
  Reaction,
  ReplyThread,
} from '../types';
import { chatTypeLabel, fetchAndSave, fmtAgo, fmtClock, fmtTime } from '../utils';

const PAGE_SIZE = 30;

const CHAT_TYPES = ['all', 'user', 'group', 'channel', 'bot', 'contacts'] as const;

const QUICK_REACTIONS = ['👍', '❤️', '🔥', '🎉', '😁', '😢', '👀', '🙏', '💯', '🤔', '😂', '👎'];

const PEER_FLAG_KEYS = [
  'report_spam',
  'add_contact',
  'block_contact',
  'share_contact',
  'need_contacts_exception',
  'report_geo',
  'autoarchived',
  'invite_members',
  'request_chat_broadcast',
  'business_bot_paused',
  'business_bot_can_reply',
  'spam',
];

const PEER_OPTIONAL_KEYS = [
  'geo_distance',
  'request_chat_title',
  'request_chat_date',
  'business_bot_id',
  'business_bot_manage_url',
  'charge_paid_message_stars',
  'phone_country',
  'registration_month',
  'name_change_date',
  'photo_change_date',
  'bot_inviter_id',
  'bot_owner_id',
];

const INCHAT_FILTERS = [
  'all',
  'photo',
  'video',
  'photo_video',
  'document',
  'url',
  'voice',
  'music',
  'mentions',
  'pinned',
  'poll',
];

type ContactUser = { user_id?: string; name?: string; username?: string };

/** 读取当前账号的全部联系人（分页拉取 list_contacts） */
async function fetchAllContacts(accountIndex: number | null): Promise<ContactUser[]> {
  const contacts: ContactUser[] = [];
  let offset = 0;
  for (let page = 0; page < 20; page++) {
    const args: Record<string, any> = { limit: 200, offset };
    if (accountIndex !== null) args.account_index = accountIndex;
    const res = await control<{ contacts?: ContactUser[]; total?: number }>('list_contacts', args);
    if (!res.ok) throw new Error(res.error || 'unknown');
    const items = res.result?.contacts || [];
    contacts.push(...items);
    offset += items.length;
    const total = res.result?.total ?? contacts.length;
    if (!items.length || contacts.length >= total) break;
  }
  return contacts;
}

/** 联系人视图：联系人列表 + 当前账号的私聊会话合并（有会话的带最近消息，没有会话的补一条联系人记录） */
async function fetchContactChats(accountIndex: number | null, query: string): Promise<Chat[]> {
  const [contacts, userChats] = await Promise.all([
    fetchAllContacts(accountIndex),
    (async () => {
      const chats: Chat[] = [];
      let offset = 0;
      for (let page = 0; page < 20; page++) {
        const args: Record<string, any> = { limit: 100, offset, type: 'user' };
        if (accountIndex !== null) args.account_index = accountIndex;
        const res = await control<{ chats?: Chat[]; has_more?: boolean }>('list_chats', args);
        if (!res.ok) throw new Error(res.error || 'unknown');
        const items = res.result?.chats || [];
        chats.push(...items);
        offset += items.length;
        if (!res.result?.has_more || !items.length) break;
      }
      return chats;
    })(),
  ]);
  const contactIds = new Set(contacts.map((item) => String(item.user_id || '')).filter(Boolean));
  const rows: Chat[] = userChats.filter((chat) => contactIds.has(String(chat.chat_id)));
  const seen = new Set(rows.map((chat) => String(chat.chat_id)));
  const extras: Chat[] = contacts
    .filter((item) => item.user_id && !seen.has(String(item.user_id)))
    .map((item) => ({
      chat_id: String(item.user_id),
      type: 'user',
      title: item.name || item.username || String(item.user_id),
      username: item.username || undefined,
      unread: 0,
    }))
    .sort((a, b) => (a.title || '').toLowerCase().localeCompare((b.title || '').toLowerCase()));
  rows.push(...extras);
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((chat) => `${chat.title || ''} ${chat.username || ''}`.toLowerCase().includes(q));
}

const TTL_OPTIONS = [0, 86400, 172800, 259200, 604800, 1209600, 2592000, 7776000, 15552000, 31536000];
const SLOWMODE_OPTIONS = [0, 10, 30, 60, 300, 900, 3600];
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

function ttlLabel(seconds: number, t: TFunction): string {
  if (!seconds) return t('chatSettings.ttlOff');
  if (seconds % 31536000 === 0) return t('chatSettings.ttlYears', { n: seconds / 31536000 });
  if (seconds % 2592000 === 0) return t('chatSettings.ttlMonths', { n: seconds / 2592000 });
  if (seconds % 604800 === 0) return t('chatSettings.ttlWeeks', { n: seconds / 604800 });
  if (seconds % 86400 === 0) return t('chatSettings.ttlDays', { n: seconds / 86400 });
  return t('chatSettings.ttlSeconds', { n: seconds });
}

function slowModeLabel(seconds: number, t: TFunction): string {
  if (!seconds) return t('chatSettings.slowModeOff');
  if (seconds % 3600 === 0) return t('chatSettings.slowModeHours', { n: seconds / 3600 });
  if (seconds % 60 === 0) return t('chatSettings.slowModeMinutes', { n: seconds / 60 });
  return t('chatSettings.slowModeSeconds', { n: seconds });
}

const INFO_FIELDS = [
  'chat_id',
  'type',
  'title',
  'username',
  'photo_id',
  'about',
  'members_count',
  'admins_count',
  'am_in',
  'am_creator',
  'has_admin_rights',
  'can_post_messages',
  'slowmode_seconds',
  'is_public',
  'invite_link',
  'unread',
  'unread_mentions',
  'muted',
  'verified',
  'premium',
  'bot',
  'broadcast',
  'megagroup',
  'forum',
  'adds_signature',
  'discussion_title',
  'linked_community_id',
  'pending_requests_count',
  'restricted_count',
  'kicked_count',
  'error',
];

function formatInfoValue(value: unknown, t: TFunction): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? t('common:common.yes') : t('common:common.no');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function ChatsPage() {
  const { t } = useTranslation(['chats', 'common', 'search']);
  const { message: antdMessage } = AntdApp.useApp();
  const { activeIndex, accounts, reloadKey, pendingChat, consumePendingChat } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();

  // 会话列表状态
  const [queryInput, setQueryInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [chatType, setChatType] = useState('all');
  const [list, setList] = useState<Chat[]>([]);
  const [listTotal, setListTotal] = useState(0);
  const [listHasMore, setListHasMore] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState('');

  // 当前会话状态
  const [current, setCurrent] = useState<Chat | null>(null);
  const [info, setInfo] = useState<any | null>(null);
  const [infoLoading, setInfoLoading] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [msgIncomplete, setMsgIncomplete] = useState(false);
  const [msgLoading, setMsgLoading] = useState(false);
  const [msgError, setMsgError] = useState('');

  // 发送区状态
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [draft, setDraft] = useState('');
  const [parseMode, setParseMode] = useState('');
  const [silent, setSilent] = useState(false);
  const [scheduleAt, setScheduleAt] = useState<Dayjs | null>(null);
  const [sending, setSending] = useState(false);
  const [sendNote, setSendNote] = useState('');
  const [actionBusy, setActionBusy] = useState('');

  // 会话设置（群组/频道）
  const [chatSettingsOpen, setChatSettingsOpen] = useState(false);
  const [chatSettings, setChatSettings] = useState<any | null>(null);
  const [chatSettingsLoading, setChatSettingsLoading] = useState(false);
  const [chatSettingsError, setChatSettingsError] = useState('');
  const [chatSettingsSaving, setChatSettingsSaving] = useState(false);
  const [csTtl, setCsTtl] = useState(0);
  const [csForward, setCsForward] = useState(true);
  const [csSlow, setCsSlow] = useState(0);
  const [csHistory, setCsHistory] = useState(true);
  const [csJoinToSend, setCsJoinToSend] = useState(false);
  const [csRequestToJoin, setCsRequestToJoin] = useState(false);
  const [csSignatures, setCsSignatures] = useState(false);
  const [csForum, setCsForum] = useState(false);
  const [csRestrictions, setCsRestrictions] = useState<string[]>([]);

  // 消息删除与编辑
  const [deleteTarget, setDeleteTarget] = useState<Message | null>(null);
  const [deleteRevoke, setDeleteRevoke] = useState(true);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [editTarget, setEditTarget] = useState<Message | null>(null);
  const [editText, setEditText] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  // 表情回应
  const [reactions, setReactions] = useState<Record<number, Reaction[]>>({});

  // 机器人消息按钮
  const [buttonBusy, setButtonBusy] = useState('');
  const [botMenu, setBotMenu] = useState<BotMenuButtonInfo | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<{
    msg: Message;
    row: number;
    col: number;
    button: MessageButton;
  } | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);

  // 消息回复串（评论）
  const [repliesTarget, setRepliesTarget] = useState<Message | null>(null);
  const [repliesLoading, setRepliesLoading] = useState(false);
  const [repliesError, setRepliesError] = useState('');
  const [repliesData, setRepliesData] = useState<ReplyThread | null>(null);
  const [repliesMore, setRepliesMore] = useState(false);
  const repliesReqRef = useRef(0);

  // 会话通知设置
  const [notify, setNotify] = useState<ChatNotifySettings | null>(null);
  const [notifyLoading, setNotifyLoading] = useState(false);
  const [notifyError, setNotifyError] = useState('');

  // Peer 设置（操作栏标记）
  const [peerSettings, setPeerSettings] = useState<Record<string, any> | null>(null);
  const [peerSettingsLoading, setPeerSettingsLoading] = useState(false);
  const [peerSettingsError, setPeerSettingsError] = useState('');

  // 机器人信息
  const [botInfoOpen, setBotInfoOpen] = useState(false);
  const [botInfo, setBotInfo] = useState<BotInfo | null>(null);
  const [botInfoLoading, setBotInfoLoading] = useState(false);
  const [botInfoError, setBotInfoError] = useState('');

  // 置顶消息
  const [pinned, setPinned] = useState<Message[]>([]);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [pinBusy, setPinBusy] = useState<number | null>(null);

  // 转发
  const [forwardTarget, setForwardTarget] = useState<Message | null>(null);
  const [forwardChats, setForwardChats] = useState<Chat[]>([]);
  const [forwardChatsLoading, setForwardChatsLoading] = useState(false);
  const [forwardChat, setForwardChat] = useState('');
  const [forwardSilent, setForwardSilent] = useState(false);
  const [forwardBusy, setForwardBusy] = useState(false);

  // 发送图片/文件
  const [attachKind, setAttachKind] = useState<'' | 'photo' | 'document'>('');
  const [attachPath, setAttachPath] = useState('');
  const [attachCaption, setAttachCaption] = useState('');
  const [attachSpoiler, setAttachSpoiler] = useState(false);
  const [attachBusy, setAttachBusy] = useState(false);

  // 通过 URL 发送外部媒体
  const [externalOpen, setExternalOpen] = useState(false);
  const [externalKind, setExternalKind] = useState<'photo' | 'document'>('photo');
  const [externalUrl, setExternalUrl] = useState('');
  const [externalCaption, setExternalCaption] = useState('');
  const [externalSpoiler, setExternalSpoiler] = useState(false);
  const [externalBusy, setExternalBusy] = useState(false);

  // 实时位置
  const [liveLocOpen, setLiveLocOpen] = useState(false);
  const [liveLat, setLiveLat] = useState<number | null>(null);
  const [liveLng, setLiveLng] = useState<number | null>(null);
  const [livePeriod, setLivePeriod] = useState<number | null>(900);
  const [liveHeading, setLiveHeading] = useState<number | null>(null);
  const [liveRadius, setLiveRadius] = useState<number | null>(null);
  const [liveLocBusy, setLiveLocBusy] = useState(false);
  const [stopLocBusy, setStopLocBusy] = useState<number | null>(null);

  // 语音转写
  const [transcribeTarget, setTranscribeTarget] = useState<Message | null>(null);
  const [transcribeLoading, setTranscribeLoading] = useState(false);
  const [transcribeError, setTranscribeError] = useState('');
  const [transcribeData, setTranscribeData] = useState<Record<string, any> | null>(null);
  const transcribeReqRef = useRef(0);

  // 举报消息
  const [reportTarget, setReportTarget] = useState<Message | null>(null);
  const [reportStep, setReportStep] = useState<'options' | 'comment' | 'done'>('options');
  const [reportTitle, setReportTitle] = useState('');
  const [reportOptions, setReportOptions] = useState<{ option: string; text: string }[]>([]);
  const [reportOption, setReportOption] = useState('');
  const [reportComment, setReportComment] = useState('');
  const [reportCommentOptional, setReportCommentOptional] = useState(true);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState('');

  // 举报垃圾信息
  const [reportSpamBusy, setReportSpamBusy] = useState(false);

  // 编辑会话通知设置（set_chat_notify_settings）
  const [notifyEditOpen, setNotifyEditOpen] = useState(false);
  const [notifyShowPreviews, setNotifyShowPreviews] = useState(true);
  const [notifySilent, setNotifySilent] = useState(false);
  const [notifyMuteForever, setNotifyMuteForever] = useState(false);
  const [notifyMuteUntil, setNotifyMuteUntil] = useState<Dayjs | null>(null);
  const [notifySound, setNotifySound] = useState<'default' | 'none'>('default');
  const [notifyStoriesMuted, setNotifyStoriesMuted] = useState(false);
  const [notifyStoriesHideSender, setNotifyStoriesHideSender] = useState(false);
  const [notifyStoriesSound, setNotifyStoriesSound] = useState<'default' | 'none'>('default');
  const [notifySaving, setNotifySaving] = useState(false);

  // 多表情回应（send_reaction 的 emojis）
  const [multiReactTarget, setMultiReactTarget] = useState<Message | null>(null);
  const [multiReactEmojis, setMultiReactEmojis] = useState<string[]>([]);
  const [multiReactBusy, setMultiReactBusy] = useState(false);
  const [multiReactResult, setMultiReactResult] = useState<Record<string, any> | null>(null);
  const [reactPopoverId, setReactPopoverId] = useState<number | null>(null);

  // 内联机器人（get_inline_bot_results / send_inline_bot_result）
  const [inlineOpen, setInlineOpen] = useState(false);
  const [inlineBot, setInlineBot] = useState('@gif');
  const [inlineQuery, setInlineQuery] = useState('');
  const [inlineLoading, setInlineLoading] = useState(false);
  const [inlineError, setInlineError] = useState('');
  const [inlineData, setInlineData] = useState<Record<string, any> | null>(null);
  const [inlineHideVia, setInlineHideVia] = useState(false);
  const [inlineSendBusy, setInlineSendBusy] = useState('');
  const inlineReqRef = useRef(0);

  // 私聊消息已读时间（get_outbox_read_date）
  const [readDateBusy, setReadDateBusy] = useState<number | null>(null);

  // 媒体类型缓存（get_media_info，用于语音转写 / 停止实时位置等操作）
  const [mediaInfo, setMediaInfo] = useState<Record<number, { type?: string; [key: string]: any }>>({});
  const mediaInfoReqRef = useRef<{ chatId: string; ids: Set<number> }>({ chatId: '', ids: new Set() });

  // 草稿
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);

  // 会话内搜索与定位
  const [inChatQuery, setInChatQuery] = useState('');
  const [inChatFilter, setInChatFilter] = useState('all');
  const [inChatSearching, setInChatSearching] = useState(false);
  const [inChatResults, setInChatResults] = useState<Message[] | null>(null);
  const [inChatTotal, setInChatTotal] = useState(0);
  const [inChatError, setInChatError] = useState('');
  const [highlightId, setHighlightId] = useState<number | null>(null);

  // 本地存档补回的已删除消息
  const [archivedDeleted, setArchivedDeleted] = useState<Message[]>([]);

  // 会话设置抽屉 Tab
  const [settingsTab, setSettingsTab] = useState('settings');
  const [mediaOpen, setMediaOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const composerRef = useRef<ComponentRef<typeof Input.TextArea>>(null);

  const messagesRef = useRef<HTMLDivElement | null>(null);
  const listReqRef = useRef(0);
  const msgReqRef = useRef(0);
  const currentIdRef = useRef<string | null>(null);
  const restoreScrollRef = useRef<{ height: number; top: number } | null>(null);
  const prevAccountRef = useRef<number | null>(activeIndex);
  const contactCacheRef = useRef<{ key: string; rows: Chat[] } | null>(null);

  const ownId = useMemo(() => accounts.find((item) => item.index === activeIndex)?.user_id || '', [accounts, activeIndex]);

  // 合并 Telegram 消息与本地存档补回的已删除消息（按消息 ID 从新到旧）
  const displayMessages = useMemo(() => {
    if (!archivedDeleted.length) return messages;
    const present = new Set(messages.map((item) => item.message_id));
    const extra = archivedDeleted.filter((item) => !present.has(item.message_id));
    if (!extra.length) return messages;
    return [...messages, ...extra].sort((a, b) => b.message_id - a.message_id);
  }, [messages, archivedDeleted]);

  // 为含媒体的消息补充媒体类型（get_media_info），用于按类型展示语音转写 / 停止实时位置等操作
  useEffect(() => {
    if (!current) return;
    const chatId = current.chat_id;
    if (mediaInfoReqRef.current.chatId !== chatId) {
      mediaInfoReqRef.current = { chatId, ids: new Set() };
      setMediaInfo({});
    }
    const reqIds = mediaInfoReqRef.current.ids;
    const pending = messages
      .filter((item) => item.has_media && !item.is_service && !item.archived && !reqIds.has(item.message_id))
      .slice(0, 30);
    if (!pending.length) return;
    pending.forEach((item) => reqIds.add(item.message_id));
    void (async () => {
      const entries: Record<number, { type?: string; [key: string]: any }> = {};
      await Promise.all(
        pending.map(async (item) => {
          const args: Record<string, any> = { chat: chatId, message_id: item.message_id };
          if (activeIndex !== null) args.account_index = activeIndex;
          const res = await control<Record<string, any>>('get_media_info', args, 10);
          if (res.ok && res.result?.media) entries[item.message_id] = res.result.media;
        }),
      );
      if (mediaInfoReqRef.current.chatId !== chatId) return;
      if (Object.keys(entries).length) setMediaInfo((prev) => ({ ...prev, ...entries }));
    })();
  }, [messages, current, activeIndex]);

  // 搜索输入防抖
  useEffect(() => {
    const timer = window.setTimeout(() => setAppliedQuery(queryInput), 350);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  // 账号切换时清空当前会话（首次加载出活动账号只记录基线，不清空深链/跳转打开的会话）
  useEffect(() => {
    const prev = prevAccountRef.current;
    prevAccountRef.current = activeIndex;
    if (prev === null || activeIndex === null || prev === activeIndex) return;
    currentIdRef.current = null;
    setCurrent(null);
    setInfo(null);
    setShowInfo(false);
    setMessages([]);
    setReplyTo(null);
    setSendNote('');
    setMsgError('');
    setChatSettingsOpen(false);
    setChatSettings(null);
    setChatSettingsError('');
    setMediaOpen(false);
    setReactions({});
    setPinned([]);
    setPinnedOpen(false);
    setArchivedDeleted([]);
    setInChatResults(null);
    setInChatError('');
    setInChatQuery('');
    setHighlightId(null);
    setForwardTarget(null);
    setAttachKind('');
    setExternalOpen(false);
    setLiveLocOpen(false);
    transcribeReqRef.current += 1;
    setTranscribeTarget(null);
    setTranscribeData(null);
    setTranscribeError('');
    setReportTarget(null);
    setReportError('');
    setNotifyEditOpen(false);
    setMultiReactTarget(null);
    setMultiReactResult(null);
    setReactPopoverId(null);
    inlineReqRef.current += 1;
    setInlineOpen(false);
    setInlineData(null);
    setInlineError('');
    setInlineLoading(false);
    setReadDateBusy(null);
    setMediaInfo({});
    mediaInfoReqRef.current = { chatId: '', ids: new Set() };
    setDraft('');
    setDraftLoaded(false);
    setPasswordTarget(null);
    setPasswordInput('');
    setPasswordError('');
    repliesReqRef.current += 1;
    setRepliesTarget(null);
    setRepliesData(null);
    setRepliesError('');
    setNotify(null);
    setNotifyError('');
    setPeerSettings(null);
    setPeerSettingsError('');
    setBotInfoOpen(false);
    setBotInfo(null);
    setBotInfoError('');
  }, [activeIndex]);

  const loadChats = useCallback(
    async (reset: boolean, offset = 0) => {
      const reqId = ++listReqRef.current;
      setListLoading(true);
      setListError('');
      if (chatType === 'contacts') {
        try {
          const cacheKey = `${activeIndex ?? 'active'}|${appliedQuery.trim().toLowerCase()}`;
          let rows: Chat[];
          if (!reset && contactCacheRef.current?.key === cacheKey) {
            rows = contactCacheRef.current.rows;
          } else {
            rows = await fetchContactChats(activeIndex, appliedQuery);
            if (reqId !== listReqRef.current) return;
            contactCacheRef.current = { key: cacheKey, rows };
          }
          if (reqId !== listReqRef.current) return;
          const slice = rows.slice(0, offset + PAGE_SIZE);
          setListLoading(false);
          setListTotal(rows.length);
          setListHasMore(slice.length < rows.length);
          setList(slice);
        } catch (err: any) {
          if (reqId !== listReqRef.current) return;
          setListLoading(false);
          setListError(t('toast.listFailed', { error: err?.message || 'unknown' }));
          if (reset) {
            setList([]);
            setListTotal(0);
            setListHasMore(false);
          }
        }
        return;
      }
      const args: Record<string, any> = { limit: PAGE_SIZE, offset, type: chatType };
      if (appliedQuery.trim()) args.query = appliedQuery.trim();
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<{ chats?: Chat[]; total?: number; has_more?: boolean }>('list_chats', args);
      if (reqId !== listReqRef.current) return;
      setListLoading(false);
      if (!res.ok) {
        setListError(t('toast.listFailed', { error: res.error || 'unknown' }));
        if (reset) {
          setList([]);
          setListHasMore(false);
        }
        return;
      }
      const items = res.result?.chats || [];
      setListTotal(res.result?.total ?? items.length);
      setListHasMore(Boolean(res.result?.has_more));
      setList((prev) => {
        if (reset) return items;
        const seen = new Set(prev.map((item) => item.chat_id));
        return [...prev, ...items.filter((item) => !seen.has(item.chat_id))];
      });
    },
    [activeIndex, appliedQuery, chatType, t],
  );

  useEffect(() => {
    void loadChats(true, 0);
  }, [loadChats, reloadKey]);

  const loadInfo = useCallback(
    async (chat: Chat) => {
      setInfoLoading(true);
      const args: Record<string, any> = { chat: chat.chat_id };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control('get_chat_info', args);
      if (currentIdRef.current !== chat.chat_id) return;
      setInfoLoading(false);
      setInfo(res.ok ? res.result : { error: res.error || 'unknown' });
    },
    [activeIndex],
  );

  const loadBotMenu = useCallback(
    async (chat: Chat) => {
      if (chat.type && chat.type !== 'bot' && chat.type !== 'unknown') {
        setBotMenu(null);
        return;
      }
      const args: Record<string, any> = { chat: chat.chat_id };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<BotMenuButtonInfo>('get_bot_menu_button', args, 20);
      if (currentIdRef.current !== chat.chat_id) return;
      setBotMenu(res.ok && res.result ? res.result : null);
    },
    [activeIndex],
  );

  const loadBotInfo = useCallback(
    async (chat: Chat) => {
      setBotInfoLoading(true);
      setBotInfoError('');
      const args: Record<string, any> = { chat: chat.chat_id };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<BotInfo>('get_bot_info', args, 20);
      if (currentIdRef.current !== chat.chat_id) return;
      setBotInfoLoading(false);
      if (!res.ok) {
        setBotInfo(null);
        setBotInfoError(t('botInfo.loadFailed', { error: res.error || 'unknown' }));
        return;
      }
      setBotInfo(res.result || null);
    },
    [activeIndex, t],
  );

  const openBotInfo = () => {
    if (!current) return;
    setBotInfoOpen(true);
    setBotInfo(null);
    setBotInfoError('');
    void loadBotInfo(current);
  };

  const loadReactions = useCallback(
    async (chat: Chat, msgs: Message[], reset: boolean) => {
      const ids = msgs.filter((m) => !m.archived && !m.is_service && m.message_id > 0).map((m) => m.message_id);
      if (!ids.length) {
        if (reset) setReactions({});
        return;
      }
      const base: Record<string, any> = { chat: chat.chat_id };
      if (activeIndex !== null) base.account_index = activeIndex;
      const map: Record<number, Reaction[]> = {};
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const res = await control<{
          results?: { message_id?: number | string; reactions?: Reaction[]; missing?: boolean }[];
        }>('get_messages_reactions', { ...base, message_ids: chunk }, 20);
        if (!res.ok) continue;
        for (const item of res.result?.results || []) {
          const list = item.reactions || [];
          const msgId = Number(item.message_id);
          if (list.length && Number.isFinite(msgId)) map[msgId] = list;
        }
      }
      if (currentIdRef.current !== chat.chat_id) return;
      setReactions((prev) => {
        if (reset) return map;
        const next = { ...prev };
        ids.forEach((id) => {
          if (map[id]) next[id] = map[id];
        });
        return next;
      });
    },
    [activeIndex],
  );

  const loadMessages = useCallback(
    async (chat: Chat, beforeId = 0, older = false) => {
      const reqId = ++msgReqRef.current;
      setMsgLoading(true);
      setMsgError('');
      const args: Record<string, any> = { chat: chat.chat_id, limit: PAGE_SIZE };
      if (beforeId > 0) {
        args.before_id = beforeId;
        args.fetch = true;
      }
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<{ messages?: Message[]; incomplete?: boolean; title?: string }>('get_messages', args);
      if (reqId !== msgReqRef.current) return;
      setMsgLoading(false);
      if (!res.ok) {
        setMsgError(t('toast.messagesFailed', { error: res.error || 'unknown' }));
        return;
      }
      const msgs = res.result?.messages || [];
      setMsgIncomplete(Boolean(res.result?.incomplete));
      const title = res.result?.title;
      if (title && !older) {
        setCurrent((prev) => (prev && prev.chat_id === chat.chat_id && prev.title !== title ? { ...prev, title } : prev));
      }
      if (older) {
        if (messagesRef.current) {
          restoreScrollRef.current = { height: messagesRef.current.scrollHeight, top: messagesRef.current.scrollTop };
        }
        setMessages((prev) => {
          const seen = new Set(prev.map((item) => item.message_id));
          return [...prev, ...msgs.filter((item) => !seen.has(item.message_id))];
        });
      } else {
        restoreScrollRef.current = null;
        setMessages(msgs);
      }
      void loadReactions(chat, msgs, !older);
    },
    [activeIndex, loadReactions, t],
  );

  const refreshReaction = useCallback(
    async (chat: Chat, messageId: number) => {
      const args: Record<string, any> = { chat: chat.chat_id, message_ids: [messageId] };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<{
        results?: { message_id?: number | string; reactions?: Reaction[] }[];
      }>('get_messages_reactions', args, 10);
      if (currentIdRef.current !== chat.chat_id || !res.ok) return;
      const item = (res.result?.results || []).find((entry) => Number(entry.message_id) === messageId);
      const list = item?.reactions || [];
      setReactions((prev) => {
        const next = { ...prev };
        if (list.length) next[messageId] = list;
        else delete next[messageId];
        return next;
      });
    },
    [activeIndex],
  );

  const loadPinned = useCallback(
    async (chat: Chat) => {
      const args: Record<string, any> = { chat: chat.chat_id, limit: 20 };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<{ messages?: Message[] }>('get_pinned_messages', args, 20);
      if (currentIdRef.current !== chat.chat_id) return;
      setPinned(res.ok ? res.result?.messages || [] : []);
    },
    [activeIndex],
  );

  const loadDraft = useCallback(
    async (chat: Chat) => {
      const args: Record<string, any> = { chat: chat.chat_id };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<DraftInfo>('get_draft', args, 15);
      if (currentIdRef.current !== chat.chat_id) return;
      if (res.ok && res.result?.has_draft && res.result.draft?.text) {
        setDraft(res.result.draft.text);
        setDraftLoaded(true);
      } else {
        setDraftLoaded(false);
      }
    },
    [activeIndex],
  );

  const loadArchiveDeleted = useCallback(
    async (chat: Chat) => {
      const res = await getArchive({ chat: chat.chat_id, accountIndex: activeIndex, status: 'deleted', limit: 200 });
      if (currentIdRef.current !== chat.chat_id) return;
      if (res.ok === false) {
        setArchivedDeleted([]);
        return;
      }
      const rows = (res.messages || [])
        .filter((m) => String(m.chat_id) === String(chat.chat_id))
        .map<Message>((m) => ({
          message_id: m.message_id,
          date: m.date,
          out: m.out,
          from_id: m.from_id,
          from_name: m.from_name,
          from_username: m.from_username,
          is_service: false,
          has_media: m.has_media,
          text: m.text,
          grouped_id: m.grouped_id,
          archived: true,
          deleted_at: m.deleted_at,
        }));
      setArchivedDeleted(rows);
    },
    [activeIndex],
  );

  const jumpToMessage = useCallback(
    async (chat: Chat, messageId: number, initial = false) => {
      const reqId = ++msgReqRef.current;
      const args: Record<string, any> = { chat: chat.chat_id, message_id: messageId, before: 15, after: 15, fetch: true };
      if (activeIndex !== null) args.account_index = activeIndex;
      if (!initial) {
        setMsgLoading(true);
        setMsgError('');
      }
      const res = await control<{ messages?: Message[]; target_found?: boolean }>('get_message_context', args, 40);
      if (reqId !== msgReqRef.current || currentIdRef.current !== chat.chat_id) return;
      setMsgLoading(false);
      if (res.ok && res.result?.messages?.length) {
        const list = [...res.result.messages].reverse();
        restoreScrollRef.current = null;
        setMsgIncomplete(false);
        setMsgError('');
        setMessages(list);
        setHighlightId(messageId);
        void loadReactions(chat, list, true);
        return;
      }
      if (initial) {
        setHighlightId(messageId);
        await loadMessages(chat, 0, false);
        return;
      }
      toast.error(t('toast.contextFailed', { error: res.error || 'unknown' }));
    },
    [activeIndex, loadMessages, loadReactions, t, toast],
  );

  const selectChat = useCallback(
    (chat: Chat, targetMessageId?: number) => {
      currentIdRef.current = chat.chat_id;
      setCurrent(chat);
      setInfo(null);
      setInfoLoading(false);
      setShowInfo(false);
      setReplyTo(null);
      setSendNote('');
      setMsgError('');
      setMsgIncomplete(false);
      setChatSettingsOpen(false);
      setChatSettings(null);
      setChatSettingsError('');
      setSettingsTab('settings');
      setMediaOpen(false);
      setMessages([]);
      setReactions({});
      setPinned([]);
      setPinnedOpen(false);
      setArchivedDeleted([]);
      setInChatResults(null);
      setInChatError('');
      setInChatQuery('');
      setInChatFilter('all');
      setHighlightId(targetMessageId && targetMessageId > 0 ? targetMessageId : null);
      setForwardTarget(null);
      setAttachKind('');
      setExternalOpen(false);
      setLiveLocOpen(false);
      transcribeReqRef.current += 1;
      setTranscribeTarget(null);
      setTranscribeData(null);
      setTranscribeError('');
      setReportTarget(null);
      setReportError('');
      setNotifyEditOpen(false);
      setMultiReactTarget(null);
      setMultiReactResult(null);
      setReactPopoverId(null);
      inlineReqRef.current += 1;
      setInlineOpen(false);
      setInlineData(null);
      setInlineError('');
      setInlineLoading(false);
      setReadDateBusy(null);
      setMediaInfo({});
      mediaInfoReqRef.current = { chatId: '', ids: new Set() };
      setDraft('');
      setDraftLoaded(false);
      setPinBusy(null);
      setBotMenu(null);
      setPasswordTarget(null);
      setPasswordInput('');
      setPasswordError('');
      repliesReqRef.current += 1;
      setRepliesTarget(null);
      setRepliesData(null);
      setRepliesError('');
      setNotify(null);
      setNotifyError('');
      setPeerSettings(null);
      setPeerSettingsError('');
      setBotInfoOpen(false);
      setBotInfo(null);
      setBotInfoError('');
      void loadInfo(chat);
      void loadBotMenu(chat);
      void loadPinned(chat);
      void loadDraft(chat);
      void loadArchiveDeleted(chat);
      if (targetMessageId && targetMessageId > 0) {
        void jumpToMessage(chat, targetMessageId, true);
      } else {
        void loadMessages(chat, 0, false);
      }
    },
    [jumpToMessage, loadArchiveDeleted, loadBotMenu, loadDraft, loadInfo, loadMessages, loadPinned],
  );

  // 其他页面跳转过来：打开指定会话（可同时定位到指定消息）
  useEffect(() => {
    if (!pendingChat) return;
    const chat: Chat = {
      chat_id: String(pendingChat.chat_id || ''),
      title: pendingChat.title || String(pendingChat.chat_id || t('untitledChat')),
      type: pendingChat.type || 'unknown',
      username: pendingChat.username,
    };
    const targetMessageId = pendingChat.message_id && pendingChat.message_id > 0 ? pendingChat.message_id : undefined;
    consumePendingChat();
    if (!chat.chat_id) return;
    selectChat(chat, targetMessageId);
  }, [pendingChat, consumePendingChat, selectChat, t]);

  // 支持深链：/#/chats?chat=<chat_id>&message=<message_id>（title/type/username 可选）
  useEffect(() => {
    const chatId = searchParams.get('chat');
    if (!chatId) return;
    const messageParam = Number(searchParams.get('message') || 0);
    if (currentIdRef.current === chatId && messageParam <= 0) return;
    const chat: Chat = {
      chat_id: chatId,
      title: searchParams.get('title') || chatId,
      type: searchParams.get('type') || 'unknown',
      username: searchParams.get('username') || undefined,
    };
    selectChat(chat, messageParam > 0 ? messageParam : undefined);
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, selectChat]);

  // 消息列表滚动：定位高亮消息；否则新加载滚到底部；加载更早消息保持位置
  useEffect(() => {
    const el = messagesRef.current;
    if (!el) return;
    if (highlightId) {
      const target = el.querySelector(`[data-msg-id="${highlightId}"]`) as HTMLElement | null;
      if (target) {
        const top = target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
        el.scrollTop = Math.max(0, top - el.clientHeight / 2 + target.clientHeight / 2);
        return;
      }
    }
    const restore = restoreScrollRef.current;
    if (restore) {
      restoreScrollRef.current = null;
      el.scrollTop = el.scrollHeight - restore.height + restore.top;
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, [displayMessages, highlightId]);

  // 高亮几秒后自动清除
  useEffect(() => {
    if (highlightId === null) return;
    const timer = window.setTimeout(() => setHighlightId(null), 6000);
    return () => window.clearTimeout(timer);
  }, [highlightId]);

  const runAction = async (cmd: string, labelKey: string, opts?: { danger?: boolean; confirmText?: string; after?: 'remove' }) => {
    if (!current) return;
    const label = t(`actions.${labelKey}`);
    if (opts?.danger) {
      const ok = await confirm({
        title: t('dialog.deleteDialogTitle', { label }),
        message: t('dialog.deleteDialogMessage', { title: current.title, id: current.chat_id }),
        confirmText: opts.confirmText || label,
        danger: true,
      });
      if (!ok) return;
    }
    setActionBusy(cmd);
    const args: Record<string, any> = { chat: current.chat_id };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control(cmd, args, 35);
    setActionBusy('');
    if (!res.ok) {
      toast.error(t('toast.actionFail', { label, error: res.error || 'unknown' }));
      return;
    }
    toast.ok(t('toast.actionOk', { label }));
    if (opts?.after === 'remove') {
      currentIdRef.current = null;
      setCurrent(null);
      setMessages([]);
      setInfo(null);
      setShowInfo(false);
      setMsgError('');
      void loadChats(true, 0);
    } else {
      void loadChats(true, 0);
      void loadInfo(current);
    }
  };

  const loadNotify = useCallback(
    async (chat: Chat) => {
      setNotifyLoading(true);
      setNotifyError('');
      const args: Record<string, any> = { chat: chat.chat_id };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<ChatNotifySettings>('get_chat_notify_settings', args, 15);
      if (currentIdRef.current !== chat.chat_id) return;
      setNotifyLoading(false);
      if (!res.ok) {
        setNotify(null);
        setNotifyError(t('notify.loadFailed', { error: res.error || 'unknown' }));
        return;
      }
      setNotify(res.result || null);
    },
    [activeIndex, t],
  );

  const loadPeerSettings = useCallback(
    async (chat: Chat) => {
      setPeerSettingsLoading(true);
      setPeerSettingsError('');
      const args: Record<string, any> = { chat: chat.chat_id };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<Record<string, any>>('get_peer_settings', args, 15);
      if (currentIdRef.current !== chat.chat_id) return;
      setPeerSettingsLoading(false);
      if (!res.ok) {
        setPeerSettings(null);
        setPeerSettingsError(t('peerSettings.loadFailed', { error: res.error || 'unknown' }));
        return;
      }
      setPeerSettings(res.result || null);
    },
    [activeIndex, t],
  );

  const toggleInfo = async () => {
    if (!current) return;
    const next = !showInfo;
    setShowInfo(next);
    if (next) {
      if (!info) await loadInfo(current);
      void loadNotify(current);
      void loadPeerSettings(current);
    }
  };

  const applyChatSettings = useCallback((result: any) => {
    setChatSettings(result);
    setCsTtl(Number(result?.ttl_period) || 0);
    setCsForward(result?.allows_forwarding !== false);
    setCsSlow(Number(result?.slowmode_seconds) || 0);
    setCsHistory(result?.history_visible !== false);
    setCsJoinToSend(Boolean(result?.join_to_write ?? result?.join_to_send));
    setCsRequestToJoin(Boolean(result?.request_to_join));
    setCsSignatures(Boolean(result?.adds_signature ?? result?.signatures));
    setCsForum(Boolean(result?.is_forum));
    setCsRestrictions(Array.isArray(result?.default_restrictions) ? result.default_restrictions.map(String) : []);
  }, []);

  const loadChatSettings = useCallback(
    async (chat: Chat, fetch = false) => {
      setChatSettingsLoading(true);
      setChatSettingsError('');
      const args: Record<string, any> = { chat: chat.chat_id };
      if (fetch) args.fetch = true;
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control('get_chat_settings', args, 30);
      if (currentIdRef.current !== chat.chat_id) return;
      setChatSettingsLoading(false);
      if (!res.ok) {
        setChatSettingsError(t('chatSettings.loadFailed', { error: res.error || 'unknown' }));
        setChatSettings(null);
        return;
      }
      applyChatSettings(res.result || {});
    },
    [activeIndex, applyChatSettings, t],
  );

  const openChatSettings = () => {
    if (!current) return;
    setChatSettingsOpen(true);
    setChatSettings(null);
    setChatSettingsError('');
    void loadChatSettings(current, false);
  };

  const saveChatSettings = async () => {
    if (!current || !chatSettings) return;
    const changes: Record<string, any> = {};
    const fields: string[] = [];
    if (csTtl !== (Number(chatSettings.ttl_period) || 0)) {
      changes.ttl_period = csTtl;
      fields.push(t('chatSettings.ttl'));
    }
    if (csForward !== (chatSettings.allows_forwarding !== false)) {
      changes.allows_forwarding = csForward;
      fields.push(t('chatSettings.allowsForwarding'));
    }
    const isSuper = Boolean(chatSettings.is_megagroup || chatSettings.is_broadcast);
    if (isSuper) {
      if (csSlow !== (Number(chatSettings.slowmode_seconds) || 0)) {
        changes.slow_mode_seconds = csSlow;
        fields.push(t('chatSettings.slowMode'));
      }
      if (csHistory !== (chatSettings.history_visible !== false)) {
        changes.history_visible = csHistory;
        fields.push(t('chatSettings.historyVisible'));
      }
      if (csJoinToSend !== Boolean(chatSettings.join_to_write ?? chatSettings.join_to_send)) {
        changes.join_to_send = csJoinToSend;
        fields.push(t('chatSettings.joinToSend'));
      }
      if (csRequestToJoin !== Boolean(chatSettings.request_to_join)) {
        changes.request_to_join = csRequestToJoin;
        fields.push(t('chatSettings.requestToJoin'));
      }
      if (chatSettings.is_broadcast && csSignatures !== Boolean(chatSettings.adds_signature ?? chatSettings.signatures)) {
        changes.signatures = csSignatures;
        fields.push(t('chatSettings.signatures'));
      }
      if (chatSettings.is_megagroup && !chatSettings.is_broadcast && csForum !== Boolean(chatSettings.is_forum)) {
        changes.forum = csForum;
        fields.push(t('chatSettings.forum'));
      }
    }
    const prevRestrictions = (Array.isArray(chatSettings.default_restrictions) ? chatSettings.default_restrictions : [])
      .map(String)
      .sort();
    const nextRestrictions = [...csRestrictions].sort();
    if (JSON.stringify(prevRestrictions) !== JSON.stringify(nextRestrictions)) {
      changes.default_restrictions = [...csRestrictions];
      fields.push(t('chatSettings.restrictions'));
    }
    if (!Object.keys(changes).length) {
      antdMessage.info(t('chatSettings.noChanges'));
      return;
    }
    const ok = await confirm({
      title: t('chatSettings.confirmTitle'),
      message: t('chatSettings.confirmMessage', {
        title: current.title || current.chat_id,
        fields: fields.join(t('chatSettings.fieldsSeparator')),
      }),
    });
    if (!ok) return;
    setChatSettingsSaving(true);
    setChatSettingsError('');
    const args: Record<string, any> = { chat: current.chat_id, ...changes };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control('update_chat_settings', args, 45);
    setChatSettingsSaving(false);
    if (!res.ok) {
      const error = res.error || 'unknown';
      setChatSettingsError(t('chatSettings.saveFailed', { error }));
      antdMessage.error(t('chatSettings.saveFailed', { error }));
      return;
    }
    antdMessage.success(t('chatSettings.saved'));
    const chat = current;
    void loadChatSettings(chat, false);
    void loadInfo(chat);
    void loadChats(true, 0);
  };

  const switchRow = (label: string, hint: string, checked: boolean, onChange: (value: boolean) => void) => (
    <Flex justify="space-between" align="center" gap={12}>
      <div>
        <Typography.Text>{label}</Typography.Text>
        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
          {hint}
        </Typography.Text>
      </div>
      <Switch checked={checked} onChange={onChange} />
    </Flex>
  );

  const sendMessage = async () => {
    if (!current || sending) return;
    if (!draft.trim()) {
      toast.warn(t('toast.enterText'));
      return;
    }
    const args: Record<string, any> = { chat: current.chat_id, text: draft };
    if (activeIndex !== null) args.account_index = activeIndex;
    if (parseMode) args.parse_mode = parseMode;
    if (silent) args.silent = true;
    if (replyTo) args.reply_to_id = replyTo.message_id;
    if (scheduleAt) {
      const ts = Math.floor(scheduleAt.valueOf() / 1000);
      if (!ts || Number.isNaN(ts)) {
        toast.error(t('toast.scheduleInvalid'));
        return;
      }
      if (ts <= Math.floor(Date.now() / 1000)) {
        toast.error(t('toast.scheduleFuture'));
        return;
      }
      args.schedule_date = ts;
    }
    setSending(true);
    setSendNote('');
    const res = await mcpCall<any>('send_message', args, 30);
    setSending(false);
    if (!res.ok) {
      const error = res.error || res.text || 'unknown';
      setSendNote(t('toast.sendFailed', { error }));
      toast.error(t('toast.sendFailed', { error }));
      return;
    }
    const sc = res.structuredContent || {};
    if (sc.scheduled) toast.ok(t('toast.scheduled', { time: fmtTime(sc.schedule_date) }));
    else if (sc.queued) toast.warn(t('toast.queued'));
    else toast.ok(t('toast.sent'));
    setDraft('');
    setDraftLoaded(false);
    setReplyTo(null);
    setScheduleAt(null);
    setSendNote('');
    const chat = current;
    window.setTimeout(() => {
      if (currentIdRef.current === chat.chat_id) void loadMessages(chat, 0, false);
      void loadChats(true, 0);
    }, 350);
  };

  const confirmDeleteMessage = async () => {
    if (!current || !deleteTarget) return;
    setDeleteBusy(true);
    const args: Record<string, any> = { chat: current.chat_id, message_id: deleteTarget.message_id, revoke: deleteRevoke };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await mcpCall('delete_message', args, 40);
    setDeleteBusy(false);
    if (!res.ok) {
      antdMessage.error(t('toast.deleteFailed', { error: res.error || res.text || 'unknown' }));
      return;
    }
    antdMessage.success(deleteRevoke ? t('toast.deleted') : t('toast.deletedLocal'));
    setDeleteTarget(null);
    const chat = current;
    void loadMessages(chat, 0, false);
    void loadChats(true, 0);
  };

  const openEditMessage = (msg: Message) => {
    setEditTarget(msg);
    setEditText(msg.text || '');
  };

  const submitEditMessage = async () => {
    if (!current || !editTarget) return;
    if (!editText.trim()) {
      antdMessage.warning(t('toast.editEmpty'));
      return;
    }
    setEditBusy(true);
    const args: Record<string, any> = { chat: current.chat_id, message_id: editTarget.message_id, text: editText };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await mcpCall('edit_message', args, 40);
    setEditBusy(false);
    if (!res.ok) {
      antdMessage.error(t('toast.editFailed', { error: res.error || res.text || 'unknown' }));
      return;
    }
    antdMessage.success(t('toast.edited'));
    setEditTarget(null);
    const chat = current;
    void loadMessages(chat, 0, false);
    void loadChats(true, 0);
  };

  const toggleReaction = async (msg: Message, emoji: string) => {
    if (!current || !emoji) return;
    const existing = reactions[msg.message_id] || [];
    const mine = existing.some((item) => item.emoji === emoji && item.my);
    const cmd = mine ? 'remove_reaction' : 'send_reaction';
    const args: Record<string, any> = { chat: current.chat_id, message_id: msg.message_id, emoji };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<{ changed?: boolean }>(cmd, args, 15);
    if (!res.ok) {
      toast.error(t('toast.reactFailed', { error: res.error || 'unknown' }));
      return;
    }
    // 先乐观更新本地回应状态，稍后再以控制通道返回为准
    setReactions((prev) => {
      const list = [...(prev[msg.message_id] || [])];
      const index = list.findIndex((item) => item.emoji === emoji);
      if (mine) {
        if (index >= 0) {
          const item = { ...list[index], my: false, count: list[index].count - 1 };
          if (item.count <= 0) list.splice(index, 1);
          else list[index] = item;
        }
      } else if (index >= 0) {
        list[index] = { ...list[index], my: true, count: list[index].count + 1 };
      } else {
        list.push({ emoji, count: 1, my: true });
      }
      const next = { ...prev };
      if (list.length) next[msg.message_id] = list;
      else delete next[msg.message_id];
      return next;
    });
    const chat = current;
    window.setTimeout(() => {
      if (currentIdRef.current === chat.chat_id) void refreshReaction(chat, msg.message_id);
    }, 700);
  };

  const pinMessage = async (msg: Message) => {
    if (!current) return;
    const isPinned = pinned.some((item) => item.message_id === msg.message_id);
    const cmd = isPinned ? 'unpin_message' : 'pin_message';
    setPinBusy(msg.message_id);
    const args: Record<string, any> = { chat: current.chat_id, message_id: msg.message_id };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control(cmd, args, 20);
    setPinBusy(null);
    if (!res.ok) {
      toast.error(t('toast.pinFailed', { error: res.error || 'unknown' }));
      return;
    }
    toast.ok(isPinned ? t('toast.unpinned') : t('toast.pinned'));
    void loadPinned(current);
  };

  const openForward = async (msg: Message) => {
    setForwardTarget(msg);
    setForwardChat('');
    setForwardSilent(false);
    if (forwardChats.length === 0) {
      setForwardChatsLoading(true);
      const args: Record<string, any> = { limit: 100, type: 'all' };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<{ chats?: Chat[] }>('list_chats', args);
      setForwardChatsLoading(false);
      if (res.ok) setForwardChats(res.result?.chats || []);
    }
  };

  const submitForward = async () => {
    if (!current || !forwardTarget) return;
    if (!forwardChat) {
      antdMessage.warning(t('forward.targetRequired'));
      return;
    }
    setForwardBusy(true);
    const args: Record<string, any> = {
      from_chat: current.chat_id,
      message_id: forwardTarget.message_id,
      to_chat: forwardChat,
    };
    if (forwardSilent) args.silent = true;
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await mcpCall<any>('forward_message', args, 30);
    setForwardBusy(false);
    if (!res.ok) {
      antdMessage.error(t('toast.forwardFailed', { error: res.error || res.text || 'unknown' }));
      return;
    }
    const sc = res.structuredContent || {};
    if (sc.forwarded === false && sc.queued) toast.warn(t('toast.queued'));
    else antdMessage.success(t('toast.forwarded'));
    setForwardTarget(null);
    void loadChats(true, 0);
  };

  const openAttach = (kind: 'photo' | 'document') => {
    setAttachKind(kind);
    setAttachPath('');
    setAttachCaption('');
    setAttachSpoiler(false);
  };

  const submitAttach = async () => {
    if (!current || !attachKind) return;
    const path = attachPath.trim();
    if (!path) {
      antdMessage.warning(t('attach.pathRequired'));
      return;
    }
    const args: Record<string, any> = { chat: current.chat_id, file_path: path };
    if (attachCaption.trim()) args.caption = attachCaption.trim();
    if (attachSpoiler) args.spoiler = true;
    if (replyTo) args.reply_to_id = replyTo.message_id;
    if (silent) args.silent = true;
    if (scheduleAt) {
      const ts = Math.floor(scheduleAt.valueOf() / 1000);
      if (!ts || Number.isNaN(ts)) {
        toast.error(t('toast.scheduleInvalid'));
        return;
      }
      if (ts <= Math.floor(Date.now() / 1000)) {
        toast.error(t('toast.scheduleFuture'));
        return;
      }
      args.schedule_date = ts;
    }
    if (activeIndex !== null) args.account_index = activeIndex;
    setAttachBusy(true);
    const res = await mcpCall<any>(attachKind === 'photo' ? 'send_photo' : 'send_document', args, 70);
    setAttachBusy(false);
    if (!res.ok) {
      const error = res.error || res.text || 'unknown';
      antdMessage.error(t('toast.attachFailed', { error }));
      return;
    }
    const sc = res.structuredContent || {};
    if (sc.scheduled) toast.ok(t('toast.scheduled', { time: fmtTime(sc.schedule_date) }));
    else if (sc.queued) toast.warn(t('toast.queued'));
    else antdMessage.success(t('toast.attached'));
    setAttachKind('');
    setReplyTo(null);
    setScheduleAt(null);
    const chat = current;
    window.setTimeout(() => {
      if (currentIdRef.current === chat.chat_id) void loadMessages(chat, 0, false);
      void loadChats(true, 0);
    }, 450);
  };

  const openExternalMedia = () => {
    setExternalKind('photo');
    setExternalUrl('');
    setExternalCaption('');
    setExternalSpoiler(false);
    setExternalOpen(true);
  };

  const submitExternalMedia = async () => {
    if (!current) return;
    const url = externalUrl.trim();
    if (!url) {
      antdMessage.warning(t('externalMedia.urlRequired'));
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      antdMessage.warning(t('externalMedia.urlInvalid'));
      return;
    }
    const args: Record<string, any> = { chat: current.chat_id, url, kind: externalKind };
    if (externalCaption.trim()) args.caption = externalCaption.trim();
    if (externalSpoiler) args.spoiler = true;
    if (replyTo) args.reply_to_id = replyTo.message_id;
    if (silent) args.silent = true;
    if (scheduleAt) {
      const ts = Math.floor(scheduleAt.valueOf() / 1000);
      if (!ts || Number.isNaN(ts)) {
        toast.error(t('toast.scheduleInvalid'));
        return;
      }
      if (ts <= Math.floor(Date.now() / 1000)) {
        toast.error(t('toast.scheduleFuture'));
        return;
      }
      args.schedule_date = ts;
    }
    if (activeIndex !== null) args.account_index = activeIndex;
    setExternalBusy(true);
    const res = await mcpCall<any>('send_external_media', args, 70);
    setExternalBusy(false);
    if (!res.ok || res.isError) {
      const error = res.error || res.structuredContent?.error || res.text || t('common:common.unknownError');
      antdMessage.error(t('externalMedia.failed', { error }));
      return;
    }
    const sc = res.structuredContent || {};
    if (sc.scheduled) toast.ok(t('toast.scheduled', { time: fmtTime(sc.schedule_date) }));
    else if (sc.queued || sc.sent === false) toast.warn(t('toast.queued'));
    else antdMessage.success(t('externalMedia.sent'));
    setExternalOpen(false);
    setReplyTo(null);
    setScheduleAt(null);
    const chat = current;
    window.setTimeout(() => {
      if (currentIdRef.current === chat.chat_id) void loadMessages(chat, 0, false);
      void loadChats(true, 0);
    }, 450);
  };

  const openLiveLocation = () => {
    setLiveLat(null);
    setLiveLng(null);
    setLivePeriod(900);
    setLiveHeading(null);
    setLiveRadius(null);
    setLiveLocOpen(true);
  };

  const submitLiveLocation = async () => {
    if (!current) return;
    if (liveLat === null || liveLng === null || Number.isNaN(liveLat) || Number.isNaN(liveLng)) {
      antdMessage.warning(t('liveLocation.coordsRequired'));
      return;
    }
    if (livePeriod === null || Number.isNaN(livePeriod) || livePeriod < 60 || livePeriod > 86400) {
      antdMessage.warning(t('liveLocation.periodInvalid'));
      return;
    }
    const args: Record<string, any> = {
      chat: current.chat_id,
      latitude: liveLat,
      longitude: liveLng,
      period: livePeriod,
    };
    if (liveHeading !== null && !Number.isNaN(liveHeading)) args.heading = liveHeading;
    if (liveRadius !== null && !Number.isNaN(liveRadius)) args.proximity_notification_radius = liveRadius;
    if (replyTo) args.reply_to_id = replyTo.message_id;
    if (silent) args.silent = true;
    if (scheduleAt) {
      const ts = Math.floor(scheduleAt.valueOf() / 1000);
      if (!ts || Number.isNaN(ts)) {
        toast.error(t('toast.scheduleInvalid'));
        return;
      }
      if (ts <= Math.floor(Date.now() / 1000)) {
        toast.error(t('toast.scheduleFuture'));
        return;
      }
      args.schedule_date = ts;
    }
    if (activeIndex !== null) args.account_index = activeIndex;
    setLiveLocBusy(true);
    const res = await mcpCall<any>('send_live_location', args, 40);
    setLiveLocBusy(false);
    if (!res.ok || res.isError) {
      const error = res.error || res.structuredContent?.error || res.text || t('common:common.unknownError');
      antdMessage.error(t('liveLocation.failed', { error }));
      return;
    }
    const sc = res.structuredContent || {};
    if (sc.scheduled) toast.ok(t('toast.scheduled', { time: fmtTime(sc.schedule_date) }));
    else if (sc.queued || sc.sent === false) toast.warn(t('liveLocation.queued'));
    else toast.ok(sc.message_id ? t('liveLocation.sent', { id: sc.message_id }) : t('liveLocation.sentNoId'));
    setLiveLocOpen(false);
    setReplyTo(null);
    setScheduleAt(null);
    const chat = current;
    window.setTimeout(() => {
      if (currentIdRef.current === chat.chat_id) void loadMessages(chat, 0, false);
      void loadChats(true, 0);
    }, 450);
  };

  const stopLiveLocation = async (msg: Message) => {
    if (!current) return;
    const ok = await confirm({
      title: t('liveLocation.stopConfirmTitle'),
      message: t('liveLocation.stopConfirmMessage', { id: msg.message_id }),
      confirmText: t('liveLocation.stopOk'),
      danger: true,
    });
    if (!ok) return;
    const args: Record<string, any> = { chat: current.chat_id, message_id: msg.message_id };
    if (activeIndex !== null) args.account_index = activeIndex;
    setStopLocBusy(msg.message_id);
    const res = await mcpCall<any>('stop_live_location', args, 25);
    setStopLocBusy(null);
    if (!res.ok || res.isError) {
      const error = res.error || res.structuredContent?.error || res.text || t('common:common.unknownError');
      toast.error(t('liveLocation.stopFailed', { error }));
      return;
    }
    toast.ok(t('liveLocation.stopped'));
    const chat = current;
    if (currentIdRef.current === chat.chat_id) void loadMessages(chat, 0, false);
  };

  const fetchTranscribe = async (chat: Chat, msg: Message, reqId: number) => {
    setTranscribeLoading(true);
    setTranscribeError('');
    const args: Record<string, any> = { chat: chat.chat_id, message_id: msg.message_id };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await mcpCall<any>('transcribe_voice', args, 25);
    if (transcribeReqRef.current !== reqId) return;
    setTranscribeLoading(false);
    if (!res.ok || res.isError) {
      setTranscribeData(null);
      const error = res.error || res.structuredContent?.error || res.text || t('common:common.unknownError');
      setTranscribeError(t('transcribe.failed', { error }));
      return;
    }
    setTranscribeData(res.structuredContent || {});
  };

  const openTranscribe = async (msg: Message) => {
    if (!current) return;
    const chat = current;
    const reqId = ++transcribeReqRef.current;
    setTranscribeTarget(msg);
    setTranscribeData(null);
    setTranscribeError('');
    setTranscribeLoading(true);
    let type = mediaInfo[msg.message_id]?.type;
    if (!type) {
      const infoArgs: Record<string, any> = { chat: chat.chat_id, message_id: msg.message_id };
      if (activeIndex !== null) infoArgs.account_index = activeIndex;
      const infoRes = await control<Record<string, any>>('get_media_info', infoArgs, 10);
      if (transcribeReqRef.current !== reqId) return;
      type = infoRes.ok ? infoRes.result?.media?.type : undefined;
      if (type && infoRes.result?.media) {
        const media = infoRes.result.media;
        setMediaInfo((prev) => ({ ...prev, [msg.message_id]: media }));
      }
    }
    if (type && type !== 'voice' && type !== 'video_note') {
      transcribeReqRef.current += 1;
      setTranscribeLoading(false);
      setTranscribeTarget(null);
      toast.warn(t('transcribe.notVoice'));
      return;
    }
    await fetchTranscribe(chat, msg, reqId);
  };

  const retryTranscribe = () => {
    if (!current || !transcribeTarget) return;
    const reqId = ++transcribeReqRef.current;
    void fetchTranscribe(current, transcribeTarget, reqId);
  };

  const closeTranscribe = () => {
    transcribeReqRef.current += 1;
    setTranscribeTarget(null);
    setTranscribeData(null);
    setTranscribeError('');
    setTranscribeLoading(false);
  };

  const runReport = async (msg: Message, extra: Record<string, any>) => {
    if (!current) return;
    setReportBusy(true);
    setReportError('');
    const args: Record<string, any> = { chat: current.chat_id, message_ids: [msg.message_id], ...extra };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await mcpCall<any>('report_messages', args, 20);
    setReportBusy(false);
    if (!res.ok || res.isError) {
      const error = res.error || res.structuredContent?.error || res.text || t('common:common.unknownError');
      setReportError(t('report.failed', { error }));
      return;
    }
    const data = res.structuredContent || {};
    if (data.result === 'choose_option') {
      setReportTitle(data.title || '');
      setReportOptions(Array.isArray(data.options) ? data.options : []);
      setReportOption('');
      setReportStep('options');
    } else if (data.result === 'add_comment') {
      setReportOption(data.option || '');
      setReportCommentOptional(data.optional !== false);
      setReportStep('comment');
    } else {
      setReportStep('done');
      if (data.result === 'reported') toast.ok(t('report.reported'));
    }
  };

  const openReport = (msg: Message) => {
    setReportTarget(msg);
    setReportStep('options');
    setReportTitle('');
    setReportOptions([]);
    setReportOption('');
    setReportComment('');
    setReportCommentOptional(true);
    setReportError('');
    void runReport(msg, {});
  };

  const submitReportOption = () => {
    if (!reportTarget) return;
    if (!reportOption) {
      antdMessage.warning(t('report.optionsRequired'));
      return;
    }
    void runReport(reportTarget, { option: reportOption });
  };

  const submitReportComment = async () => {
    if (!reportTarget || !current) return;
    const comment = reportComment.trim();
    if (!reportCommentOptional && !comment) {
      antdMessage.warning(t('report.commentRequired'));
      return;
    }
    const ok = await confirm({
      title: t('report.confirmTitle'),
      message: t('report.confirmMessage', { id: reportTarget.message_id }),
      confirmText: t('report.submit'),
      danger: true,
    });
    if (!ok) return;
    const extra: Record<string, any> = { option: reportOption };
    if (comment) extra.comment = comment;
    await runReport(reportTarget, extra);
  };

  const reportSpamChat = async () => {
    if (!current) return;
    const ok = await confirm({
      title: t('reportSpam.confirmTitle'),
      message: t('reportSpam.confirmMessage', { title: current.title || current.chat_id, id: current.chat_id }),
      confirmText: t('reportSpam.ok'),
      danger: true,
    });
    if (!ok) return;
    setReportSpamBusy(true);
    const args: Record<string, any> = { chat: current.chat_id };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await mcpCall<any>('report_spam', args, 20);
    setReportSpamBusy(false);
    if (!res.ok || res.isError) {
      const error = res.error || res.structuredContent?.error || res.text || t('common:common.unknownError');
      toast.error(t('reportSpam.failed', { error }));
      return;
    }
    const sc = res.structuredContent || {};
    if (sc.reported === false) toast.warn(t('reportSpam.notReported'));
    else toast.ok(t('reportSpam.okToast'));
  };

  const soundKind = (sound: any): 'default' | 'none' => {
    const type = typeof sound === 'string' ? sound : sound?.type;
    return type === 'none' ? 'none' : 'default';
  };

  const openNotifyEdit = () => {
    if (!notify) return;
    setNotifyShowPreviews(notify.show_previews !== false);
    setNotifySilent(!!notify.silent);
    const forever = !!notify.muted && (!!notify.muted_forever || !notify.mute_until);
    setNotifyMuteForever(forever);
    setNotifyMuteUntil(!forever && notify.muted && notify.mute_until ? dayjs.unix(notify.mute_until) : null);
    setNotifySound(soundKind(notify.sound));
    setNotifyStoriesMuted(!!notify.stories_muted);
    setNotifyStoriesHideSender(!!notify.stories_hide_sender);
    setNotifyStoriesSound(soundKind(notify.stories_sound));
    setNotifyEditOpen(true);
  };

  const submitNotifyEdit = async () => {
    if (!current) return;
    const args: Record<string, any> = {
      chat: current.chat_id,
      show_previews: notifyShowPreviews,
      silent: notifySilent,
      sound: notifySound,
      stories_muted: notifyStoriesMuted,
      stories_hide_sender: notifyStoriesHideSender,
      stories_sound: notifyStoriesSound,
    };
    if (notifyMuteForever) {
      args.mute_until = 2147483647;
    } else if (notifyMuteUntil) {
      const ts = Math.floor(notifyMuteUntil.valueOf() / 1000);
      if (!ts || Number.isNaN(ts)) {
        antdMessage.warning(t('notify.muteInvalid'));
        return;
      }
      if (ts <= Math.floor(Date.now() / 1000)) {
        antdMessage.warning(t('notify.muteFuture'));
        return;
      }
      args.mute_until = ts;
    } else {
      args.mute_until = 0;
    }
    if (activeIndex !== null) args.account_index = activeIndex;
    setNotifySaving(true);
    const res = await mcpCall<any>('set_chat_notify_settings', args, 20);
    setNotifySaving(false);
    if (!res.ok || res.isError) {
      const error = res.error || res.structuredContent?.error || res.text || t('common:common.unknownError');
      toast.error(t('notify.saveFailed', { error }));
      return;
    }
    const sc = res.structuredContent || {};
    if (sc.state_refresh_error) toast.warn(t('notify.savedRefreshError', { error: sc.state_refresh_error }));
    else toast.ok(t('notify.saved'));
    setNotifyEditOpen(false);
    const chat = current;
    void loadNotify(chat);
  };

  const openMultiReact = (msg: Message) => {
    const mine = (reactions[msg.message_id] || [])
      .filter((item) => item.my && item.emoji)
      .map((item) => item.emoji as string);
    setReactPopoverId(null);
    setMultiReactTarget(msg);
    setMultiReactEmojis(mine);
    setMultiReactResult(null);
  };

  const submitMultiReact = async () => {
    if (!current || !multiReactTarget) return;
    if (!multiReactEmojis.length) {
      antdMessage.warning(t('reactions.multiRequired'));
      return;
    }
    const args: Record<string, any> = {
      chat: current.chat_id,
      message_id: multiReactTarget.message_id,
      emojis: multiReactEmojis,
    };
    if (activeIndex !== null) args.account_index = activeIndex;
    setMultiReactBusy(true);
    const res = await mcpCall<any>('send_reaction', args, 15);
    setMultiReactBusy(false);
    if (!res.ok || res.isError) {
      const error = res.error || res.structuredContent?.error || res.text || t('common:common.unknownError');
      toast.error(t('toast.reactFailed', { error }));
      return;
    }
    const sc = res.structuredContent || {};
    setMultiReactResult(sc);
    const chosen: string[] = Array.isArray(sc.chosen) ? sc.chosen : [];
    toast.ok(t('reactions.multiSent', { chosen: chosen.join(' ') || '—' }));
    const chat = current;
    const msgId = multiReactTarget.message_id;
    void refreshReaction(chat, msgId);
  };

  const openInlineBot = () => {
    inlineReqRef.current += 1;
    setInlineError('');
    setInlineData(null);
    setInlineHideVia(false);
    setInlineLoading(false);
    setInlineSendBusy('');
    setInlineOpen(true);
  };

  const normalizeInlineBot = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (/^\d+$/.test(trimmed)) return trimmed;
    return '@' + trimmed.replace(/^@+/, '');
  };

  const runInlineSearch = async (offset?: string) => {
    const bot = normalizeInlineBot(inlineBot);
    if (!bot) {
      setInlineError(t('inlineBot.botRequired'));
      return;
    }
    const reqId = ++inlineReqRef.current;
    setInlineLoading(true);
    setInlineError('');
    const args: Record<string, any> = { bot, query: inlineQuery };
    if (offset) args.offset = offset;
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await mcpCall<any>('get_inline_bot_results', args, 30);
    if (inlineReqRef.current !== reqId) return;
    setInlineLoading(false);
    if (!res.ok || res.isError) {
      const error = res.error || res.structuredContent?.error || res.text || t('common:common.unknownError');
      setInlineError(t('inlineBot.failed', { error }));
      if (!offset) setInlineData(null);
      return;
    }
    const sc = res.structuredContent || {};
    if (offset) {
      setInlineData((prev) => ({
        ...sc,
        results: [...(prev?.results || []), ...(Array.isArray(sc.results) ? sc.results : [])],
      }));
    } else {
      setInlineData(sc);
    }
  };

  const sendInlineResult = async (result: Record<string, any>) => {
    if (!current || !inlineData || !result?.id) return;
    const args: Record<string, any> = {
      chat: current.chat_id,
      query_id: inlineData.query_id,
      result_id: result.id,
    };
    if (inlineHideVia) args.hide_via = true;
    if (replyTo) args.reply_to_id = replyTo.message_id;
    if (silent) args.silent = true;
    if (scheduleAt) {
      const ts = Math.floor(scheduleAt.valueOf() / 1000);
      if (!ts || Number.isNaN(ts)) {
        toast.error(t('toast.scheduleInvalid'));
        return;
      }
      if (ts <= Math.floor(Date.now() / 1000)) {
        toast.error(t('toast.scheduleFuture'));
        return;
      }
      args.schedule_date = ts;
    }
    if (activeIndex !== null) args.account_index = activeIndex;
    setInlineSendBusy(String(result.id));
    const res = await mcpCall<any>('send_inline_bot_result', args, 40);
    setInlineSendBusy('');
    if (!res.ok || res.isError) {
      const error = res.error || res.structuredContent?.error || res.text || t('common:common.unknownError');
      antdMessage.error(t('inlineBot.sendFailed', { error }));
      return;
    }
    const sc = res.structuredContent || {};
    if (sc.scheduled) toast.ok(t('toast.scheduled', { time: fmtTime(sc.schedule_date) }));
    else if (sc.queued || sc.sent === false) toast.warn(t('toast.queued'));
    else toast.ok(sc.message_id ? t('inlineBot.sent', { id: sc.message_id }) : t('inlineBot.sentNoId'));
    setInlineOpen(false);
    setReplyTo(null);
    setScheduleAt(null);
    const chat = current;
    window.setTimeout(() => {
      if (currentIdRef.current === chat.chat_id) void loadMessages(chat, 0, false);
      void loadChats(true, 0);
    }, 450);
  };

  const showReadDate = async (msg: Message) => {
    if (!current) return;
    const args: Record<string, any> = { chat: current.chat_id, message_id: msg.message_id };
    if (activeIndex !== null) args.account_index = activeIndex;
    setReadDateBusy(msg.message_id);
    const res = await mcpCall<any>('get_outbox_read_date', args, 15);
    setReadDateBusy(null);
    if (!res.ok || res.isError) {
      const error = res.error || res.structuredContent?.error || res.text || t('common:common.unknownError');
      toast.error(t('messages.readDateFailed', { error }));
      return;
    }
    const date = res.structuredContent?.date;
    toast.ok(
      date
        ? t('messages.readDateValue', { id: msg.message_id, time: fmtTime(date) })
        : t('messages.readDateUnknown', { id: msg.message_id }),
    );
  };

  const saveDraft = async () => {
    if (!current) return;
    const args: Record<string, any> = { chat: current.chat_id };
    if (activeIndex !== null) args.account_index = activeIndex;
    if (!draft.trim()) {
      if (!draftLoaded) {
        antdMessage.info(t('draft.nothing'));
        return;
      }
      const ok = await confirm({
        title: t('draft.clearConfirmTitle'),
        message: t('draft.clearConfirmMessage'),
        danger: true,
      });
      if (!ok) return;
      setDraftSaving(true);
      const res = await control('clear_draft', args, 25);
      setDraftSaving(false);
      if (!res.ok) {
        antdMessage.error(t('toast.draftFailed', { error: res.error || 'unknown' }));
        return;
      }
      setDraftLoaded(false);
      antdMessage.success(t('toast.draftCleared'));
      return;
    }
    if (replyTo) args.reply_to_id = replyTo.message_id;
    args.text = draft;
    setDraftSaving(true);
    const res = await control('set_draft', args, 25);
    setDraftSaving(false);
    if (!res.ok) {
      antdMessage.error(t('toast.draftFailed', { error: res.error || 'unknown' }));
      return;
    }
    setDraftLoaded(true);
    antdMessage.success(t('toast.draftSaved'));
  };

  const searchInChat = async (value?: string) => {
    if (!current) return;
    const q = (value ?? inChatQuery).trim();
    if (!q && inChatFilter === 'all') {
      antdMessage.warning(t('inChat.queryRequired'));
      return;
    }
    setInChatSearching(true);
    setInChatError('');
    const args: Record<string, any> = { chat: current.chat_id, query: q, filter: inChatFilter, limit: 20 };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<{ messages?: Message[]; total?: number; count?: number }>('search_messages', args, 25);
    if (currentIdRef.current !== current.chat_id) return;
    setInChatSearching(false);
    if (!res.ok) {
      setInChatError(t('inChat.failed', { error: res.error || 'unknown' }));
      setInChatResults(null);
      return;
    }
    setInChatResults(res.result?.messages || []);
    setInChatTotal(res.result?.total ?? res.result?.count ?? 0);
  };

  const clearInChatSearch = () => {
    setInChatResults(null);
    setInChatError('');
    setInChatQuery('');
    setInChatFilter('all');
  };

  const onComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void sendMessage();
    }
  };

  const applyQuickReply = (text: string) => {
    setDraft((prev) => {
      if (!prev.trim()) return text;
      return prev.endsWith('\n') ? `${prev}${text}` : `${prev}\n${text}`;
    });
    setQuickOpen(false);
    toast.ok(t('quickReplies.picked'));
    window.setTimeout(() => composerRef.current?.focus(), 80);
  };

  const finishBotClick = (msg: Message, button: MessageButton, result: ClickBotButtonResult) => {
    const answer = result.answer;
    if (answer?.text) toast.ok(t('messages.buttons.answer', { text: answer.text }));
    else toast.ok(t('messages.buttons.clicked', { text: button.text }));
    if (answer?.url) window.open(answer.url, '_blank', 'noopener,noreferrer');
    if (current && currentIdRef.current === current.chat_id) {
      void loadMessages(current);
      void loadPinned(current);
    }
  };

  const clickBotButton = async (msg: Message, row: number, col: number, button: MessageButton) => {
    if (!current) return;
    const replyKeyboard = msg.reply_markup?.inline === false;
    if (button.type === 'url' && button.url) {
      window.open(button.url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (replyKeyboard && button.type === 'default') {
      setDraft((prev) => {
        if (!prev.trim()) return button.text;
        return prev.endsWith('\n') ? `${prev}${button.text}` : `${prev}\n${button.text}`;
      });
      toast.ok(t('messages.buttons.filled'));
      window.setTimeout(() => composerRef.current?.focus(), 80);
      return;
    }
    if (button.type === 'callback_with_password') {
      setPasswordTarget({ msg, row, col, button });
      setPasswordInput('');
      setPasswordError('');
      return;
    }
    if (button.type !== 'callback') {
      toast.warn(t('messages.buttons.unsupported', { type: button.type }));
      return;
    }
    const ok = await confirm({
      title: t('messages.buttons.clickTitle'),
      message: t('messages.buttons.clickConfirm', { id: msg.message_id, text: button.text }),
      confirmText: t('messages.buttons.clickOk'),
    });
    if (!ok) return;
    const key = `${msg.message_id}:${row}:${col}`;
    setButtonBusy(key);
    try {
      const args: Record<string, any> = { chat: current.chat_id, message_id: msg.message_id, row, column: col };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<ClickBotButtonResult>('click_bot_button', args, 30);
      if (!res.ok) {
        toast.error(t('messages.buttons.clickFailed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      finishBotClick(msg, button, res.result || {});
    } finally {
      setButtonBusy('');
    }
  };

  const submitPasswordClick = async () => {
    if (!current || !passwordTarget) return;
    if (!passwordInput) {
      setPasswordError(t('messages.buttons.passwordRequired'));
      return;
    }
    const { msg, row, col, button } = passwordTarget;
    setPasswordBusy(true);
    setPasswordError('');
    try {
      const args: Record<string, any> = {
        chat: current.chat_id,
        message_id: msg.message_id,
        row,
        column: col,
        password: passwordInput,
      };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = await control<ClickBotButtonResult>('click_bot_button', args, 30);
      if (!res.ok) {
        setPasswordError(t('messages.buttons.passwordFailed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      setPasswordTarget(null);
      setPasswordInput('');
      finishBotClick(msg, button, res.result || {});
    } finally {
      setPasswordBusy(false);
    }
  };

  const fetchReplies = async (msg: Message, beforeId = 0, append = false) => {
    if (!current) return;
    const reqId = ++repliesReqRef.current;
    if (append) setRepliesMore(true);
    else {
      setRepliesLoading(true);
      setRepliesData(null);
    }
    setRepliesError('');
    const args: Record<string, any> = { chat: current.chat_id, message_id: msg.message_id, limit: 20 };
    if (beforeId > 0) args.before_id = beforeId;
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<ReplyThread>('get_message_replies', args, 25);
    if (reqId !== repliesReqRef.current) return;
    setRepliesLoading(false);
    setRepliesMore(false);
    if (!res.ok) {
      setRepliesError(t('replies.loadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const data = res.result || {};
    setRepliesData((prev) => {
      if (!append || !prev) return data;
      const seen = new Set((prev.messages || []).map((item) => item.message_id));
      return {
        ...data,
        messages: [...(prev.messages || []), ...(data.messages || []).filter((item) => !seen.has(item.message_id))],
      };
    });
  };

  const openReplies = (msg: Message) => {
    if (!current) return;
    setRepliesTarget(msg);
    void fetchReplies(msg, 0, false);
  };

  const pickBotMenuCommand = (command: string) => {
    const cmd = command.replace(/^\/+/, '').trim();
    if (!cmd) return;
    setDraft((prev) => {
      const piece = `/${cmd} `;
      if (!prev.trim()) return piece;
      return prev.endsWith('\n') ? `${prev}${piece}` : `${prev}\n${piece}`;
    });
    toast.ok(t('botMenu.picked', { command: cmd }));
    window.setTimeout(() => composerRef.current?.focus(), 80);
  };

  const refreshMessages = () => {
    if (!current) return;
    void loadMessages(current, 0, false);
    void loadPinned(current);
    void loadChats(true, 0);
  };

  const exportChat = async (format: 'md' | 'json') => {
    if (!current || exporting) return;
    setExporting(true);
    try {
      const res = await fetchAndSave(
        chatExportUrl(current.chat_id, format, { accountIndex: activeIndex, limit: 200 }),
        `chat_${current.chat_id}.${format}`,
      );
      if (res.ok) toast.ok(t('export.started'));
      else toast.error(t('export.failed', { error: res.error || t('common:common.unknownError') }));
    } finally {
      setExporting(false);
    }
  };

  const oldestId = messages.length ? messages[messages.length - 1].message_id : 0;

  const messageNodes = useMemo(() => {
    const ordered = [...displayMessages].reverse();
    const nodes: ReactNode[] = [];
    let lastDay = '';
    ordered.forEach((msg) => {
      const day = msg.date ? fmtTime(msg.date).slice(0, 10) : '';
      if (day && day !== lastDay) {
        nodes.push(
          <Divider key={`day-${day}`} plain className="msg-day">
            {day}
          </Divider>,
        );
        lastDay = day;
      }
      const senderName = msg.out ? t('messages.me') : msg.from_name || msg.from_id || t('messages.unknownSender');
      const msgReactions = reactions[msg.message_id] || [];
      const isPinned = pinned.some((item) => item.message_id === msg.message_id);
      const targetClass = highlightId === msg.message_id ? ' target' : '';
      const reactionPalette = (
        <Flex vertical gap={6} style={{ width: 212 }}>
          <Flex wrap gap={4}>
            {QUICK_REACTIONS.map((emoji) => {
              const mine = msgReactions.some((item) => item.emoji === emoji && item.my);
              return (
                <Button
                  key={emoji}
                  size="small"
                  type={mine ? 'primary' : 'default'}
                  className="reaction-pick"
                  onClick={() => void toggleReaction(msg, emoji)}
                >
                  {emoji}
                </Button>
              );
            })}
          </Flex>
          <Button
            size="small"
            type="link"
            style={{ padding: 0, height: 'auto', alignSelf: 'flex-start' }}
            onClick={() => openMultiReact(msg)}
          >
            {t('reactions.multiButton')}
          </Button>
        </Flex>
      );
      const body = (
        <>
          {!msg.is_service && (
            <div className="msg-meta">
              <span className="msg-from">{senderName}</span>
              {msg.from_username && <span>@{msg.from_username}</span>}
              {msg.has_media && (
                <Tag style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '18px' }}>
                  {mediaInfo[msg.message_id]?.type
                    ? t(`messages.mediaTypes.${mediaInfo[msg.message_id]!.type}`, { defaultValue: t('messages.media') })
                    : t('messages.media')}
                </Tag>
              )}
              {msg.grouped_id && <Tag style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '18px' }}>{t('messages.album')}</Tag>}
              {msg.archived && (
                <>
                  <Tag color="orange" style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '18px' }}>
                    {t('messages.archivedTag')}
                  </Tag>
                  <Tag color="red" style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '18px' }}>
                    {t('messages.deletedTag')}
                  </Tag>
                </>
              )}
            </div>
          )}
          <div className="msg-text">{msg.text || (msg.has_media ? t('messages.mediaMessage') : msg.is_service ? t('messages.service') : t('messages.emptyMessage'))}</div>
          {!msg.is_service && !msg.archived && msg.reply_markup && msg.reply_markup.rows?.length > 0 && (
            <div className={`msg-keyboard${msg.reply_markup.inline === false ? ' reply' : ''}`}>
              {msg.reply_markup.rows.map((rowButtons, rowIndex) => (
                <div className="msg-kb-row" key={rowIndex}>
                  {rowButtons.map((button, colIndex) => {
                    const key = `${msg.message_id}:${rowIndex}:${colIndex}`;
                    const replyKeyboard = msg.reply_markup?.inline === false;
                    const isCallback = button.type === 'callback' || button.type === 'callback_with_password';
                    const clickable =
                      isCallback || (button.type === 'url' && !!button.url) || (replyKeyboard && button.type === 'default');
                    const tip =
                      button.type === 'callback'
                        ? t('messages.buttons.callbackHint')
                        : button.type === 'callback_with_password'
                          ? t('messages.buttons.passwordHint')
                          : button.type === 'url'
                            ? button.url || ''
                            : replyKeyboard && button.type === 'default'
                              ? t('messages.buttons.replyHint')
                              : t('messages.buttons.unsupported', { type: button.type });
                    return (
                      <Tooltip key={key} title={tip}>
                        <span className="msg-kb-btn-wrap">
                          <Button
                            size="small"
                            className={`msg-kb-btn${isCallback ? ' callback' : ''}`}
                            icon={
                              button.type === 'url' ? (
                                <ExternalLink size={12} />
                              ) : isCallback ? (
                                <MousePointerClick size={12} />
                              ) : undefined
                            }
                            loading={buttonBusy === key}
                            disabled={!clickable || (buttonBusy !== '' && buttonBusy !== key)}
                            onClick={() => void clickBotButton(msg, rowIndex, colIndex, button)}
                          >
                            {button.text || '…'}
                          </Button>
                        </span>
                      </Tooltip>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
          {!msg.is_service && !msg.archived && msgReactions.length > 0 && (
            <Flex wrap gap={4} className="msg-reactions">
              {msgReactions.map((reaction) => (
                <Tooltip
                  key={reaction.emoji || reaction.custom_emoji_id || 'reaction'}
                  title={reaction.my ? t('reactions.removeHint') : t('reactions.addHint')}
                >
                  <Button
                    size="small"
                    className={`msg-reaction${reaction.my ? ' mine' : ''}`}
                    onClick={() => void toggleReaction(msg, reaction.emoji || '')}
                  >
                    <span>{reaction.emoji || '🙂'}</span>
                    <span className="msg-reaction-count">{reaction.count}</span>
                  </Button>
                </Tooltip>
              ))}
            </Flex>
          )}
          <div className="msg-foot">
            <span>#{msg.message_id}</span>
            <span>{fmtClock(msg.date)}</span>
            {msg.archived ? (
              msg.deleted_at ? <span>{t('messages.deletedAt', { time: fmtTime(msg.deleted_at) })}</span> : null
            ) : !msg.is_service ? (
              <>
                <Popover
                  content={reactionPalette}
                  title={t('reactions.addTitle')}
                  trigger="click"
                  placement="top"
                  open={reactPopoverId === msg.message_id}
                  onOpenChange={(open) => setReactPopoverId(open ? msg.message_id : null)}
                >
                  <Button type="link" size="small" className="msg-action">
                    {t('messages.react')}
                  </Button>
                </Popover>
                <Button type="link" size="small" className="msg-action" onClick={() => setReplyTo(msg)}>
                  {t('messages.reply')}
                </Button>
                <Button type="link" size="small" className="msg-action" onClick={() => openReplies(msg)}>
                  {t('messages.replies')}
                </Button>
                <Button type="link" size="small" className="msg-action" onClick={() => void openForward(msg)}>
                  {t('messages.forward')}
                </Button>
                <Button
                  type="link"
                  size="small"
                  className="msg-action"
                  loading={pinBusy === msg.message_id}
                  onClick={() => void pinMessage(msg)}
                >
                  {isPinned ? t('messages.unpin') : t('messages.pin')}
                </Button>
                {msg.out && msg.text && !msg.has_media && (
                  <Button type="link" size="small" className="msg-action" onClick={() => openEditMessage(msg)}>
                    {t('messages.edit')}
                  </Button>
                )}
                {msg.has_media &&
                  (mediaInfo[msg.message_id]?.type === 'voice' || mediaInfo[msg.message_id]?.type === 'video_note') && (
                    <Button type="link" size="small" className="msg-action" onClick={() => void openTranscribe(msg)}>
                      {t('messages.transcribe')}
                    </Button>
                  )}
                {msg.out && msg.has_media && mediaInfo[msg.message_id]?.type === 'location' && (
                  <Button
                    type="link"
                    size="small"
                    className="msg-action"
                    loading={stopLocBusy === msg.message_id}
                    onClick={() => void stopLiveLocation(msg)}
                  >
                    {t('messages.stopLiveLocation')}
                  </Button>
                )}
                {msg.out && current?.type === 'user' && (
                  <Button
                    type="link"
                    size="small"
                    className="msg-action"
                    loading={readDateBusy === msg.message_id}
                    onClick={() => void showReadDate(msg)}
                  >
                    {t('messages.readDate')}
                  </Button>
                )}
                <Button type="link" size="small" className="msg-action" onClick={() => openReport(msg)}>
                  {t('messages.report')}
                </Button>
                <Button
                  type="link"
                  size="small"
                  className="msg-action"
                  onClick={() => {
                    setDeleteTarget(msg);
                    setDeleteRevoke(true);
                  }}
                >
                  {t('messages.delete')}
                </Button>
              </>
            ) : null}
          </div>
        </>
      );
      if (msg.is_service) {
        nodes.push(
          <div key={msg.message_id} data-msg-id={msg.message_id} className={`msg service${targetClass}`}>
            {body}
          </div>,
        );
        return;
      }
      if (msg.archived) {
        nodes.push(
          <div key={msg.message_id} data-msg-id={msg.message_id} className={`msg-row archived${msg.out ? ' out' : ''}${targetClass}`}>
            <div className={`msg archived${msg.out ? ' out' : ''}`}>{body}</div>
          </div>,
        );
        return;
      }
      const avatarChatId = msg.from_id || (msg.out ? ownId : current?.chat_id) || '';
      const avatarType = current && msg.from_id === current.chat_id ? current.type : 'user';
      nodes.push(
        <div key={msg.message_id} data-msg-id={msg.message_id} className={`msg-row${msg.out ? ' out' : ''}${targetClass}`}>
          {avatarChatId && (
            <ChatAvatar chatId={avatarChatId} title={senderName} type={avatarType} accountIndex={activeIndex} size={28} />
          )}
          <div className={`msg${msg.out ? ' out' : ''}`}>{body}</div>
        </div>,
      );
    });
    return nodes;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayMessages, reactions, pinned, pinBusy, highlightId, t, current, ownId, activeIndex, buttonBusy, mediaInfo, stopLocBusy, reactPopoverId]);

  const infoFields = useMemo(() => {
    if (!info) return [];
    return INFO_FIELDS.filter((key) => {
      const value = info[key];
      return value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && value.length === 0);
    });
  }, [info]);

  const actionButton = (cmd: string, labelKey: string, icon: ReactNode, opts?: { danger?: boolean; confirmText?: string; after?: 'remove' }) => (
    <Button
      size="small"
      danger={opts?.danger}
      icon={icon}
      loading={actionBusy === cmd}
      disabled={actionBusy !== ''}
      onClick={() => void runAction(cmd, labelKey, opts)}
    >
      {t(`actions.${labelKey}`)}
    </Button>
  );

  const currentType = info?.type || current?.type || '';
  const canChatSettings = currentType === 'group' || currentType === 'channel';
  const ttlValues = TTL_OPTIONS.includes(csTtl) ? TTL_OPTIONS : [...TTL_OPTIONS, csTtl].sort((a, b) => a - b);
  const slowValues = SLOWMODE_OPTIONS.includes(csSlow) ? SLOWMODE_OPTIONS : [...SLOWMODE_OPTIONS, csSlow].sort((a, b) => a - b);
  const isSuperChat = Boolean(chatSettings?.is_megagroup || chatSettings?.is_broadcast);
  const adminChanged = () => {
    if (!current) return;
    void loadInfo(current);
    void loadChats(true, 0);
  };

  const formatSound = (sound?: ChatNotifySettings['sound']) => {
    if (!sound) return '—';
    const typeKey = sound.type || 'default';
    const base = t(`notify.soundTypes.${typeKey}`, { defaultValue: typeKey });
    const extra = sound.title || sound.data || (sound.id !== undefined && sound.id !== '' ? String(sound.id) : '');
    return extra ? `${base} (${extra})` : base;
  };

  const renderNotify = () => {
    const yesNo = (value?: boolean) => (value ? t('common:common.yes') : t('common:common.no'));
    const items = notify
      ? [
          { key: 'muted', label: t('notify.muted'), children: notify.muted ? t('notify.mutedYes') : t('notify.mutedNo') },
          ...(notify.muted
            ? [
                {
                  key: 'mute_until',
                  label: t('notify.muteUntil'),
                  children: notify.muted_forever
                    ? t('notify.forever')
                    : notify.mute_until
                      ? fmtTime(notify.mute_until)
                      : t('notify.forever'),
                },
              ]
            : []),
          { key: 'show_previews', label: t('notify.showPreviews'), children: yesNo(notify.show_previews) },
          { key: 'silent', label: t('notify.silent'), children: yesNo(notify.silent) },
          { key: 'sound', label: t('notify.sound'), children: formatSound(notify.sound) },
          ...(notify.stories_muted !== undefined
            ? [{ key: 'stories_muted', label: t('notify.storiesMuted'), children: yesNo(notify.stories_muted) }]
            : []),
          ...(notify.stories_hide_sender !== undefined
            ? [{ key: 'stories_hide_sender', label: t('notify.storiesHideSender'), children: yesNo(notify.stories_hide_sender) }]
            : []),
          ...(notify.stories_sound
            ? [{ key: 'stories_sound', label: t('notify.storiesSound'), children: formatSound(notify.stories_sound) }]
            : []),
        ]
      : [];
    return (
      <Flex vertical gap={8}>
        <Flex align="center" gap={8} wrap>
          <Typography.Text strong>{t('notify.title')}</Typography.Text>
          <Button
            size="small"
            type="link"
            icon={<RefreshCw size={12} />}
            loading={notifyLoading}
            style={{ padding: 0 }}
            onClick={() => current && void loadNotify(current)}
          >
            {t('notify.refresh')}
          </Button>
          <Button size="small" type="link" style={{ padding: 0 }} disabled={!notify} onClick={openNotifyEdit}>
            {t('notify.edit')}
          </Button>
        </Flex>
        {notifyError ? (
          <Alert type="error" showIcon message={notifyError} />
        ) : notifyLoading && !notify ? (
          <Typography.Text type="secondary">
            <Spin size="small" /> {t('notify.loading')}
          </Typography.Text>
        ) : notify ? (
          <Descriptions size="small" bordered column={1} items={items} />
        ) : null}
      </Flex>
    );
  };

  const renderPeerSettings = () => {
    const activeFlags = peerSettings ? PEER_FLAG_KEYS.filter((key) => peerSettings[key] === true) : [];
    const optionalRows = peerSettings
      ? PEER_OPTIONAL_KEYS.filter((key) => {
          const value = peerSettings[key];
          return value !== undefined && value !== null && value !== '';
        }).map((key) => ({
          key,
          label: t(`peerSettings.fields.${key}`, { defaultValue: key }),
          children:
            /_date$/.test(key) && typeof peerSettings[key] === 'number'
              ? fmtTime(peerSettings[key])
              : String(peerSettings[key]),
        }))
      : [];
    return (
      <Flex vertical gap={8}>
        <Flex align="center" gap={8} wrap>
          <Typography.Text strong>{t('peerSettings.title')}</Typography.Text>
          <Button
            size="small"
            type="link"
            icon={<RefreshCw size={12} />}
            loading={peerSettingsLoading}
            style={{ padding: 0 }}
            onClick={() => current && void loadPeerSettings(current)}
          >
            {t('peerSettings.refresh')}
          </Button>
        </Flex>
        {peerSettingsError ? (
          <Alert type="error" showIcon message={peerSettingsError} />
        ) : peerSettingsLoading && !peerSettings ? (
          <Typography.Text type="secondary">
            <Spin size="small" /> {t('peerSettings.loading')}
          </Typography.Text>
        ) : peerSettings ? (
          <>
            <Flex wrap gap={6}>
              {activeFlags.length === 0 ? (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('peerSettings.none')}
                </Typography.Text>
              ) : (
                activeFlags.map((key) => (
                  <Tag key={key} color="blue">
                    {t(`peerSettings.flags.${key}`, { defaultValue: key })}
                  </Tag>
                ))
              )}
            </Flex>
            {optionalRows.length > 0 && <Descriptions size="small" bordered column={1} items={optionalRows} />}
          </>
        ) : null}
      </Flex>
    );
  };

  return (
    <>
      <div className="chats-layout">
        <Card
          className="chat-list-pane"
          styles={{ body: { padding: 0, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } }}
        >
          <div className="chat-list-head">
            <Input.Search
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              onSearch={(value) => setAppliedQuery(value)}
              placeholder={t('list.searchPlaceholder')}
              enterButton={t('list.search')}
              allowClear
            />
            <Segmented
              block
              value={chatType}
              onChange={(value) => setChatType(String(value))}
              options={CHAT_TYPES.map((value) => ({ label: t(`types.${value}`), value }))}
            />
          </div>

          <div className="chat-list">
            {listError && (
              <div style={{ padding: 12 }}>
                <Alert type="error" showIcon message={listError} />
              </div>
            )}
            {list.length === 0 && !listLoading && !listError && (
              <Empty
                title={chatType === 'contacts' ? t('list.emptyContactsTitle') : t('list.emptyTitle')}
                hint={
                  appliedQuery
                    ? t('list.emptyFiltered', { query: appliedQuery })
                    : chatType === 'contacts'
                      ? t('list.emptyContactsHint')
                      : t('list.emptyHint')
                }
              />
            )}
            <List
              split={false}
              dataSource={list}
              renderItem={(chat) => (
                <List.Item
                  className={`chat-row${current?.chat_id === chat.chat_id ? ' active' : ''}`}
                  onClick={() => selectChat(chat)}
                >
                  <ChatAvatar chatId={chat.chat_id} title={chat.title} type={chat.type} accountIndex={activeIndex} />
                  <div className="chat-row-main">
                    <div className="chat-row-top">
                      <span className="chat-row-title">{chat.title || chat.chat_id}</span>
                      <span className="chat-row-time">{fmtAgo(chat.last_message?.date)}</span>
                    </div>
                    <div className="chat-row-preview">
                      {chat.last_message?.out ? `${t('messages.me')}: ` : chat.last_message?.from ? `${chat.last_message.from}: ` : ''}
                      {chat.last_message?.text || (chat.last_message?.has_media ? t('messages.mediaMessage') : chatTypeLabel(chat.type))}
                    </div>
                  </div>
                  {!!chat.unread && (
                    <Badge count={chat.unread} overflowCount={999} style={{ backgroundColor: 'var(--accent)', flex: '0 0 auto' }} />
                  )}
                </List.Item>
              )}
            />
            {listLoading && (
              <div className="loading-box" style={{ padding: 16 }}>
                <Spin size="small" />
                {t('list.loading')}
              </div>
            )}
          </div>

          <div className="chat-list-foot">
            {listHasMore ? (
              <Button size="small" block loading={listLoading} onClick={() => void loadChats(false, list.length)}>
                {t('list.loadMore', { shown: list.length, total: listTotal })}
              </Button>
            ) : (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {appliedQuery
                  ? t(chatType === 'contacts' ? 'list.totalContactsFiltered' : 'list.totalFiltered', {
                      total: listTotal,
                      query: appliedQuery,
                    })
                  : t(chatType === 'contacts' ? 'list.totalContacts' : 'list.total', { total: listTotal })}
              </Typography.Text>
            )}
          </div>
        </Card>

        <Card
          className="chat-view-pane"
          styles={{ body: { padding: 0, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } }}
        >
          {!current ? (
            <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
              <Empty title={t('select.title')} hint={t('select.hint')} />
            </div>
          ) : (
            <>
              <div className="chat-view-head">
                <div className="chat-view-title">
                  <ChatAvatar
                    chatId={current.chat_id}
                    title={current.title}
                    type={current.type}
                    accountIndex={activeIndex}
                    size={34}
                    version={info?.photo_id || ''}
                  />
                  <Typography.Title level={5} style={{ margin: 0 }}>
                    {current.title || current.chat_id}
                  </Typography.Title>
                  <Tag style={{ marginInlineEnd: 0 }}>{chatTypeLabel(current.type)}</Tag>
                  {current.username && (
                    <Typography.Text type="secondary">@{current.username}</Typography.Text>
                  )}
                  <Typography.Text type="secondary" className="mono" style={{ fontSize: 12 }}>
                    ID {current.chat_id}
                  </Typography.Text>
                  <span className="spacer" />
                  {(currentType === 'bot' || current.type === 'bot') && (
                    <Button size="small" icon={<Bot size={13} />} onClick={openBotInfo}>
                      {t('botInfo.button')}
                    </Button>
                  )}
                  {canChatSettings && (
                    <Button
                      size="small"
                      type={chatSettingsOpen ? 'primary' : 'default'}
                      icon={<SettingsIcon size={13} />}
                      onClick={openChatSettings}
                    >
                      {t('header.settings')}
                    </Button>
                  )}
                  <Button
                    size="small"
                    type={mediaOpen ? 'primary' : 'default'}
                    icon={<ImageIcon size={13} />}
                    onClick={() => setMediaOpen(true)}
                  >
                    {t('header.media')}
                  </Button>
                  <Button
                    size="small"
                    type={showInfo ? 'primary' : 'default'}
                    icon={<Info size={13} />}
                    onClick={() => void toggleInfo()}
                  >
                    {t('header.details')}
                  </Button>
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: [
                        { key: 'md', label: t('export.markdown') },
                        { key: 'json', label: t('export.json') },
                      ],
                      onClick: ({ key }) => void exportChat(key as 'md' | 'json'),
                    }}
                  >
                    <Button size="small" icon={<Download size={13} />} loading={exporting}>
                      {exporting ? t('export.exporting') : t('export.button')}
                    </Button>
                  </Dropdown>
                  <Button size="small" icon={<RefreshCw size={13} />} loading={msgLoading} onClick={refreshMessages}>
                    {t('header.refreshMessages')}
                  </Button>
                </div>
                <Flex wrap gap={6} className="chat-actions">
                  {actionButton('mark_chat_read', 'markRead', <CheckCheck size={13} />)}
                  {actionButton('mark_chat_unread', 'markUnread', <Mail size={13} />)}
                  {actionButton('mute_chat', 'mute', <BellOff size={13} />)}
                  {actionButton('unmute_chat', 'unmute', <Bell size={13} />)}
                  {actionButton('pin_chat', 'pin', <Pin size={13} />)}
                  {actionButton('unpin_chat', 'unpin', <PinOff size={13} />)}
                  {actionButton('archive_chat', 'archive', <Archive size={13} />)}
                  {actionButton('unarchive_chat', 'unarchive', <ArchiveRestore size={13} />)}
                  {actionButton('delete_dialog', 'deleteDialog', <Trash2 size={13} />, {
                    danger: true,
                    confirmText: t('actions.deleteDialog'),
                    after: 'remove',
                  })}
                  <Button
                    size="small"
                    danger
                    icon={<ShieldAlert size={13} />}
                    loading={reportSpamBusy}
                    disabled={actionBusy !== ''}
                    onClick={() => void reportSpamChat()}
                  >
                    {t('actions.reportSpam')}
                  </Button>
                </Flex>
                <Notice>{t('demoNotice')}</Notice>
              </div>

              <div className="chat-search-bar">
                <Input.Search
                  value={inChatQuery}
                  onChange={(event) => setInChatQuery(event.target.value)}
                  onSearch={(value) => void searchInChat(value)}
                  placeholder={t('inChat.placeholder')}
                  enterButton={<SearchIcon size={14} />}
                  loading={inChatSearching}
                  allowClear
                  style={{ width: 230 }}
                />
                <Select
                  value={inChatFilter}
                  onChange={setInChatFilter}
                  style={{ width: 128 }}
                  options={INCHAT_FILTERS.map((value) => ({ value, label: t(`search:filters.${value}`) }))}
                  aria-label={t('search:labels.filter')}
                />
                <Button size="small" onClick={() => void searchInChat()}>
                  {t('inChat.search')}
                </Button>
                {inChatResults !== null && (
                  <Button size="small" onClick={clearInChatSearch}>
                    {t('inChat.clear')}
                  </Button>
                )}
              </div>

              {inChatError && (
                <div style={{ padding: '0 16px 8px' }}>
                  <Notice tone="bad">{inChatError}</Notice>
                </div>
              )}

              {inChatResults !== null && (
                <div className="inchat-results">
                  <div className="inchat-results-head">
                    <Typography.Text strong style={{ fontSize: 13 }}>
                      {t('inChat.resultsTitle', { total: inChatTotal, count: inChatResults.length })}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t('inChat.locate')}
                    </Typography.Text>
                  </div>
                  {inChatResults.length === 0 ? (
                    <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                      {t('inChat.resultsEmpty')}
                    </Typography.Text>
                  ) : (
                    <div className="inchat-results-list">
                      <List
                        size="small"
                        split={false}
                        dataSource={inChatResults}
                        renderItem={(item) => (
                          <List.Item className="inchat-result" onClick={() => void jumpToMessage(current, item.message_id)}>
                            <div style={{ minWidth: 0, width: '100%' }}>
                              <Flex gap={8} wrap align="center">
                                <span className="inchat-result-sender">
                                  {item.out ? t('messages.me') : item.from_name || item.from_id || t('messages.unknownSender')}
                                </span>
                                <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                                  #{item.message_id}
                                </Typography.Text>
                                <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                                  {fmtTime(item.date)}
                                </Typography.Text>
                              </Flex>
                              <div className="inchat-result-text">
                                {item.text || (item.has_media ? t('messages.mediaMessage') : t('messages.emptyMessage'))}
                              </div>
                            </div>
                          </List.Item>
                        )}
                      />
                    </div>
                  )}
                </div>
              )}

              {pinned.length > 0 && (
                <div className="pinned-bar">
                  <Pin size={13} />
                  <span className="pinned-bar-text ellipsis">
                    {t('pinned.modalTitle', { n: pinned.length })} ·{' '}
                    {pinned[0].text || (pinned[0].has_media ? t('messages.mediaMessage') : t('messages.emptyMessage'))}
                  </span>
                  <Button
                    size="small"
                    type="link"
                    style={{ padding: '0 4px' }}
                    onClick={() => void jumpToMessage(current, pinned[0].message_id)}
                  >
                    {t('pinned.jump')}
                  </Button>
                  <Button size="small" type="link" style={{ padding: '0 4px' }} onClick={() => setPinnedOpen(true)}>
                    {t('pinned.viewAll', { n: pinned.length })}
                  </Button>
                  <Button
                    size="small"
                    type="link"
                    loading={pinBusy === pinned[0].message_id}
                    style={{ padding: '0 4px' }}
                    onClick={() => void pinMessage(pinned[0])}
                  >
                    {t('pinned.unpin')}
                  </Button>
                </div>
              )}

              {showInfo && (
                <div className="chat-info-box">
                  <Flex vertical gap={12}>
                    {infoLoading ? (
                      <Typography.Text type="secondary">
                        <Spin size="small" /> {t('info.loading')}
                      </Typography.Text>
                    ) : info ? (
                      info.error && infoFields.length === 1 ? (
                        <Alert type="error" showIcon message={info.error} />
                      ) : (
                        <Descriptions
                          size="small"
                          bordered
                          column={1}
                          items={infoFields.map((key) => ({
                            key,
                            label: t(`infoFields.${key}`),
                            children: formatInfoValue(info[key], t),
                          }))}
                        />
                      )
                    ) : (
                      <Typography.Text type="secondary">{t('info.empty')}</Typography.Text>
                    )}
                    {renderNotify()}
                    {renderPeerSettings()}
                  </Flex>
                </div>
              )}

              <div className="messages" ref={messagesRef}>
                {messages.length > 0 && (
                  <div className="msg-more">
                    <Button
                      size="small"
                      loading={msgLoading}
                      disabled={oldestId <= 0}
                      onClick={() => void loadMessages(current, oldestId, true)}
                    >
                      {t('messages.loadOlder')}
                    </Button>
                  </div>
                )}
                {msgLoading && displayMessages.length === 0 && (
                  <div className="loading-box">
                    <Spin size="small" />
                    {t('messages.loading')}
                  </div>
                )}
                {msgError && <Notice tone="bad">{msgError}</Notice>}
                {!msgLoading && !msgError && displayMessages.length === 0 && (
                  <div style={{ margin: 'auto' }}>
                    <Empty title={t('messages.emptyTitle')} hint={t('messages.emptyHint')} />
                  </div>
                )}
                {messageNodes}
                {msgIncomplete && messages.length > 0 && (
                  <Typography.Text type="secondary" style={{ textAlign: 'center', fontSize: 12 }}>
                    {t('messages.incomplete')}
                  </Typography.Text>
                )}
              </div>

              <div className="composer">
                {replyTo && (
                  <Tag
                    closable
                    color="blue"
                    className="reply-chip"
                    onClose={() => setReplyTo(null)}
                    style={{ marginInlineEnd: 0, maxWidth: '100%', padding: '4px 10px', whiteSpace: 'normal' }}
                  >
                    <span className="ellipsis">
                      {t('composer.replyPrefix', {
                        id: replyTo.message_id,
                        name: replyTo.out ? t('messages.me') : replyTo.from_name || t('messages.unknownSender'),
                        text: replyTo.text || t('messages.mediaMessage'),
                      })}
                    </span>
                  </Tag>
                )}
                <Input.TextArea
                  ref={composerRef}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={onComposerKeyDown}
                  placeholder={t('composer.placeholder')}
                  autoSize={{ minRows: 2, maxRows: 8 }}
                />
                <Flex align="center" wrap gap={12} className="composer-opts">
                  <Flex align="center" gap={6}>
                    <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                      {t('composer.format')}
                    </Typography.Text>
                    <Select
                      size="small"
                      value={parseMode}
                      onChange={setParseMode}
                      style={{ width: 120 }}
                      options={[
                        { value: '', label: t('composer.plain') },
                        { value: 'Markdown', label: t('composer.markdown') },
                        { value: 'HTML', label: t('composer.html') },
                      ]}
                    />
                  </Flex>
                  <Checkbox checked={silent} onChange={(event) => setSilent(event.target.checked)}>
                    {t('composer.silent')}
                  </Checkbox>
                  <Tooltip title={t('composer.scheduleTitle')}>
                    <Flex align="center" gap={6}>
                      <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                        {t('composer.schedule')}
                      </Typography.Text>
                      <DatePicker
                        size="small"
                        showTime
                        value={scheduleAt}
                        onChange={(value) => setScheduleAt(value)}
                        style={{ width: 190 }}
                      />
                    </Flex>
                  </Tooltip>
                  <Button size="small" icon={<ImageIcon size={13} />} onClick={() => openAttach('photo')}>
                    {t('attach.photoTitle')}
                  </Button>
                  <Button size="small" icon={<Paperclip size={13} />} onClick={() => openAttach('document')}>
                    {t('attach.documentTitle')}
                  </Button>
                  <Button size="small" icon={<Link2 size={13} />} onClick={openExternalMedia}>
                    {t('externalMedia.button')}
                  </Button>
                  <Button size="small" icon={<MapPin size={13} />} onClick={openLiveLocation}>
                    {t('liveLocation.button')}
                  </Button>
                  <Button size="small" icon={<Bot size={13} />} onClick={openInlineBot}>
                    {t('inlineBot.button')}
                  </Button>
                  <Button size="small" icon={<MessageSquareText size={13} />} onClick={() => setQuickOpen(true)}>
                    {t('quickReplies.button')}
                  </Button>
                  <Button size="small" icon={<NotebookPen size={13} />} loading={draftSaving} onClick={() => void saveDraft()}>
                    {t('draft.save')}
                  </Button>
                  {draftLoaded && (
                    <Tag color="gold" style={{ marginInlineEnd: 0 }}>
                      {t('draft.loadedTag')}
                    </Tag>
                  )}
                  <span className="spacer" />
                  {botMenu &&
                    (botMenu.url || (botMenu.commands || []).length > 0) &&
                    (botMenu.url ? (
                      <Tooltip title={botMenu.url}>
                        <Button
                          size="small"
                          icon={<MenuIcon size={13} />}
                          onClick={() => window.open(botMenu.url, '_blank', 'noopener,noreferrer')}
                        >
                          {(botMenu.text || '').trim() || t('botMenu.defaultText')}
                        </Button>
                      </Tooltip>
                    ) : (
                      <Dropdown
                        trigger={['click']}
                        menu={{
                          items: (botMenu.commands || []).map((c) => ({
                            key: c.command,
                            label: (
                              <span>
                                <span className="mono">/{c.command.replace(/^\/+/, '')}</span>
                                {c.description ? (
                                  <span style={{ color: 'var(--muted)', marginLeft: 8 }}>{c.description}</span>
                                ) : null}
                              </span>
                            ),
                          })),
                          onClick: ({ key }) => pickBotMenuCommand(key),
                        }}
                      >
                        <Button size="small" icon={<MenuIcon size={13} />}>
                          {(botMenu.text || '').trim() || t('botMenu.defaultText')}
                        </Button>
                      </Dropdown>
                    ))}
                  <Button type="primary" icon={<Send size={14} />} loading={sending} onClick={() => void sendMessage()}>
                    {t('composer.send')}
                  </Button>
                </Flex>
                {sendNote && <Alert type="error" showIcon message={sendNote} />}
              </div>
            </>
          )}
        </Card>
      </div>

      <Modal
        open={!!deleteTarget}
        title={deleteTarget ? t('dialog.deleteMessageTitle', { id: deleteTarget.message_id }) : ''}
        onCancel={() => setDeleteTarget(null)}
        onOk={() => void confirmDeleteMessage()}
        confirmLoading={deleteBusy}
        okText={t('dialog.deleteMessageOk')}
        cancelText={t('common:common.cancel')}
        okButtonProps={{ danger: true }}
      >
        {deleteTarget && (
          <Typography.Paragraph type="secondary" style={{ fontSize: 13, whiteSpace: 'pre-wrap', marginBottom: 12 }}>
            {deleteTarget.text || (deleteTarget.has_media ? t('messages.mediaMessage') : '')}
          </Typography.Paragraph>
        )}
        <Flex align="center" gap={10}>
          <Switch checked={deleteRevoke} onChange={setDeleteRevoke} />
          <span>{t('dialog.revokeLabel')}</span>
        </Flex>
        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 8 }}>
          {t('dialog.revokeHint')}
        </Typography.Text>
      </Modal>

      <Modal
        open={!!editTarget}
        title={editTarget ? t('dialog.editMessageTitle', { id: editTarget.message_id }) : ''}
        onCancel={() => setEditTarget(null)}
        onOk={() => void submitEditMessage()}
        confirmLoading={editBusy}
        okText={t('dialog.editMessageOk')}
        cancelText={t('common:common.cancel')}
      >
        <Input.TextArea
          rows={4}
          value={editText}
          onChange={(event) => setEditText(event.target.value)}
          placeholder={t('dialog.editMessagePlaceholder')}
        />
      </Modal>

      <Modal
        open={pinnedOpen}
        title={t('pinned.modalTitle', { n: pinned.length })}
        onCancel={() => setPinnedOpen(false)}
        footer={null}
        width={560}
      >
        {pinned.length === 0 ? (
          <Empty title={t('pinned.empty')} />
        ) : (
          <List
            size="small"
            dataSource={pinned}
            rowKey={(item) => item.message_id}
            renderItem={(item) => (
              <List.Item
                actions={[
                  <Button
                    key="jump"
                    size="small"
                    type="link"
                    style={{ padding: '0 4px' }}
                    onClick={() => {
                      setPinnedOpen(false);
                      if (current) void jumpToMessage(current, item.message_id);
                    }}
                  >
                    {t('pinned.jump')}
                  </Button>,
                  <Button
                    key="unpin"
                    size="small"
                    type="link"
                    danger
                    style={{ padding: '0 4px' }}
                    loading={pinBusy === item.message_id}
                    onClick={() => void pinMessage(item)}
                  >
                    {t('pinned.unpin')}
                  </Button>,
                ]}
              >
                <List.Item.Meta
                  title={
                    <Flex gap={8} wrap align="center">
                      <span>{item.out ? t('messages.me') : item.from_name || item.from_id || t('messages.unknownSender')}</span>
                      <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>
                        #{item.message_id} · {fmtTime(item.date)}
                      </Typography.Text>
                    </Flex>
                  }
                  description={
                    <span style={{ whiteSpace: 'pre-wrap' }}>
                      {item.text || (item.has_media ? t('messages.mediaMessage') : t('messages.emptyMessage'))}
                    </span>
                  }
                />
              </List.Item>
            )}
          />
        )}
      </Modal>

      <Modal
        open={!!forwardTarget}
        title={forwardTarget ? t('forward.title', { id: forwardTarget.message_id }) : ''}
        onCancel={() => setForwardTarget(null)}
        onOk={() => void submitForward()}
        confirmLoading={forwardBusy}
        okText={t('forward.submit')}
        cancelText={t('common:common.cancel')}
      >
        {forwardTarget && (
          <Flex vertical gap={12}>
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 0, whiteSpace: 'pre-wrap' }}>
              {forwardTarget.text || (forwardTarget.has_media ? t('messages.mediaMessage') : t('messages.emptyMessage'))}
            </Typography.Paragraph>
            <div>
              <Typography.Text>{t('forward.target')}</Typography.Text>
              <Select
                showSearch
                optionFilterProp="label"
                style={{ width: '100%', marginTop: 6 }}
                value={forwardChat || undefined}
                onChange={setForwardChat}
                placeholder={t('forward.targetPlaceholder')}
                loading={forwardChatsLoading}
                notFoundContent={forwardChatsLoading ? t('forward.loadingChats') : undefined}
                options={forwardChats.map((item) => ({
                  value: item.chat_id,
                  label: `${item.title || item.chat_id} · ${chatTypeLabel(item.type)}`,
                }))}
              />
            </div>
            <Checkbox checked={forwardSilent} onChange={(event) => setForwardSilent(event.target.checked)}>
              {t('forward.silent')}
            </Checkbox>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('forward.hint')}
            </Typography.Text>
          </Flex>
        )}
      </Modal>

      <Modal
        open={!!attachKind}
        title={attachKind === 'photo' ? t('attach.photoTitle') : t('attach.documentTitle')}
        onCancel={() => setAttachKind('')}
        onOk={() => void submitAttach()}
        confirmLoading={attachBusy}
        okText={t('attach.submit')}
        cancelText={t('common:common.cancel')}
      >
        <Flex vertical gap={12}>
          <div>
            <Typography.Text>{t('attach.path')}</Typography.Text>
            <Input
              value={attachPath}
              onChange={(event) => setAttachPath(event.target.value)}
              placeholder={t('attach.pathPlaceholder')}
              style={{ marginTop: 6 }}
            />
          </div>
          <div>
            <Typography.Text>{t('attach.caption')}</Typography.Text>
            <Input.TextArea
              rows={3}
              value={attachCaption}
              onChange={(event) => setAttachCaption(event.target.value)}
              style={{ marginTop: 6 }}
            />
          </div>
          <Checkbox checked={attachSpoiler} onChange={(event) => setAttachSpoiler(event.target.checked)}>
            {t('attach.spoiler')}
          </Checkbox>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('attach.hint')}
          </Typography.Text>
        </Flex>
      </Modal>

      <Modal
        open={externalOpen}
        title={t('externalMedia.title')}
        onCancel={() => setExternalOpen(false)}
        onOk={() => void submitExternalMedia()}
        confirmLoading={externalBusy}
        okText={t('externalMedia.submit')}
        cancelText={t('common:common.cancel')}
      >
        <Flex vertical gap={12}>
          <div>
            <Typography.Text>{t('externalMedia.kind')}</Typography.Text>
            <Segmented
              block
              style={{ marginTop: 6 }}
              value={externalKind}
              onChange={(value) => setExternalKind(value as 'photo' | 'document')}
              options={[
                { value: 'photo', label: t('externalMedia.kindPhoto') },
                { value: 'document', label: t('externalMedia.kindDocument') },
              ]}
            />
          </div>
          <div>
            <Typography.Text>{t('externalMedia.url')}</Typography.Text>
            <Input
              value={externalUrl}
              onChange={(event) => setExternalUrl(event.target.value)}
              placeholder={t('externalMedia.urlPlaceholder')}
              style={{ marginTop: 6 }}
            />
          </div>
          <div>
            <Typography.Text>{t('externalMedia.caption')}</Typography.Text>
            <Input.TextArea
              rows={3}
              value={externalCaption}
              onChange={(event) => setExternalCaption(event.target.value)}
              style={{ marginTop: 6 }}
            />
          </div>
          <Checkbox checked={externalSpoiler} onChange={(event) => setExternalSpoiler(event.target.checked)}>
            {t('externalMedia.spoiler')}
          </Checkbox>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('externalMedia.hint')}
          </Typography.Text>
        </Flex>
      </Modal>

      <Modal
        open={liveLocOpen}
        title={t('liveLocation.title')}
        onCancel={() => setLiveLocOpen(false)}
        onOk={() => void submitLiveLocation()}
        confirmLoading={liveLocBusy}
        okText={t('liveLocation.submit')}
        cancelText={t('common:common.cancel')}
      >
        <Flex vertical gap={12}>
          <Flex gap={12} wrap>
            <div style={{ flex: '1 1 180px' }}>
              <Typography.Text>{t('liveLocation.latitude')}</Typography.Text>
              <InputNumber
                style={{ width: '100%', marginTop: 6 }}
                min={-90}
                max={90}
                step={0.0001}
                value={liveLat}
                onChange={(value) => setLiveLat(typeof value === 'number' ? value : null)}
                placeholder="39.9042"
              />
            </div>
            <div style={{ flex: '1 1 180px' }}>
              <Typography.Text>{t('liveLocation.longitude')}</Typography.Text>
              <InputNumber
                style={{ width: '100%', marginTop: 6 }}
                min={-180}
                max={180}
                step={0.0001}
                value={liveLng}
                onChange={(value) => setLiveLng(typeof value === 'number' ? value : null)}
                placeholder="116.4074"
              />
            </div>
          </Flex>
          <Flex gap={12} wrap>
            <div style={{ flex: '1 1 180px' }}>
              <Typography.Text>{t('liveLocation.period')}</Typography.Text>
              <InputNumber
                style={{ width: '100%', marginTop: 6 }}
                min={60}
                max={86400}
                step={60}
                value={livePeriod}
                onChange={(value) => setLivePeriod(typeof value === 'number' ? value : null)}
              />
            </div>
            <div style={{ flex: '1 1 180px' }}>
              <Typography.Text>{t('liveLocation.heading')}</Typography.Text>
              <InputNumber
                style={{ width: '100%', marginTop: 6 }}
                min={0}
                max={359}
                value={liveHeading}
                onChange={(value) => setLiveHeading(typeof value === 'number' ? value : null)}
                placeholder="0–359"
              />
            </div>
          </Flex>
          <div>
            <Typography.Text>{t('liveLocation.radius')}</Typography.Text>
            <InputNumber
              style={{ width: '100%', marginTop: 6 }}
              min={0}
              max={100000}
              value={liveRadius}
              onChange={(value) => setLiveRadius(typeof value === 'number' ? value : null)}
              placeholder="0–100000"
            />
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('liveLocation.hint')}
          </Typography.Text>
        </Flex>
      </Modal>

      <Modal
        open={notifyEditOpen}
        title={t('notify.editTitle')}
        onCancel={() => setNotifyEditOpen(false)}
        onOk={() => void submitNotifyEdit()}
        confirmLoading={notifySaving}
        okText={t('common:common.save')}
        cancelText={t('common:common.cancel')}
      >
        <Flex vertical gap={12}>
          <Checkbox checked={notifyShowPreviews} onChange={(event) => setNotifyShowPreviews(event.target.checked)}>
            {t('notify.showPreviews')}
          </Checkbox>
          <Checkbox checked={notifySilent} onChange={(event) => setNotifySilent(event.target.checked)}>
            {t('notify.silent')}
          </Checkbox>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('notify.silentHint')}
          </Typography.Text>
          <Flex align="center" wrap gap={12}>
            <Checkbox
              checked={notifyMuteForever}
              onChange={(event) => {
                setNotifyMuteForever(event.target.checked);
                if (event.target.checked) setNotifyMuteUntil(null);
              }}
            >
              {t('notify.muteForever')}
            </Checkbox>
            <DatePicker
              showTime
              value={notifyMuteUntil}
              onChange={(value) => {
                setNotifyMuteUntil(value);
                if (value) setNotifyMuteForever(false);
              }}
              disabled={notifyMuteForever}
              placeholder={t('notify.muteUntilPlaceholder')}
              style={{ width: 200 }}
            />
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('notify.muteHint')}
          </Typography.Text>
          <div>
            <Typography.Text>{t('notify.sound')}</Typography.Text>
            <Select
              style={{ width: '100%', marginTop: 6 }}
              value={notifySound}
              onChange={(value) => setNotifySound(value)}
              options={[
                { value: 'default', label: t('notify.soundDefault') },
                { value: 'none', label: t('notify.soundNone') },
              ]}
            />
          </div>
          <Divider style={{ margin: '4px 0' }} />
          <Typography.Text strong>{t('notify.storiesSection')}</Typography.Text>
          <Checkbox checked={notifyStoriesMuted} onChange={(event) => setNotifyStoriesMuted(event.target.checked)}>
            {t('notify.storiesMuted')}
          </Checkbox>
          <Checkbox
            checked={notifyStoriesHideSender}
            onChange={(event) => setNotifyStoriesHideSender(event.target.checked)}
          >
            {t('notify.storiesHideSender')}
          </Checkbox>
          <div>
            <Typography.Text>{t('notify.storiesSound')}</Typography.Text>
            <Select
              style={{ width: '100%', marginTop: 6 }}
              value={notifyStoriesSound}
              onChange={(value) => setNotifyStoriesSound(value)}
              options={[
                { value: 'default', label: t('notify.soundDefault') },
                { value: 'none', label: t('notify.soundNone') },
              ]}
            />
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('notify.editHint')}
          </Typography.Text>
        </Flex>
      </Modal>

      <Modal
        open={!!multiReactTarget}
        title={multiReactTarget ? t('reactions.multiTitle', { id: multiReactTarget.message_id }) : ''}
        onCancel={() => {
          setMultiReactTarget(null);
          setMultiReactResult(null);
        }}
        footer={[
          <Button
            key="close"
            onClick={() => {
              setMultiReactTarget(null);
              setMultiReactResult(null);
            }}
          >
            {t('common:common.close')}
          </Button>,
          <Button key="send" type="primary" loading={multiReactBusy} onClick={() => void submitMultiReact()}>
            {t('reactions.multiSubmit')}
          </Button>,
        ]}
      >
        <Flex vertical gap={12}>
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {t('reactions.multiHint')}
          </Typography.Text>
          <Checkbox.Group
            value={multiReactEmojis}
            onChange={(values) => setMultiReactEmojis((values as string[]).map(String))}
          >
            <Flex wrap gap={8}>
              {QUICK_REACTIONS.map((emoji) => (
                <Checkbox key={emoji} value={emoji}>
                  <span style={{ fontSize: 16 }}>{emoji}</span>
                </Checkbox>
              ))}
            </Flex>
          </Checkbox.Group>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('reactions.multiSelected', { n: multiReactEmojis.length })}
          </Typography.Text>
          {multiReactResult && (
            <Flex wrap gap={6}>
              <Tag color="blue">
                {t('reactions.multiChosen')}: {(multiReactResult.chosen || []).join(' ') || '—'}
              </Tag>
              <Tag color="green">
                {t('reactions.multiAdded')}: {(multiReactResult.added || []).join(' ') || '—'}
              </Tag>
              <Tag>
                {t('reactions.multiRemoved')}: {(multiReactResult.removed || []).join(' ') || '—'}
              </Tag>
              <Tag>
                {t('reactions.multiSkipped')}: {(multiReactResult.skipped || []).join(' ') || '—'}
              </Tag>
            </Flex>
          )}
        </Flex>
      </Modal>

      <Modal
        open={inlineOpen}
        title={t('inlineBot.title')}
        width={680}
        onCancel={() => setInlineOpen(false)}
        footer={[
          <Button key="close" onClick={() => setInlineOpen(false)}>
            {t('common:common.close')}
          </Button>,
        ]}
      >
        <Flex vertical gap={12}>
          <Flex gap={8} wrap align="center">
            <Input
              style={{ width: 180 }}
              value={inlineBot}
              onChange={(event) => setInlineBot(event.target.value)}
              placeholder="@gif"
              onPressEnter={() => void runInlineSearch()}
            />
            <Input
              style={{ flex: '1 1 220px' }}
              value={inlineQuery}
              onChange={(event) => setInlineQuery(event.target.value)}
              placeholder={t('inlineBot.queryPlaceholder')}
              onPressEnter={() => void runInlineSearch()}
            />
            <Button type="primary" loading={inlineLoading} onClick={() => void runInlineSearch()}>
              {t('inlineBot.search')}
            </Button>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('inlineBot.hint')}
          </Typography.Text>
          <Checkbox checked={inlineHideVia} onChange={(event) => setInlineHideVia(event.target.checked)}>
            {t('inlineBot.hideVia')}
          </Checkbox>
          {inlineError && <Alert type="error" showIcon message={inlineError} />}
          {inlineData && (
            <>
              <Flex wrap gap={6} align="center">
                {inlineData.bot_username && <Tag color="blue">@{inlineData.bot_username}</Tag>}
                <Tag>{t('inlineBot.count', { n: inlineData.count ?? (inlineData.results || []).length })}</Tag>
                {inlineData.gallery && <Tag>{t('inlineBot.gallery')}</Tag>}
                {inlineData.next_offset !== undefined && inlineData.next_offset !== '' && (
                  <Tag>{t('inlineBot.nextOffset', { offset: inlineData.next_offset })}</Tag>
                )}
                {inlineData.query_id && (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    query_id: <span className="mono">{inlineData.query_id}</span>
                  </Typography.Text>
                )}
              </Flex>
              {(inlineData.results || []).length === 0 ? (
                <Empty title={t('inlineBot.emptyTitle')} hint={t('inlineBot.emptyHint')} />
              ) : (
                <div
                  style={{
                    maxHeight: 380,
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  {(inlineData.results || []).map((item: any, index: number) => (
                    <Card key={`${item.id || index}`} size="small" styles={{ body: { padding: '8px 10px' } }}>
                      <Flex align="center" gap={10}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Flex align="center" wrap gap={6}>
                            <Tag style={{ marginInlineEnd: 0 }}>{item.type || 'result'}</Tag>
                            <Typography.Text strong style={{ fontSize: 13 }}>
                              {item.title || item.id || '—'}
                            </Typography.Text>
                            {item.send_message?.type && <Tag color="blue">{item.send_message.type}</Tag>}
                          </Flex>
                          {item.description && (
                            <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 2 }}>
                              {item.description}
                            </Typography.Text>
                          )}
                          <Flex wrap gap={8} style={{ marginTop: 2 }}>
                            <Typography.Text type="secondary" style={{ fontSize: 11.5 }} className="mono">
                              {item.id}
                            </Typography.Text>
                            {item.document_id && (
                              <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                                doc: <span className="mono">{item.document_id}</span>
                              </Typography.Text>
                            )}
                            {item.url && (
                              <Typography.Link
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                style={{ fontSize: 11.5 }}
                              >
                                {item.url}
                              </Typography.Link>
                            )}
                          </Flex>
                        </div>
                        <Button
                          size="small"
                          type="primary"
                          loading={inlineSendBusy === String(item.id)}
                          disabled={!item.id || inlineSendBusy !== ''}
                          onClick={() => void sendInlineResult(item)}
                        >
                          {t('inlineBot.send')}
                        </Button>
                      </Flex>
                    </Card>
                  ))}
                </div>
              )}
              {inlineData.next_offset !== undefined && inlineData.next_offset !== '' && (
                <Button loading={inlineLoading} onClick={() => void runInlineSearch(String(inlineData.next_offset))}>
                  {t('inlineBot.loadMore')}
                </Button>
              )}
            </>
          )}
        </Flex>
      </Modal>

      <Modal
        open={!!transcribeTarget}
        title={transcribeTarget ? t('transcribe.title', { id: transcribeTarget.message_id }) : ''}
        onCancel={closeTranscribe}
        footer={[
          <Button key="retry" icon={<RefreshCw size={13} />} loading={transcribeLoading} onClick={retryTranscribe}>
            {t('transcribe.refresh')}
          </Button>,
          <Button key="close" type="primary" onClick={closeTranscribe}>
            {t('common:common.close')}
          </Button>,
        ]}
      >
        <Flex vertical gap={12}>
          {transcribeTarget && (
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 0 }}>
              {transcribeTarget.text || t('messages.mediaMessage')}
            </Typography.Paragraph>
          )}
          {transcribeError && <Alert type="error" showIcon message={transcribeError} />}
          {transcribeLoading && !transcribeData ? (
            <div className="loading-box" style={{ padding: '20px 0' }}>
              <Spin size="small" />
              {t('transcribe.loading')}
            </div>
          ) : transcribeData ? (
            <>
              {transcribeData.pending && <Alert type="info" showIcon message={t('transcribe.pending')} />}
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('transcribe.text')}
                </Typography.Text>
                <Typography.Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap', marginTop: 4 }}>
                  {transcribeData.text || t('transcribe.empty')}
                </Typography.Paragraph>
              </div>
              <Descriptions
                size="small"
                bordered
                column={1}
                items={[
                  {
                    key: 'message_id',
                    label: t('transcribe.messageId'),
                    children: transcribeData.message_id ?? transcribeTarget?.message_id ?? '—',
                  },
                  {
                    key: 'transcription_id',
                    label: t('transcribe.transcriptionId'),
                    children: transcribeData.transcription_id || '—',
                  },
                  ...(transcribeData.trial_remains_num !== undefined
                    ? [{ key: 'trial', label: t('transcribe.trial'), children: transcribeData.trial_remains_num }]
                    : []),
                  ...(transcribeData.trial_remains_until_date
                    ? [
                        {
                          key: 'trial_until',
                          label: t('transcribe.trialUntil'),
                          children: fmtTime(transcribeData.trial_remains_until_date),
                        },
                      ]
                    : []),
                ]}
              />
            </>
          ) : null}
        </Flex>
      </Modal>

      <Modal
        open={!!reportTarget}
        title={reportTarget ? t('report.title', { id: reportTarget.message_id }) : ''}
        onCancel={() => {
          setReportTarget(null);
          setReportError('');
        }}
        footer={
          reportStep === 'done'
            ? [
                <Button key="close" type="primary" onClick={() => setReportTarget(null)}>
                  {t('report.done')}
                </Button>,
              ]
            : reportStep === 'comment'
              ? [
                  <Button
                    key="cancel"
                    onClick={() => {
                      setReportTarget(null);
                      setReportError('');
                    }}
                  >
                    {t('common:common.cancel')}
                  </Button>,
                  <Button key="submit" danger type="primary" loading={reportBusy} onClick={() => void submitReportComment()}>
                    {t('report.submit')}
                  </Button>,
                ]
              : [
                  <Button
                    key="cancel"
                    onClick={() => {
                      setReportTarget(null);
                      setReportError('');
                    }}
                  >
                    {t('common:common.cancel')}
                  </Button>,
                  <Button
                    key="next"
                    type="primary"
                    loading={reportBusy}
                    disabled={reportOptions.length === 0}
                    onClick={submitReportOption}
                  >
                    {t('report.next')}
                  </Button>,
                ]
        }
      >
        {reportTarget && (
          <Flex vertical gap={12}>
            <Alert type="warning" showIcon message={t('report.warning')} />
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 0, whiteSpace: 'pre-wrap' }}>
              #{reportTarget.message_id} · {reportTarget.text || t('messages.mediaMessage')}
            </Typography.Paragraph>
            {reportError && <Alert type="error" showIcon message={reportError} />}
            {reportStep === 'options' && (
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('report.optionsTitle')}
                  {reportTitle ? ` · ${reportTitle}` : ''}
                </Typography.Text>
                {reportOptions.length === 0 ? (
                  <div className="loading-box" style={{ padding: '16px 0' }}>
                    <Spin size="small" />
                    {t('report.loadingOptions')}
                  </div>
                ) : (
                  <Radio.Group
                    value={reportOption}
                    onChange={(event) => setReportOption(event.target.value)}
                    style={{ display: 'block', marginTop: 8 }}
                  >
                    <Flex vertical gap={8}>
                      {reportOptions.map((item, index) => (
                        <Radio key={item.option || index} value={item.option}>
                          {item.text || item.option}
                        </Radio>
                      ))}
                    </Flex>
                  </Radio.Group>
                )}
              </div>
            )}
            {reportStep === 'comment' && (
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {reportCommentOptional ? t('report.commentOptional') : t('report.commentRequiredLabel')}
                </Typography.Text>
                <Input.TextArea
                  rows={3}
                  value={reportComment}
                  onChange={(event) => setReportComment(event.target.value)}
                  placeholder={t('report.commentPlaceholder')}
                  style={{ marginTop: 6 }}
                />
              </div>
            )}
            {reportStep === 'done' && (
              <Alert type="success" showIcon message={t('report.reportedTitle')} description={t('report.reportedHint')} />
            )}
          </Flex>
        )}
      </Modal>

      <Modal
        open={!!passwordTarget}
        title={t('messages.buttons.passwordTitle')}
        onCancel={() => {
          setPasswordTarget(null);
          setPasswordInput('');
          setPasswordError('');
        }}
        onOk={() => void submitPasswordClick()}
        confirmLoading={passwordBusy}
        okText={t('messages.buttons.passwordOk')}
        cancelText={t('common:common.cancel')}
      >
        {passwordTarget && (
          <Flex vertical gap={12}>
            <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 0 }}>
              {t('messages.buttons.passwordDesc', { id: passwordTarget.msg.message_id, text: passwordTarget.button.text })}
            </Typography.Paragraph>
            {passwordError && <Alert type="error" showIcon message={passwordError} />}
            <Input.Password
              value={passwordInput}
              onChange={(event) => setPasswordInput(event.target.value)}
              placeholder={t('messages.buttons.passwordPlaceholder')}
              autoFocus
              onPressEnter={() => void submitPasswordClick()}
            />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('messages.buttons.passwordNote')}
            </Typography.Text>
          </Flex>
        )}
      </Modal>

      <Modal
        open={!!repliesTarget}
        title={repliesTarget ? t('replies.title', { id: repliesTarget.message_id }) : ''}
        onCancel={() => {
          repliesReqRef.current += 1;
          setRepliesTarget(null);
          setRepliesData(null);
          setRepliesError('');
          setRepliesLoading(false);
          setRepliesMore(false);
        }}
        footer={null}
        width={620}
      >
        {repliesTarget && (
          <Flex vertical gap={10}>
            {repliesTarget.text && (
              <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 0, whiteSpace: 'pre-wrap' }}>
                {repliesTarget.text}
              </Typography.Paragraph>
            )}
            {repliesLoading ? (
              <div className="loading-box">
                <Spin size="small" />
                {t('replies.loading')}
              </div>
            ) : repliesError ? (
              <Alert type="error" showIcon message={repliesError} />
            ) : repliesData ? (
              <>
                <Flex wrap gap={8} align="center">
                  <Tag>{t('replies.total', { n: repliesData.total ?? repliesData.count ?? 0 })}</Tag>
                  {repliesData.channel_post && <Tag color="blue">{t('replies.channelPost')}</Tag>}
                  {repliesData.discussion_chat_id && (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t('replies.discussionChat', { id: repliesData.discussion_chat_id })}
                    </Typography.Text>
                  )}
                </Flex>
                {(repliesData.messages || []).length === 0 ? (
                  <Empty title={t('replies.empty')} hint={t('replies.emptyHint')} />
                ) : (
                  <List
                    size="small"
                    dataSource={repliesData.messages || []}
                    rowKey={(item) => item.message_id}
                    renderItem={(item) => (
                      <List.Item>
                        <List.Item.Meta
                          avatar={
                            <ChatAvatar
                              chatId={item.from_id || current?.chat_id || ''}
                              title={item.from_name}
                              type="user"
                              accountIndex={activeIndex}
                              size={28}
                            />
                          }
                          title={
                            <Flex gap={8} wrap align="center">
                              <span>{item.out ? t('messages.me') : item.from_name || item.from_id || t('messages.unknownSender')}</span>
                              {item.from_username && (
                                <Typography.Text type="secondary" style={{ fontWeight: 400 }}>
                                  @{item.from_username}
                                </Typography.Text>
                              )}
                              <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>
                                #{item.message_id} · {fmtTime(item.date)}
                              </Typography.Text>
                            </Flex>
                          }
                          description={
                            <span style={{ whiteSpace: 'pre-wrap' }}>
                              {item.text || (item.has_media ? t('messages.mediaMessage') : t('messages.emptyMessage'))}
                            </span>
                          }
                        />
                      </List.Item>
                    )}
                  />
                )}
                {(repliesData.messages || []).length > 0 &&
                  (repliesData.messages || []).length < (repliesData.total ?? repliesData.count ?? 0) && (
                    <Button
                      loading={repliesMore}
                      onClick={() => {
                        const list = repliesData.messages || [];
                        const oldest = list[list.length - 1];
                        if (oldest) void fetchReplies(repliesTarget, oldest.message_id, true);
                      }}
                    >
                      {t('replies.loadMore')}
                    </Button>
                  )}
              </>
            ) : null}
          </Flex>
        )}
      </Modal>

      <Modal
        open={botInfoOpen}
        title={
          botInfo
            ? t('botInfo.title', { title: botInfo.title || botInfo.name || botInfo.username || '' })
            : t('botInfo.button')
        }
        onCancel={() => setBotInfoOpen(false)}
        footer={
          <Flex justify="flex-end" gap={8}>
            <Button
              icon={<RefreshCw size={13} />}
              loading={botInfoLoading}
              onClick={() => current && void loadBotInfo(current)}
            >
              {t('botInfo.refresh')}
            </Button>
            <Button type="primary" onClick={() => setBotInfoOpen(false)}>
              {t('common:common.close')}
            </Button>
          </Flex>
        }
        width={620}
      >
        {botInfoLoading && !botInfo ? (
          <div className="loading-box">
            <Spin size="small" />
            {t('botInfo.loading')}
          </div>
        ) : botInfoError ? (
          <Alert type="error" showIcon message={botInfoError} />
        ) : botInfo ? (
          <Flex vertical gap={12}>
            <Flex align="center" wrap gap={8}>
              <span className="result-title">{botInfo.title || botInfo.name || botInfo.username || '—'}</span>
              {botInfo.username && <Typography.Text type="secondary">@{botInfo.username}</Typography.Text>}
              {botInfo.verified && <Tag color="blue">{t('botInfo.tags.verified')}</Tag>}
              {botInfo.premium && <Tag color="gold">{t('botInfo.tags.premium')}</Tag>}
              {botInfo.bot && <Tag>{t('botInfo.tags.bot')}</Tag>}
            </Flex>
            {botInfo.bots_info_error && (
              <Alert type="info" showIcon message={t('botInfo.fallbackNote', { error: botInfo.bots_info_error })} />
            )}
            {botInfo.about && (
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('botInfo.about')}
                </Typography.Text>
                <Typography.Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap' }}>{botInfo.about}</Typography.Paragraph>
              </div>
            )}
            {botInfo.description && (
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('botInfo.description')}
                </Typography.Text>
                <Typography.Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap' }}>
                  {botInfo.description}
                </Typography.Paragraph>
              </div>
            )}
            <div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {t('botInfo.commands', { n: botInfo.count ?? botInfo.commands?.length ?? 0 })}
              </Typography.Text>
              {(botInfo.commands || []).length === 0 ? (
                <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
                  {t('botInfo.noCommands')}
                </Typography.Paragraph>
              ) : (
                <List
                  size="small"
                  dataSource={botInfo.commands || []}
                  rowKey={(item) => item.command}
                  renderItem={(item) => (
                    <List.Item>
                      <span className="mono">/{item.command.replace(/^\/+/, '')}</span>
                      {item.description ? (
                        <span style={{ color: 'var(--muted)', marginLeft: 8 }}>{item.description}</span>
                      ) : null}
                      {item.ephemeral && <Tag style={{ marginLeft: 8 }}>{t('botInfo.ephemeral')}</Tag>}
                    </List.Item>
                  )}
                />
              )}
            </div>
            <Descriptions
              size="small"
              bordered
              column={1}
              items={[
                { key: 'chat_id', label: t('botInfo.fields.chat_id'), children: botInfo.chat_id || '—' },
                { key: 'user_id', label: t('botInfo.fields.user_id'), children: botInfo.user_id || '—' },
                {
                  key: 'menu',
                  label: t('botInfo.fields.menuButton'),
                  children: botInfo.menu_button
                    ? `${botInfo.menu_button.type || 'default'}${botInfo.menu_button.text ? ` · ${botInfo.menu_button.text}` : ''}${
                        botInfo.menu_button.url ? ` · ${botInfo.menu_button.url}` : ''
                      }`
                    : '—',
                },
                {
                  key: 'privacy',
                  label: t('botInfo.fields.privacyPolicy'),
                  children: botInfo.privacy_policy_url ? (
                    <a href={botInfo.privacy_policy_url} target="_blank" rel="noreferrer">
                      {botInfo.privacy_policy_url}
                    </a>
                  ) : (
                    '—'
                  ),
                },
                {
                  key: 'preview',
                  label: t('botInfo.fields.hasPreviewMedias'),
                  children: botInfo.has_preview_medias ? t('common:common.yes') : t('common:common.no'),
                },
                { key: 'lang', label: t('botInfo.fields.langCode'), children: botInfo.lang_code || '—' },
                ...(botInfo.description_photo_id
                  ? [{ key: 'photo', label: t('botInfo.fields.descriptionPhotoId'), children: botInfo.description_photo_id }]
                  : []),
                ...(botInfo.description_document_id
                  ? [
                      {
                        key: 'doc',
                        label: t('botInfo.fields.descriptionDocumentId'),
                        children: botInfo.description_document_id,
                      },
                    ]
                  : []),
              ]}
            />
          </Flex>
        ) : null}
      </Modal>

      <ChatMediaDrawer chat={current} open={mediaOpen} accountIndex={activeIndex} onClose={() => setMediaOpen(false)} />
      <QuickReplyDrawer
        open={quickOpen}
        onClose={() => setQuickOpen(false)}
        onPick={applyQuickReply}
        accountIndex={activeIndex}
      />

      <Drawer
        open={chatSettingsOpen}
        width={560}
        onClose={() => setChatSettingsOpen(false)}
        title={current ? t('chatSettings.title', { title: current.title || current.chat_id }) : ''}
        extra={
          current &&
          settingsTab === 'settings' && (
            <Button
              size="small"
              icon={<RefreshCw size={13} />}
              loading={chatSettingsLoading}
              onClick={() => void loadChatSettings(current, true)}
            >
              {t('chatSettings.refresh')}
            </Button>
          )
        }
      >
        {current && (
          <Tabs
            activeKey={settingsTab}
            onChange={setSettingsTab}
            items={[
              {
                key: 'settings',
                label: t('admin.tabs.settings'),
                children: (
                  <>
                    {chatSettingsError && <Alert type="error" showIcon message={chatSettingsError} style={{ marginBottom: 12 }} />}
                    {chatSettingsLoading && !chatSettings ? (
                      <div className="loading-box">
                        <Spin size="small" />
                        {t('chatSettings.loading')}
                      </div>
                    ) : chatSettings ? (
                      <Flex vertical gap={14}>
                        <Alert type="info" showIcon message={t('chatSettings.hint')} />
                        <Typography.Text strong>{t('chatSettings.basic')}</Typography.Text>
                        <div>
                          <Typography.Text>{t('chatSettings.ttl')}</Typography.Text>
                          <Select
                            value={csTtl}
                            onChange={setCsTtl}
                            style={{ width: '100%', marginTop: 6 }}
                            options={ttlValues.map((value) => ({ value, label: ttlLabel(value, t) }))}
                          />
                          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                            {t('chatSettings.ttlHint')}
                          </Typography.Text>
                        </div>
                        {switchRow(
                          t('chatSettings.allowsForwarding'),
                          t('chatSettings.allowsForwardingHint'),
                          csForward,
                          setCsForward,
                        )}
                        {isSuperChat && (
                          <>
                            <Divider style={{ margin: '2px 0' }} />
                            <Typography.Text strong>{t('chatSettings.superGroup')}</Typography.Text>
                            <div>
                              <Typography.Text>{t('chatSettings.slowMode')}</Typography.Text>
                              <Select
                                value={csSlow}
                                onChange={setCsSlow}
                                style={{ width: '100%', marginTop: 6 }}
                                options={slowValues.map((value) => ({ value, label: slowModeLabel(value, t) }))}
                              />
                              <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                                {t('chatSettings.slowModeHint')}
                              </Typography.Text>
                            </div>
                            {switchRow(
                              t('chatSettings.historyVisible'),
                              t('chatSettings.historyVisibleHint'),
                              csHistory,
                              setCsHistory,
                            )}
                            {switchRow(t('chatSettings.joinToSend'), t('chatSettings.joinToSendHint'), csJoinToSend, setCsJoinToSend)}
                            {switchRow(
                              t('chatSettings.requestToJoin'),
                              t('chatSettings.requestToJoinHint'),
                              csRequestToJoin,
                              setCsRequestToJoin,
                            )}
                            {chatSettings.is_broadcast &&
                              switchRow(t('chatSettings.signatures'), t('chatSettings.signaturesHint'), csSignatures, setCsSignatures)}
                            {chatSettings.is_megagroup &&
                              !chatSettings.is_broadcast &&
                              switchRow(t('chatSettings.forum'), t('chatSettings.forumHint'), csForum, setCsForum)}
                          </>
                        )}
                        <Divider style={{ margin: '2px 0' }} />
                        <div>
                          <Typography.Text>{t('chatSettings.restrictions')}</Typography.Text>
                          <Select
                            mode="multiple"
                            allowClear
                            value={csRestrictions}
                            onChange={setCsRestrictions}
                            style={{ width: '100%', marginTop: 6 }}
                            options={RESTRICTION_NAMES.map((name) => ({ value: name, label: t(`chatSettings.restriction.${name}`) }))}
                          />
                          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                            {t('chatSettings.restrictionsHint')}
                          </Typography.Text>
                        </div>
                        <Flex gap={8} justify="flex-end" style={{ marginTop: 4 }}>
                          <Button onClick={() => applyChatSettings(chatSettings)} disabled={chatSettingsSaving}>
                            {t('chatSettings.reset')}
                          </Button>
                          <Button
                            type="primary"
                            icon={<Save size={14} />}
                            loading={chatSettingsSaving}
                            onClick={() => void saveChatSettings()}
                          >
                            {t('chatSettings.save')}
                          </Button>
                        </Flex>
                      </Flex>
                    ) : null}
                  </>
                ),
              },
              {
                key: 'members',
                label: t('admin.tabs.members'),
                children: (
                  <ChatMembersTab
                    chat={current}
                    accountIndex={activeIndex}
                    isSuper={isSuperChat}
                    active={chatSettingsOpen && settingsTab === 'members'}
                    onChanged={adminChanged}
                  />
                ),
              },
              {
                key: 'invites',
                label: t('admin.tabs.invites'),
                children: (
                  <ChatInvitesTab
                    chat={current}
                    accountIndex={activeIndex}
                    isSuper={isSuperChat}
                    active={chatSettingsOpen && settingsTab === 'invites'}
                    onChanged={adminChanged}
                  />
                ),
              },
              {
                key: 'requests',
                label: t('admin.tabs.requests'),
                children: (
                  <ChatJoinRequestsTab
                    chat={current}
                    accountIndex={activeIndex}
                    isSuper={isSuperChat}
                    active={chatSettingsOpen && settingsTab === 'requests'}
                    onChanged={adminChanged}
                  />
                ),
              },
              {
                key: 'log',
                label: t('admin.tabs.log'),
                children: (
                  <ChatAdminLogTab
                    chat={current}
                    accountIndex={activeIndex}
                    isSuper={isSuperChat}
                    active={chatSettingsOpen && settingsTab === 'log'}
                    onChanged={adminChanged}
                  />
                ),
              },
            ]}
          />
        )}
      </Drawer>
    </>
  );
}
