import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  Alert,
  App as AntdApp,
  Badge,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Descriptions,
  Divider,
  Flex,
  Form,
  Image,
  Input,
  InputNumber,
  List,
  Modal,
  Radio,
  Row,
  Segmented,
  Select,
  Spin,
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { TableProps } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { Archive, Ban, Camera, FolderOpen, KeyRound, RefreshCw, Save, ShieldCheck, Smile, Smartphone, Trash2, Upload, UserRound, Users } from 'lucide-react';
import { control, mcpCall, unwrapMcp, userPhotoUrl } from '../api';
import { ChatAvatar } from '../components/ChatAvatar';
import { StickerThumb } from '../components/StickerThumb';
import { useConfirm } from '../components/Confirm';
import { Empty, Notice } from '../components/ui';
import { useApp } from '../state/AppContext';
import type {
  ActiveSession,
  BlockedUser,
  Chat,
  ChatFolder,
  ControlResult,
  PasskeyItem,
  PasswordState,
  PrivacyOption,
  PrivacyRule,
  PrivacyUserRef,
  SelfProfile,
  UserPhoto,
} from '../types';
import { chatTypeLabel, fmtTime } from '../utils';

/** 隐私设置列表顺序与 Telegram「隐私与安全 → 隐私」保持一致（added_by_phone 在手机号弹窗内编辑） */
const PRIVACY_KEYS = [
  'phone_number',
  'last_seen',
  'profile_photo',
  'forwards',
  'calls',
  'calls_p2p',
  'voices',
  'birthday',
  'gifts_auto_save',
  'about',
  'saved_music',
  'invites',
  'no_paid_messages',
] as const;

interface PrivacyKeyMeta {
  /** 例外区按钮文案风格：share = 始终分享给/从不分享给，allow = 始终允许/从不允许 */
  labelKind: 'share' | 'allow';
  /** 始终允许区显示「允许所有 Premium 用户」（Telegram：群组与频道） */
  allowPremiums?: boolean;
  /** 显示 Mini Apps 例外开关（Telegram：礼物，允许/排除两侧都有） */
  allowMiniApps?: 'always' | 'both';
  /** 非 Premium 账号只能选择「所有人」（Telegram：语音消息） */
  premiumOnlyRestricted?: boolean;
  /** 仅编辑「始终允许」名单（Telegram：免付费消息的 Remove Fee 例外） */
  exceptionMode?: 'full' | 'allow-only';
  /** 选择「没有人」时在弹窗内同时编辑「谁可以通过手机号找到我」（added_by_phone） */
  includeFindByPhone?: boolean;
  /** 未设置生日时给出提示（Telegram：出生日期） */
  birthdayHint?: boolean;
}

const PRIVACY_META: Record<string, PrivacyKeyMeta> = {
  phone_number: { labelKind: 'share', includeFindByPhone: true },
  last_seen: { labelKind: 'share' },
  profile_photo: { labelKind: 'share' },
  forwards: { labelKind: 'allow' },
  calls: { labelKind: 'allow' },
  calls_p2p: { labelKind: 'allow' },
  voices: { labelKind: 'allow', premiumOnlyRestricted: true },
  birthday: { labelKind: 'allow', birthdayHint: true },
  gifts_auto_save: { labelKind: 'allow', allowMiniApps: 'both' },
  about: { labelKind: 'share' },
  saved_music: { labelKind: 'allow' },
  invites: { labelKind: 'allow', allowPremiums: true },
  no_paid_messages: { labelKind: 'allow', exceptionMode: 'allow-only' },
};

const EMPTY_PRIVACY_META: PrivacyKeyMeta = { labelKind: 'allow' };

const pad2 = (value: number) => String(value).padStart(2, '0');

function splitFullName(name: string): [string, string] {
  const trimmed = name.trim();
  if (!trimmed) return ['', ''];
  const match = trimmed.match(/^(\S+)(?:\s+([\s\S]*))?$/);
  return [match?.[1] || '', (match?.[2] || '').trim()];
}

const PHOTO_PLACEHOLDER =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112" viewBox="0 0 112 112">' +
      '<rect width="112" height="112" fill="#8c8c8c" fill-opacity="0.16"/>' +
      '<circle cx="56" cy="42" r="16" fill="#8c8c8c" fill-opacity="0.5"/>' +
      '<path d="M24 98c4-18 18-26 32-26s28 8 32 26" fill="#8c8c8c" fill-opacity="0.5"/>' +
      '</svg>',
  );

function formatBirthday(birthday?: { day: number; month: number; year?: number }): string {
  if (!birthday) return '';
  const md = `${pad2(birthday.month)}-${pad2(birthday.day)}`;
  return birthday.year ? `${birthday.year}-${md}` : md;
}

function userRefToInput(user: PrivacyUserRef): string {
  if (user.user_id) return String(user.user_id);
  if (user.username) return `@${user.username}`;
  return '';
}

function userRefLabel(user: PrivacyUserRef): string {
  if (user.name && user.username) return `${user.name} (@${user.username})`;
  if (user.name) return user.name;
  if (user.username) return `@${user.username}`;
  return user.user_id ? String(user.user_id) : '';
}

interface PrivacyCandidate {
  user_id: string;
  name?: string;
  username?: string;
  phone?: string;
  contact: boolean;
}

type PrivacyCandidateOption = {
  value: string;
  label: string;
  search: string;
  kind: 'contact' | 'recent' | 'existing';
};

function privacyCandidateLabel(item: { name?: string; username?: string; phone?: string; user_id?: string }): string {
  const name = (item.name || '').trim();
  const username = (item.username || '').trim();
  if (name && username) return `${name} (@${username})`;
  if (name) return name;
  if (username) return `@${username}`;
  return item.phone || item.user_id || '';
}

function filterPrivacyCandidate(input: string, option?: { search?: string; value?: unknown }): boolean {
  const query = input.trim().toLowerCase().replace(/^@/, '');
  if (!query) return true;
  const search = String(option?.search || '').toLowerCase();
  return search.includes(query) || String(option?.value || '').toLowerCase().includes(query);
}

/** 隐私例外可选用户：联系人列表（全部分页）+ 最近私聊过的用户，按 user_id 去重 */
async function fetchPrivacyCandidates(accountIndex: number | null): Promise<PrivacyCandidate[]> {
  const withAccount = (extra: Record<string, any>) => {
    const args: Record<string, any> = { ...extra };
    if (accountIndex !== null) args.account_index = accountIndex;
    return args;
  };
  const result: PrivacyCandidate[] = [];
  let contactOffset = 0;
  for (let page = 0; page < 20; page++) {
    const res = await control<{
      contacts?: Array<{
        user_id?: string;
        name?: string;
        username?: string;
        phone?: string;
        bot?: boolean;
        is_self?: boolean;
      }>;
      total?: number;
    }>('list_contacts', withAccount({ limit: 200, offset: contactOffset }), 25);
    if (!res.ok) throw new Error(res.error || 'unknown');
    const rows = res.result?.contacts || [];
    for (const row of rows) {
      if (!row.user_id || row.is_self || row.bot) continue;
      result.push({
        user_id: String(row.user_id),
        name: row.name,
        username: row.username,
        phone: row.phone,
        contact: true,
      });
    }
    contactOffset += rows.length;
    const total = res.result?.total ?? contactOffset;
    if (!rows.length || contactOffset >= total) break;
  }
  const chats: Chat[] = [];
  let chatOffset = 0;
  for (let page = 0; page < 20; page++) {
    const res = await control<{ chats?: Chat[]; has_more?: boolean }>(
      'list_chats',
      withAccount({ limit: 100, offset: chatOffset, type: 'user' }),
      25,
    );
    if (!res.ok) throw new Error(res.error || 'unknown');
    const rows = res.result?.chats || [];
    chats.push(...rows);
    chatOffset += rows.length;
    if (!rows.length || !res.result?.has_more) break;
  }
  const seen = new Set(result.map((item) => item.user_id));
  for (const chat of chats) {
    const id = String(chat.chat_id || '');
    if (!id || seen.has(id) || id === '777000') continue;
    seen.add(id);
    result.push({
      user_id: id,
      name: chat.title,
      username: chat.username || undefined,
      contact: false,
    });
  }
  return result;
}

function RuleTags({ rule, t }: { rule?: PrivacyRule; t: TFunction }) {
  if (!rule) return <Typography.Text type="secondary">—</Typography.Text>;
  const tags: ReactNode[] = [];
  const names = (users?: PrivacyUserRef[]) =>
    (users || [])
      .map((item) => item.name || (item.username ? `@${item.username}` : item.user_id || ''))
      .filter(Boolean)
      .join(', ');
  if (rule.allow_users?.length) {
    tags.push(
      <Tag key="allow" color="green" style={{ marginInlineEnd: 0, whiteSpace: 'normal' }}>
        {t('privacy.exceptions.allowUsers')}: {names(rule.allow_users)}
      </Tag>,
    );
  }
  if (rule.exclude_users?.length) {
    tags.push(
      <Tag key="exclude" color="red" style={{ marginInlineEnd: 0, whiteSpace: 'normal' }}>
        {t('privacy.exceptions.excludeUsers')}: {names(rule.exclude_users)}
      </Tag>,
    );
  }
  if (rule.allow_premiums) {
    tags.push(
      <Tag key="premiums" color="gold" style={{ marginInlineEnd: 0 }}>
        {t('privacy.exceptions.allowPremiums')}
      </Tag>,
    );
  }
  if (rule.allow_miniapps) {
    tags.push(
      <Tag key="miniapps" color="cyan" style={{ marginInlineEnd: 0 }}>
        {t('privacy.exceptions.allowMiniapps')}
      </Tag>,
    );
  }
  if (rule.exclude_miniapps) {
    tags.push(
      <Tag key="exclude-miniapps" style={{ marginInlineEnd: 0 }}>
        {t('privacy.exceptions.excludeMiniapps')}
      </Tag>,
    );
  }
  if (!tags.length) {
    tags.push(
      <Tag key="none" style={{ marginInlineEnd: 0 }}>
        {t('privacy.exceptions.none')}
      </Tag>,
    );
  }
  return <Flex wrap gap={4}>{tags}</Flex>;
}

/** 生成 Telegram 风格的当前规则摘要：如「我的联系人 (+2, -1)」「我的联系人 + Premium 用户」 */
function privacySummary(key: string, rule: PrivacyRule | undefined, t: TFunction): string {
  if (!rule) return '—';
  const userLabel = (user: PrivacyUserRef) => user.name || (user.username ? `@${user.username}` : user.user_id || '');
  if (key === 'no_paid_messages') {
    const names = (rule.allow_users || []).map(userLabel).filter(Boolean);
    return names.length ? names.join(', ') : t('privacy.exceptions.none');
  }
  let base: string;
  if (key === 'calls_p2p') {
    base = t(`privacy.options.${rule.option}`);
  } else {
    switch (rule.option) {
      case 'everyone':
        base = rule.exclude_miniapps ? t('privacy.summary.notMiniapps') : t('privacy.options.everyone');
        break;
      case 'contacts':
        base = rule.allow_premiums
          ? t('privacy.summary.contactsPremium')
          : rule.allow_miniapps
            ? t('privacy.summary.contactsMiniapps')
            : t('privacy.options.contacts');
        break;
      case 'close_friends':
        base = t('privacy.options.close_friends');
        break;
      case 'nobody':
        base = rule.allow_premiums
          ? t('privacy.summary.premium')
          : rule.allow_miniapps
            ? t('privacy.summary.miniapps')
            : t('privacy.options.nobody');
        break;
      default:
        base = String(rule.option);
    }
  }
  const counts: string[] = [];
  const excludeCount = (rule.exclude_users || []).length;
  const allowCount = (rule.allow_users || []).length;
  if (excludeCount) counts.push(`-${excludeCount}`);
  if (allowCount) counts.push(`+${allowCount}`);
  return counts.length ? `${base} (${counts.join(', ')})` : base;
}

export function SettingsPage() {
  const { t } = useTranslation(['settings', 'common']);
  const { message: antdMessage } = AntdApp.useApp();
  const { activeIndex, reloadKey, bumpReload, openChat } = useApp();
  const confirm = useConfirm();

  const [tab, setTab] = useState('profile');

  // 个人资料
  const [me, setMe] = useState<SelfProfile | null>(null);
  const [meLoading, setMeLoading] = useState(true);
  const [meError, setMeError] = useState('');
  const [firstNameInput, setFirstNameInput] = useState('');
  const [lastNameInput, setLastNameInput] = useState('');
  const [aboutInput, setAboutInput] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [birthdayValue, setBirthdayValue] = useState<Dayjs | null>(null);
  const [profileBirthday, setProfileBirthday] = useState<{ day: number; month: number; year?: number } | undefined>();
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingUsername, setSavingUsername] = useState(false);
  const [savingBirthday, setSavingBirthday] = useState(false);
  const [avatarVersion, setAvatarVersion] = useState('');

  // 头像相册与上传
  const [albumOpen, setAlbumOpen] = useState(false);
  const [photos, setPhotos] = useState<UserPhoto[]>([]);
  const [photosTotal, setPhotosTotal] = useState(0);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [photosError, setPhotosError] = useState('');
  const [photoBusy, setPhotoBusy] = useState('');
  const [uploadPath, setUploadPath] = useState('');

  // 隐私设置
  const [privacy, setPrivacy] = useState<Record<string, PrivacyRule> | null>(null);
  const [privacyLoading, setPrivacyLoading] = useState(false);
  const [privacyError, setPrivacyError] = useState('');
  // 新联系人注册通知（get_contact_sign_up_notification / set_contact_sign_up_notification）
  const [signUpNotify, setSignUpNotify] = useState<Record<string, any> | null>(null);
  const [signUpNotifyLoading, setSignUpNotifyLoading] = useState(false);
  const [signUpNotifyError, setSignUpNotifyError] = useState('');
  const [signUpNotifySaving, setSignUpNotifySaving] = useState(false);
  const [editKey, setEditKey] = useState<string | null>(null);
  const [pOption, setPOption] = useState<PrivacyOption>('everyone');
  const [pAllow, setPAllow] = useState<string[]>([]);
  const [pExclude, setPExclude] = useState<string[]>([]);
  const [pAllowPremiums, setPAllowPremiums] = useState(false);
  const [pAllowMiniapps, setPAllowMiniapps] = useState(false);
  const [pExcludeMiniapps, setPExcludeMiniapps] = useState(false);
  const [pFindOption, setPFindOption] = useState<PrivacyOption>('everyone');
  const [pError, setPError] = useState('');
  const [pSaving, setPSaving] = useState(false);
  const [privacyCandidates, setPrivacyCandidates] = useState<PrivacyCandidate[]>([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidatesError, setCandidatesError] = useState('');
  const [candidatesLoaded, setCandidatesLoaded] = useState(false);

  // 黑名单
  const [blocked, setBlocked] = useState<BlockedUser[] | null>(null);
  const [blockedLoading, setBlockedLoading] = useState(false);
  const [blockedError, setBlockedError] = useState('');
  const [blockInput, setBlockInput] = useState('');
  const [blockBusy, setBlockBusy] = useState(false);
  const [unblockBusy, setUnblockBusy] = useState('');
  const [blockedReload, setBlockedReload] = useState(0);

  // 聊天文件夹
  const [folders, setFolders] = useState<ChatFolder[] | null>(null);
  const [foldersLoading, setFoldersLoading] = useState(false);
  const [foldersError, setFoldersError] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<number | null>(null);
  const [folderChats, setFolderChats] = useState<Chat[]>([]);
  const [folderChatsTotal, setFolderChatsTotal] = useState(0);
  const [folderChatsLoading, setFolderChatsLoading] = useState(false);
  const [folderChatsError, setFolderChatsError] = useState('');
  const [folderChatsReload, setFolderChatsReload] = useState(0);

  // 贴纸与表情（贴纸收藏 / 最近贴纸 / 贴纸包 / GIF / 默认与最近回应 / 回应通知设置）
  const [favedStickers, setFavedStickers] = useState<Record<string, any> | null>(null);
  const [favedLoading, setFavedLoading] = useState(false);
  const [favedError, setFavedError] = useState('');
  const [recentStickers, setRecentStickers] = useState<Record<string, any> | null>(null);
  const [recentLoading, setRecentLoading] = useState(false);
  const [recentError, setRecentError] = useState('');
  const [recentAttached, setRecentAttached] = useState(false);
  const [stickerBusy, setStickerBusy] = useState('');
  const [stickerSetInput, setStickerSetInput] = useState('');
  const [gifDocId, setGifDocId] = useState('');
  const [gifBusy, setGifBusy] = useState(false);
  // 贴纸包搜索与推荐（search_sticker_sets / get_featured_stickers）及最近贴纸手动增删（save_recent_sticker）
  const [setSearchQuery, setSetSearchQuery] = useState('');
  const [setSearchExcludeFeatured, setSetSearchExcludeFeatured] = useState(false);
  const [setSearchLoading, setSetSearchLoading] = useState(false);
  const [setSearchError, setSetSearchError] = useState('');
  const [setSearchData, setSetSearchData] = useState<Record<string, any> | null>(null);
  const [featuredSets, setFeaturedSets] = useState<Record<string, any> | null>(null);
  const [featuredLoading, setFeaturedLoading] = useState(false);
  const [featuredError, setFeaturedError] = useState('');
  const [recentDocInput, setRecentDocInput] = useState('');
  const [recentSaving, setRecentSaving] = useState('');
  // v0.55：我的贴纸包 / Emoji 贴纸包 / 推荐已读 / 可用回应
  const [mySets, setMySets] = useState<Record<string, any> | null>(null);
  const [mySetsLoading, setMySetsLoading] = useState(false);
  const [mySetsError, setMySetsError] = useState('');
  const [archivedSets, setArchivedSets] = useState<Record<string, any> | null>(null);
  const [archivedLoading, setArchivedLoading] = useState(false);
  const [archivedError, setArchivedError] = useState('');
  const [archivedMasks, setArchivedMasks] = useState(false);
  const [archivedLimit, setArchivedLimit] = useState<number>(30);
  const [archivedOffsetInput, setArchivedOffsetInput] = useState('');
  const [searchKind, setSearchKind] = useState<'sticker' | 'emoji'>('sticker');
  const [featuredKind, setFeaturedKind] = useState<'sticker' | 'emoji' | 'old'>('sticker');
  const [featuredReadBusy, setFeaturedReadBusy] = useState(false);
  const [closeFriendsInput, setCloseFriendsInput] = useState('');
  const [closeFriendsSaving, setCloseFriendsSaving] = useState(false);
  const [closeFriendsError, setCloseFriendsError] = useState('');
  const [closeFriendsResult, setCloseFriendsResult] = useState<Record<string, any> | null>(null);
  const [availableReactions, setAvailableReactions] = useState<Record<string, any> | null>(null);
  const [availableLoading, setAvailableLoading] = useState(false);
  const [availableError, setAvailableError] = useState('');
  const [tagReactions, setTagReactions] = useState<Record<string, any> | null>(null);
  const [tagReactionsLoading, setTagReactionsLoading] = useState(false);
  const [tagReactionsError, setTagReactionsError] = useState('');
  const [topReactions, setTopReactions] = useState<any[]>([]);
  const [recentReactions, setRecentReactions] = useState<any[]>([]);
  const [reactionsLoading, setReactionsLoading] = useState(false);
  const [reactionsError, setReactionsError] = useState('');
  const [defaultReaction, setDefaultReaction] = useState('');
  const [reactionBusy, setReactionBusy] = useState('');
  const [reactNotifyLoading, setReactNotifyLoading] = useState(false);
  const [reactNotifySaving, setReactNotifySaving] = useState(false);
  const [rnMessages, setRnMessages] = useState('contacts');
  const [rnStories, setRnStories] = useState('contacts');
  const [rnPolls, setRnPolls] = useState('contacts');
  const [rnPreviews, setRnPreviews] = useState(true);
  const [rnSound, setRnSound] = useState<'default' | 'none'>('default');

  // Emoji 状态（get_emoji_status / set_emoji_status）
  const [emojiStatus, setEmojiStatus] = useState<Record<string, any> | null>(null);
  const [emojiStatusLoading, setEmojiStatusLoading] = useState(false);
  const [emojiStatusError, setEmojiStatusError] = useState('');
  const [emojiStatusPick, setEmojiStatusPick] = useState('');
  const [emojiStatusScope, setEmojiStatusScope] = useState<'default' | 'recent' | 'channel_default' | 'collectible'>('default');
  const [emojiStatusBusy, setEmojiStatusBusy] = useState(false);

  // 安全：两步验证（2FA / 云密码）
  const [pwdState, setPwdState] = useState<PasswordState | null>(null);
  const [pwdLoading, setPwdLoading] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdModal, setPwdModal] = useState<'enable' | 'change' | 'disable' | null>(null);
  const [pwdCurrent, setPwdCurrent] = useState('');
  const [pwdNew, setPwdNew] = useState('');
  const [pwdConfirm, setPwdConfirm] = useState('');
  const [pwdHint, setPwdHint] = useState('');
  const [pwdFormError, setPwdFormError] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [emailModal, setEmailModal] = useState(false);
  const [emailCurrent, setEmailCurrent] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [emailFormError, setEmailFormError] = useState('');
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailCodeModal, setEmailCodeModal] = useState(false);
  const [emailCodePurpose, setEmailCodePurpose] = useState<'recovery' | 'login'>('recovery');
  const [emailCodeTarget, setEmailCodeTarget] = useState('');
  const [emailCodeLength, setEmailCodeLength] = useState(0);
  const [emailCode, setEmailCode] = useState('');
  const [emailCodeError, setEmailCodeError] = useState('');
  const [emailCodeSaving, setEmailCodeSaving] = useState(false);
  const [loginEmailModal, setLoginEmailModal] = useState(false);
  const [loginEmailInput, setLoginEmailInput] = useState('');
  const [loginEmailFormError, setLoginEmailFormError] = useState('');
  const [loginEmailSaving, setLoginEmailSaving] = useState(false);

  // 安全：Passkey 管理
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [passkeysLoading, setPasskeysLoading] = useState(false);
  const [passkeysError, setPasskeysError] = useState('');
  const [passkeyDeleting, setPasskeyDeleting] = useState('');

  // 安全：授权设备（活跃会话）
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [sessionsTtl, setSessionsTtl] = useState(0);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState('');
  const [sessionBusy, setSessionBusy] = useState('');
  const [othersBusy, setOthersBusy] = useState(false);

  const accountArgs = useCallback((): Record<string, any> => {
    const args: Record<string, any> = {};
    if (activeIndex !== null) args.account_index = activeIndex;
    return args;
  }, [activeIndex]);

  const loadMe = useCallback(async () => {
    setMeLoading(true);
    setMeError('');
    const res = await control<SelfProfile>('get_me', accountArgs());
    setMeLoading(false);
    if (!res.ok) {
      setMeError(res.error || 'unknown');
      return;
    }
    const profile = res.result || {};
    setMe(profile);
    const [firstName, lastName] = splitFullName(profile.name || '');
    setFirstNameInput(firstName);
    setLastNameInput(lastName);
    setAboutInput(profile.about || '');
    setUsernameInput(profile.username || '');
    if (profile.birthday) setProfileBirthday(profile.birthday);
  }, [accountArgs]);

  const loadPrivacy = useCallback(async () => {
    setPrivacyLoading(true);
    setPrivacyError('');
    const res = await control<{ settings?: Record<string, PrivacyRule> }>('get_privacy_settings', accountArgs(), 40);
    setPrivacyLoading(false);
    if (!res.ok) {
      setPrivacyError(res.error || 'unknown');
      return;
    }
    setPrivacy(res.result?.settings || {});
  }, [accountArgs]);

  const loadPrivacyCandidates = useCallback(async () => {
    setCandidatesLoading(true);
    setCandidatesError('');
    try {
      const items = await fetchPrivacyCandidates(activeIndex);
      setPrivacyCandidates(items);
      setCandidatesLoaded(true);
    } catch (err) {
      setCandidatesError(err instanceof Error ? err.message : 'unknown');
    } finally {
      setCandidatesLoading(false);
    }
  }, [activeIndex]);

  useEffect(() => {
    setAvatarVersion('');
    setProfileBirthday(undefined);
    setBirthdayValue(null);
    setPhotos([]);
    setPrivacy(null);
    setEditKey(null);
    setPrivacyCandidates([]);
    setCandidatesError('');
    setCandidatesLoaded(false);
    setBlocked(null);
    setBlockedError('');
    setBlockInput('');
    setFolders(null);
    setFoldersError('');
    setSelectedFolder(null);
    setFolderChats([]);
    setFolderChatsError('');
    setPwdState(null);
    setPwdError('');
    setPwdModal(null);
    setEmailModal(false);
    setEmailCodeModal(false);
    setLoginEmailModal(false);
    setPasskeys([]);
    setPasskeysError('');
    setSessions([]);
    setSessionsTtl(0);
    setSessionsError('');
    setSignUpNotify(null);
    setSignUpNotifyError('');
    setEmojiStatusScope('default');
    setMySets(null);
    setMySetsError('');
    setArchivedSets(null);
    setArchivedError('');
    setArchivedOffsetInput('');
    setCloseFriendsInput('');
    setCloseFriendsError('');
    setCloseFriendsResult(null);
    setAvailableReactions(null);
    setTagReactions(null);
  }, [activeIndex]);

  useEffect(() => {
    void loadMe();
  }, [loadMe, reloadKey]);

  const loadSignUpNotify = useCallback(async () => {
    setSignUpNotifyLoading(true);
    setSignUpNotifyError('');
    const res = await control<{ enabled?: boolean }>('get_contact_sign_up_notification', accountArgs(), 20);
    setSignUpNotifyLoading(false);
    if (!res.ok) {
      setSignUpNotifyError(
        t('contactSignUp.loadFailed', { error: res.error || t('common:common.unknownError') }),
      );
      return;
    }
    setSignUpNotify({ enabled: Boolean(res.result?.enabled) });
  }, [accountArgs, t]);

  const toggleSignUpNotify = async (enabled: boolean) => {
    setSignUpNotifySaving(true);
    const res = await control<any>(
      'set_contact_sign_up_notification',
      { ...accountArgs(), silent: enabled },
      20,
    );
    setSignUpNotifySaving(false);
    if (!res.ok) {
      antdMessage.error(t('contactSignUp.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    antdMessage.success(res.result?.silent ? t('contactSignUp.on') : t('contactSignUp.off'));
    void loadSignUpNotify();
  };

  useEffect(() => {
    if (tab === 'privacy') {
      void loadPrivacy();
      void loadPrivacyCandidates();
      void loadSignUpNotify();
    }
  }, [tab, loadPrivacy, loadPrivacyCandidates, loadSignUpNotify, reloadKey]);

  const loadBlocked = useCallback(async () => {
    setBlockedLoading(true);
    setBlockedError('');
    const res = await control<{ blocked?: BlockedUser[] }>('list_blocked', { ...accountArgs(), limit: 100 }, 30);
    setBlockedLoading(false);
    if (!res.ok) {
      setBlockedError(t('blocked.loadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setBlocked(res.result?.blocked || []);
  }, [accountArgs, t]);

  useEffect(() => {
    if (tab === 'blocked') void loadBlocked();
  }, [tab, loadBlocked, blockedReload, reloadKey]);

  const loadFolders = useCallback(async () => {
    setFoldersLoading(true);
    setFoldersError('');
    const res = await control<{ folders?: ChatFolder[] }>('list_folders', accountArgs(), 25);
    setFoldersLoading(false);
    if (!res.ok) {
      setFoldersError(t('folders.loadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const items = res.result?.folders || [];
    setFolders(items);
    setSelectedFolder((prev) => {
      if (prev !== null && items.some((item) => item.folder_id === prev)) return prev;
      return items.length ? items[0].folder_id : null;
    });
  }, [accountArgs, t]);

  useEffect(() => {
    if (tab === 'folders') void loadFolders();
  }, [tab, loadFolders, reloadKey]);

  const loadFolderChats = useCallback(async () => {
    if (selectedFolder === null) {
      setFolderChats([]);
      setFolderChatsTotal(0);
      return;
    }
    setFolderChatsLoading(true);
    setFolderChatsError('');
    const res = await control<{ chats?: Chat[]; total?: number }>(
      'get_folder_chats',
      { ...accountArgs(), folder_id: selectedFolder, limit: 50, fetch: true },
      35,
    );
    setFolderChatsLoading(false);
    if (!res.ok) {
      setFolderChatsError(t('folders.chatsFailed', { error: res.error || t('common:common.unknownError') }));
      setFolderChats([]);
      setFolderChatsTotal(0);
      return;
    }
    const items = res.result?.chats || [];
    setFolderChats(items);
    setFolderChatsTotal(res.result?.total ?? items.length);
  }, [accountArgs, selectedFolder, t]);

  useEffect(() => {
    if (tab === 'folders') void loadFolderChats();
  }, [tab, loadFolderChats, folderChatsReload]);

  const loadPasswordState = useCallback(async () => {
    setPwdLoading(true);
    setPwdError('');
    const res = await control<PasswordState>('get_password_state', accountArgs(), 25);
    setPwdLoading(false);
    if (!res.ok) {
      setPwdError(t('security.twoFA.loadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setPwdState(res.result || {});
  }, [accountArgs, t]);

  const loadPasskeys = useCallback(async () => {
    setPasskeysLoading(true);
    setPasskeysError('');
    const res = await control<{ passkeys?: PasskeyItem[] }>('passkey_list', accountArgs(), 25);
    setPasskeysLoading(false);
    if (!res.ok) {
      setPasskeysError(t('security.passkeys.loadFailed', { error: res.error || t('common:common.unknownError') }));
      setPasskeys([]);
      return;
    }
    setPasskeys(res.result?.passkeys || []);
  }, [accountArgs, t]);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError('');
    const res = await control<{ sessions?: ActiveSession[]; authorization_ttl_days?: number }>(
      'get_active_sessions',
      accountArgs(),
      25,
    );
    setSessionsLoading(false);
    if (!res.ok) {
      setSessionsError(t('security.devices.loadFailed', { error: res.error || t('common:common.unknownError') }));
      setSessions([]);
      return;
    }
    setSessions(res.result?.sessions || []);
    setSessionsTtl(res.result?.authorization_ttl_days || 0);
  }, [accountArgs, t]);

  useEffect(() => {
    if (tab === 'security') {
      void loadPasswordState();
      void loadPasskeys();
      void loadSessions();
    }
  }, [tab, loadPasswordState, loadPasskeys, loadSessions, reloadKey]);

  const blockUser = async () => {
    const user = blockInput.trim();
    if (!user) {
      antdMessage.warning(t('blocked.userRequired'));
      return;
    }
    setBlockBusy(true);
    const res = await control<{ name?: string; username?: string; user_id?: string }>(
      'block_user',
      { ...accountArgs(), user },
      35,
    );
    setBlockBusy(false);
    if (!res.ok) {
      antdMessage.error(t('blocked.blockFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const name = res.result?.name || (res.result?.username ? `@${res.result.username}` : res.result?.user_id || user);
    antdMessage.success(t('blocked.blockOk', { name }));
    setBlockInput('');
    setBlockedReload((n) => n + 1);
  };

  const unblockUser = async (row: BlockedUser) => {
    const name = row.title || (row.username ? `@${row.username}` : row.user_id || row.chat_id);
    const ok = await confirm({
      title: t('blocked.unblockTitle'),
      message: t('blocked.unblockMessage', { name }),
    });
    if (!ok) return;
    const user = row.user_id || row.chat_id;
    setUnblockBusy(user);
    const res = await control('unblock_user', { ...accountArgs(), user }, 35);
    setUnblockBusy('');
    if (!res.ok) {
      antdMessage.error(t('blocked.unblockFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    antdMessage.success(t('blocked.unblockOk'));
    setBlockedReload((n) => n + 1);
  };

  const applyProfileResult = (result: SelfProfile) => {
    setMe((prev) => ({ ...(prev || {}), ...result }));
    if (result.name !== undefined) {
      const [firstName, lastName] = splitFullName(result.name);
      setFirstNameInput(firstName);
      setLastNameInput(lastName);
    }
    if (result.username !== undefined) setUsernameInput(result.username);
    if (result.about !== undefined) setAboutInput(result.about);
    if (result.birthday) {
      setProfileBirthday(result.birthday);
      if (result.birthday.year) {
        setBirthdayValue(dayjs(`${result.birthday.year}-${pad2(result.birthday.month)}-${pad2(result.birthday.day)}`));
      }
    } else if (result.cleared) {
      setProfileBirthday(undefined);
      setBirthdayValue(null);
    }
  };

  const saveProfile = async () => {
    const firstName = firstNameInput.trim();
    const lastName = lastNameInput.trim();
    if (!firstName) {
      antdMessage.warning(t('profile.firstNameRequired'));
      return;
    }
    setSavingProfile(true);
    const res = await control<SelfProfile>(
      'update_profile',
      { ...accountArgs(), first_name: firstName, last_name: lastName, about: aboutInput },
      35,
    );
    setSavingProfile(false);
    if (!res.ok) {
      antdMessage.error(t('profile.saveProfileFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyProfileResult(res.result || {});
    antdMessage.success(t('profile.savedProfile'));
    bumpReload();
  };

  const saveUsername = async () => {
    const username = usernameInput.trim().replace(/^@+/, '');
    if (username === (me?.username || '')) {
      antdMessage.info(t('profile.usernameUnchanged'));
      return;
    }
    if (!username) {
      const ok = await confirm({
        title: t('profile.removeUsernameConfirmTitle'),
        message: t('profile.removeUsernameConfirmMessage'),
        danger: true,
      });
      if (!ok) return;
    }
    setSavingUsername(true);
    const res = await control<SelfProfile>('update_username', { ...accountArgs(), username }, 35);
    setSavingUsername(false);
    if (!res.ok) {
      antdMessage.error(t('profile.saveUsernameFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyProfileResult(res.result || {});
    antdMessage.success(t('profile.savedUsername'));
    bumpReload();
  };

  const saveBirthday = async () => {
    if (!birthdayValue) {
      antdMessage.warning(t('profile.birthdayRequired'));
      return;
    }
    setSavingBirthday(true);
    const res = await control<SelfProfile>(
      'update_birthday',
      {
        ...accountArgs(),
        day: birthdayValue.date(),
        month: birthdayValue.month() + 1,
        year: birthdayValue.year(),
      },
      35,
    );
    setSavingBirthday(false);
    if (!res.ok) {
      antdMessage.error(t('profile.saveBirthdayFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyProfileResult(res.result || {});
    antdMessage.success(t('profile.savedBirthday'));
  };

  const clearBirthday = async () => {
    const ok = await confirm({
      title: t('profile.clearBirthdayConfirmTitle'),
      message: t('profile.clearBirthdayConfirmMessage'),
      danger: true,
    });
    if (!ok) return;
    setSavingBirthday(true);
    const res = await control<SelfProfile>('update_birthday', { ...accountArgs(), clear: true }, 35);
    setSavingBirthday(false);
    if (!res.ok) {
      antdMessage.error(t('profile.saveBirthdayFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyProfileResult({ ...(res.result || {}), cleared: true });
    antdMessage.success(t('profile.clearedBirthday'));
  };

  const loadPhotos = useCallback(async () => {
    if (!me?.user_id) return;
    setPhotosLoading(true);
    setPhotosError('');
    const res = await control<{ photos?: UserPhoto[]; total?: number }>(
      'get_user_photos',
      { ...accountArgs(), user: me.user_id, limit: 30 },
      35,
    );
    setPhotosLoading(false);
    if (!res.ok) {
      setPhotosError(t('profile.albumFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setPhotos(res.result?.photos || []);
    setPhotosTotal(res.result?.total ?? res.result?.photos?.length ?? 0);
  }, [accountArgs, me?.user_id, t]);

  const openAlbum = () => {
    setAlbumOpen(true);
    void loadPhotos();
  };

  const setPhotoById = async (photoId: string) => {
    const ok = await confirm({
      title: t('profile.setPhotoConfirmTitle'),
      message: t('profile.setPhotoConfirmMessage', { id: photoId }),
    });
    if (!ok) return;
    setPhotoBusy(photoId);
    const res = await control<{ photo_id?: string }>('set_profile_photo', { ...accountArgs(), photo_id: photoId }, 60);
    setPhotoBusy('');
    if (!res.ok) {
      antdMessage.error(t('profile.setPhotoFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setAvatarVersion(res.result?.photo_id || photoId);
    antdMessage.success(t('profile.setPhotoOk'));
    bumpReload();
  };

  const uploadPhoto = async () => {
    const path = uploadPath.trim();
    if (!path) {
      antdMessage.warning(t('profile.uploadRequired'));
      return;
    }
    const ok = await confirm({
      title: t('profile.uploadConfirmTitle'),
      message: t('profile.uploadConfirmMessage', { path }),
    });
    if (!ok) return;
    setPhotoBusy('upload');
    const res = await control<{ photo_id?: string }>('set_profile_photo', { ...accountArgs(), file_path: path }, 70);
    setPhotoBusy('');
    if (!res.ok) {
      antdMessage.error(t('profile.setPhotoFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setAvatarVersion(res.result?.photo_id || `upload-${Date.now()}`);
    setUploadPath('');
    antdMessage.success(t('profile.setPhotoOk'));
    bumpReload();
  };

  const removePhoto = async () => {
    const ok = await confirm({
      title: t('profile.removePhotoConfirmTitle'),
      message: t('profile.removePhotoConfirmMessage'),
      danger: true,
    });
    if (!ok) return;
    setPhotoBusy('remove');
    const res = await control('remove_profile_photo', accountArgs(), 35);
    setPhotoBusy('');
    if (!res.ok) {
      antdMessage.error(t('profile.removePhotoFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setAvatarVersion('removed');
    antdMessage.success(t('profile.removePhotoOk'));
    bumpReload();
  };

  const openPrivacyEdit = (key: string) => {
    const rule = privacy?.[key];
    const meta = PRIVACY_META[key] || EMPTY_PRIVACY_META;
    const option = rule?.option || 'everyone';
    setEditKey(key);
    setPOption(option);
    setPAllow((rule?.allow_users || []).map(userRefToInput).filter(Boolean));
    setPExclude((rule?.exclude_users || []).map(userRefToInput).filter(Boolean));
    // Telegram 行为：从「所有人」切到更严格选项时，默认建议保留 Premium / Mini Apps 例外
    setPAllowPremiums(meta.allowPremiums ? (option === 'everyone' ? true : Boolean(rule?.allow_premiums)) : false);
    setPAllowMiniapps(meta.allowMiniApps ? (option === 'everyone' ? true : Boolean(rule?.allow_miniapps)) : false);
    setPExcludeMiniapps(meta.allowMiniApps === 'both' ? Boolean(rule?.exclude_miniapps) : false);
    setPFindOption((privacy?.added_by_phone?.option as PrivacyOption) || 'everyone');
    setPError('');
    if (!candidatesLoaded && !candidatesLoading) void loadPrivacyCandidates();
  };

  const changePAllow = (values: string[]) => {
    setPAllow(values);
    setPExclude((prev) => prev.filter((item) => !values.includes(item)));
  };

  const changePExclude = (values: string[]) => {
    setPExclude(values);
    setPAllow((prev) => prev.filter((item) => !values.includes(item)));
  };

  const savePrivacy = async () => {
    if (!editKey) return;
    const key = editKey;
    const meta = PRIVACY_META[key] || EMPTY_PRIVACY_META;
    const clean = (list: string[]) => list.map((item) => item.trim()).filter(Boolean);
    setPSaving(true);
    setPError('');
    const fail = (error: string) => {
      const message = t('privacy.saveFailed', { error });
      setPError(message);
      antdMessage.error(message);
      setPSaving(false);
    };

    if (meta.exceptionMode === 'allow-only') {
      // 免付费消息：只编辑「始终允许」名单，保留原有 option / 排除名单（与 Telegram Remove Fee 一致）
      const current = privacy?.[key];
      const args: Record<string, any> = {
        ...accountArgs(),
        key,
        option: current?.option || 'everyone',
        allow_users: clean(pAllow),
        exclude_users: (current?.exclude_users || []).map(userRefToInput).filter(Boolean),
        allow_premiums: false,
        allow_miniapps: false,
        exclude_miniapps: false,
      };
      const res = await control<{ key?: string; setting?: PrivacyRule }>('set_privacy_setting', args, 40);
      if (!res.ok) return fail(res.error || t('common:common.unknownError'));
      const setting: PrivacyRule = res.result?.setting || { option: args.option };
      setPrivacy((prev) => ({ ...(prev || {}), [key]: setting }));
      setPSaving(false);
      setEditKey(null);
      antdMessage.success(t('privacy.saved'));
      return;
    }

    // 与 Telegram EditPrivacyBox 一致：选项为「所有人」时忽略「始终允许」，为「没有人」时忽略「始终排除」
    const args: Record<string, any> = {
      ...accountArgs(),
      key,
      option: pOption,
      allow_users: [],
      exclude_users: [],
    };
    if (pOption !== 'everyone') {
      args.allow_users = clean(pAllow);
      if (meta.allowPremiums) args.allow_premiums = pAllowPremiums;
      if (meta.allowMiniApps) args.allow_miniapps = pAllowMiniapps;
    }
    if (pOption !== 'nobody') {
      args.exclude_users = clean(pExclude);
      if (meta.allowMiniApps === 'both') args.exclude_miniapps = pExcludeMiniapps;
    }
    const res = await control<{ key?: string; setting?: PrivacyRule }>('set_privacy_setting', args, 40);
    if (!res.ok) return fail(res.error || t('common:common.unknownError'));
    const setting: PrivacyRule = res.result?.setting || { option: pOption };
    setPrivacy((prev) => ({ ...(prev || {}), [key]: setting }));

    // 手机号设为「没有人」时，同时保存弹窗内的「谁可以通过手机号找到我」（added_by_phone）
    if (meta.includeFindByPhone && pOption === 'nobody') {
      const findRes = await control<{ key?: string; setting?: PrivacyRule }>(
        'set_privacy_setting',
        { ...accountArgs(), key: 'added_by_phone', option: pFindOption, allow_users: [], exclude_users: [] },
        40,
      );
      if (!findRes.ok) {
        const error = findRes.error || t('common:common.unknownError');
        const message = t('privacy.findSaveFailed', { error });
        setPError(message);
        antdMessage.error(message);
        setPSaving(false);
        return;
      }
      const findSetting: PrivacyRule = findRes.result?.setting || { option: pFindOption };
      setPrivacy((prev) => ({ ...(prev || {}), added_by_phone: findSetting }));
    }
    setPSaving(false);
    setEditKey(null);
    antdMessage.success(t('privacy.saved'));
  };

  const privacyCandidateOptions = useMemo<PrivacyCandidateOption[]>(() => {
    const selfId = me?.user_id ? String(me.user_id) : '';
    const options: PrivacyCandidateOption[] = [];
    const seen = new Set<string>();
    for (const item of privacyCandidates) {
      if (item.user_id === selfId || seen.has(item.user_id)) continue;
      seen.add(item.user_id);
      options.push({
        value: item.user_id,
        label: privacyCandidateLabel(item),
        search: [item.name, item.username, item.phone, item.user_id].filter(Boolean).join(' ').toLowerCase(),
        kind: item.contact ? 'contact' : 'recent',
      });
    }
    const rule = editKey ? privacy?.[editKey] : undefined;
    for (const user of [...(rule?.allow_users || []), ...(rule?.exclude_users || [])]) {
      const value = userRefToInput(user);
      if (!value || seen.has(value)) continue;
      seen.add(value);
      options.push({
        value,
        label: userRefLabel(user) || value,
        search: [user.name, user.username, user.user_id, value].filter(Boolean).join(' ').toLowerCase(),
        kind: 'existing',
      });
    }
    return options;
  }, [privacyCandidates, me?.user_id, editKey, privacy]);

  const candidateCount = privacyCandidateOptions.filter((item) => item.kind !== 'existing').length;

  const privacyUserSelect = (value: string[], onChange: (values: string[]) => void, placeholder: string) => (
    <Select
      mode="tags"
      value={value}
      onChange={onChange}
      options={privacyCandidateOptions}
      loading={candidatesLoading}
      showSearch
      allowClear
      placeholder={placeholder}
      tokenSeparators={[',']}
      popupMatchSelectWidth={false}
      filterOption={filterPrivacyCandidate}
      optionRender={(option) => {
        const data = option.data as PrivacyCandidateOption;
        const tag =
          data.kind === 'contact'
            ? t('privacy.candidateContact')
            : data.kind === 'recent'
              ? t('privacy.candidateRecent')
              : '';
        return (
          <Flex align="center" justify="space-between" gap={8}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{data.label}</span>
            {tag && (
              <Tag color={data.kind === 'contact' ? 'blue' : 'default'} style={{ marginInlineEnd: 0 }}>
                {tag}
              </Tag>
            )}
          </Flex>
        );
      }}
      notFoundContent={candidatesLoading ? <Spin size="small" /> : t('privacy.candidatesEmpty')}
    />
  );

  const editMeta = editKey ? PRIVACY_META[editKey] || EMPTY_PRIVACY_META : EMPTY_PRIVACY_META;
  const isAllowOnly = editMeta.exceptionMode === 'allow-only';
  const premiumLocked = Boolean(editMeta.premiumOnlyRestricted && !me?.premium);
  const editOptionList = useMemo<PrivacyOption[]>(() => {
    if (isAllowOnly) return [];
    const list: PrivacyOption[] = ['everyone', 'contacts', 'nobody'];
    if (pOption === 'close_friends') list.splice(2, 0, 'close_friends');
    return list;
  }, [isAllowOnly, pOption]);
  const showAlways = isAllowOnly || pOption !== 'everyone';
  const showNever = !isAllowOnly && pOption !== 'nobody';
  const exceptionsHint = editKey
    ? editKey === 'profile_photo'
      ? t(
          `privacy.items.profile_photo.exceptions${
            pOption === 'everyone' ? 'Everyone' : pOption === 'nobody' ? 'Nobody' : 'Contacts'
          }`,
        )
      : t(`privacy.items.${editKey}.exceptions`)
    : '';

  const privacyColumns: TableProps<{ key: string; rule?: PrivacyRule }>['columns'] = [
    {
      title: t('privacy.columnItem'),
      key: 'item',
      render: (_: unknown, row) => (
        <div>
          <Typography.Text strong>{t(`privacy.keys.${row.key}.label`)}</Typography.Text>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t(`privacy.keys.${row.key}.desc`)}
            </Typography.Text>
          </div>
        </div>
      ),
    },
    {
      title: t('privacy.columnValue'),
      key: 'value',
      width: 360,
      render: (_: unknown, row) =>
        row.rule ? (
          <Flex vertical gap={6} align="flex-start">
            <Typography.Text style={{ fontWeight: 500 }}>{privacySummary(row.key, row.rule, t)}</Typography.Text>
            {row.key !== 'no_paid_messages' && <RuleTags rule={row.rule} t={t} />}
          </Flex>
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
    },
    {
      title: t('privacy.columnAction'),
      key: 'action',
      width: 96,
      align: 'right',
      render: (_: unknown, row) => (
        <Button size="small" onClick={() => openPrivacyEdit(row.key)}>
          {t('privacy.edit')}
        </Button>
      ),
    },
  ];

  const privacyRows = useMemo(
    () => PRIVACY_KEYS.map((key) => ({ key, rule: privacy?.[key] })),
    [privacy],
  );

  const loadFavedStickers = useCallback(async () => {
    setFavedLoading(true);
    setFavedError('');
    const res = unwrapMcp<Record<string, any>>(
      await mcpCall('get_faved_stickers', { limit: 50, offset: 0, ...accountArgs() }, 25),
    );
    setFavedLoading(false);
    if (!res.ok) {
      setFavedError(t('stickers.loadFailed', { error: res.error || 'unknown' }));
      return;
    }
    setFavedStickers(res.data || null);
  }, [accountArgs, t]);

  const loadRecentStickers = useCallback(async () => {
    setRecentLoading(true);
    setRecentError('');
    const res = unwrapMcp<Record<string, any>>(
      await mcpCall('get_recent_stickers', { limit: 50, offset: 0, attached: recentAttached, ...accountArgs() }, 25),
    );
    setRecentLoading(false);
    if (!res.ok) {
      setRecentError(t('stickers.loadFailed', { error: res.error || 'unknown' }));
      return;
    }
    setRecentStickers(res.data || null);
  }, [accountArgs, recentAttached, t]);

  const loadReactionSettings = useCallback(async () => {
    setReactionsLoading(true);
    setReactionsError('');
    const base = accountArgs();
    const [topRes, recentRes, notifyRes] = await Promise.all([
      mcpCall('get_top_reactions', { limit: 100, ...base }, 20),
      mcpCall('get_recent_reactions', { limit: 100, ...base }, 20),
      mcpCall('get_reactions_notify_settings', { ...base }, 20),
    ]);
    setReactionsLoading(false);
    const top = unwrapMcp<{ reactions?: any[] }>(topRes);
    const recent = unwrapMcp<{ reactions?: any[] }>(recentRes);
    const notify = unwrapMcp<Record<string, any>>(notifyRes);
    if (!top.ok && !recent.ok && !notify.ok) {
      setReactionsError(
        t('stickers.reactionsFailed', { error: top.error || recent.error || notify.error || 'unknown' }),
      );
      return;
    }
    if (top.ok) setTopReactions(top.data?.reactions || []);
    if (recent.ok) setRecentReactions(recent.data?.reactions || []);
    if (notify.ok && notify.data) {
      const data = notify.data;
      setRnMessages(data.messages_notify_from || 'contacts');
      setRnStories(data.stories_notify_from || 'contacts');
      setRnPolls(data.poll_votes_notify_from || 'contacts');
      setRnPreviews(data.show_previews !== false);
      const soundType = typeof data.sound === 'string' ? data.sound : data.sound?.type;
      setRnSound(soundType === 'none' ? 'none' : 'default');
    }
  }, [accountArgs, t]);

  const loadEmojiStatus = useCallback(async () => {
    setEmojiStatusLoading(true);
    setEmojiStatusError('');
    const res = unwrapMcp<Record<string, any>>(
      await mcpCall('get_emoji_status', { ...accountArgs(), scope: emojiStatusScope }, 25),
    );
    setEmojiStatusLoading(false);
    if (!res.ok) {
      setEmojiStatusError(t('emojiStatus.loadFailed', { error: res.error || 'unknown' }));
      return;
    }
    setEmojiStatus(res.data || null);
  }, [accountArgs, emojiStatusScope, t]);

  useEffect(() => {
    if (tab !== 'stickers') return;
    void loadFavedStickers();
    void loadReactionSettings();
  }, [tab, loadFavedStickers, loadReactionSettings]);

  useEffect(() => {
    if (tab === 'stickers') void loadRecentStickers();
  }, [tab, loadRecentStickers]);

  useEffect(() => {
    if (tab === 'profile') void loadEmojiStatus();
  }, [tab, loadEmojiStatus]);

  const toggleFavSticker = async (documentId: string, unfave = false) => {
    setStickerBusy(`fav:${documentId}`);
    const args: Record<string, any> = { document_id: documentId, ...accountArgs() };
    if (unfave) args.unfave = true;
    const res = unwrapMcp<any>(await mcpCall('fave_sticker', args, 20));
    setStickerBusy('');
    if (!res.ok) {
      antdMessage.error(t('stickers.actionFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(unfave ? t('stickers.unfaved') : t('stickers.faved'));
    void loadFavedStickers();
    if (!unfave) void loadRecentStickers();
  };

  const runToggleStickerSet = async (
    action: 'install' | 'uninstall' | 'archive' | 'unarchive',
    setValue: string,
    opts?: { busyKey?: string; after?: () => void },
  ) => {
    const set = setValue.trim();
    if (!set) {
      antdMessage.warning(t('stickers.setRequired'));
      return;
    }
    const label = t(`stickers.actions.${action}`, { defaultValue: action });
    const ok = await confirm({
      title: t('stickers.setConfirmTitle', { action: label, set }),
      message: t('stickers.setConfirmMessage'),
      confirmText: label,
      danger: action === 'uninstall',
    });
    if (!ok) return;
    const busyKey = opts?.busyKey || `set:${action}`;
    setStickerBusy(busyKey);
    const args: Record<string, any> = { set, ...accountArgs() };
    if (action !== 'install') args[action] = true;
    const res = unwrapMcp<any>(await mcpCall('toggle_sticker_set', args, 25));
    setStickerBusy('');
    if (!res.ok) {
      antdMessage.error(t('stickers.actionFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(t('stickers.setDone', { action: label, set }));
    void loadFavedStickers();
    opts?.after?.();
  };

  const toggleStickerSet = (action: 'install' | 'uninstall' | 'archive' | 'unarchive') =>
    runToggleStickerSet(action, stickerSetInput);

  const runSearchSets = async (append = false) => {
    const query = setSearchQuery.trim();
    if (!query) {
      antdMessage.warning(t('stickers.searchRequired'));
      return;
    }
    setSetSearchLoading(true);
    setSetSearchError('');
    const isEmoji = searchKind === 'emoji';
    const args: Record<string, any> = {
      query,
      exclude_featured: setSearchExcludeFeatured,
      limit: 10,
      ...accountArgs(),
    };
    if (isEmoji) args.stickers_per_set = 5;
    if (append && setSearchData?.sets?.length) args.offset = setSearchData.sets.length;
    const res = unwrapMcp<any>(
      await mcpCall(isEmoji ? 'search_emoji_sticker_sets' : 'search_sticker_sets', args, 30),
    );
    setSetSearchLoading(false);
    if (!res.ok) {
      setSetSearchError(t('stickers.searchFailed', { error: res.error || 'unknown' }));
      if (!append) setSetSearchData(null);
      return;
    }
    const data = res.data || {};
    if (append) {
      setSetSearchData((prev) => ({
        ...data,
        sets: [...(prev?.sets || []), ...(Array.isArray(data.sets) ? data.sets : [])],
      }));
    } else {
      setSetSearchData(data);
    }
  };

  const loadFeaturedSets = async (append = false) => {
    setFeaturedLoading(true);
    setFeaturedError('');
    const isEmoji = featuredKind === 'emoji';
    const isOld = featuredKind === 'old';
    const args: Record<string, any> = { limit: 10, ...accountArgs() };
    if (isEmoji) args.stickers_per_set = 5;
    if (append && featuredSets?.sets?.length) args.offset = featuredSets.sets.length;
    const tool = isEmoji
      ? 'get_featured_emoji_stickers'
      : isOld
        ? 'get_old_featured_stickers'
        : 'get_featured_stickers';
    const res = unwrapMcp<any>(await mcpCall(tool, args, 30));
    setFeaturedLoading(false);
    if (!res.ok) {
      setFeaturedError(t('stickers.featuredFailed', { error: res.error || 'unknown' }));
      if (!append) setFeaturedSets(null);
      return;
    }
    const data = res.data || {};
    if (append) {
      setFeaturedSets((prev) => ({
        ...data,
        sets: [...(prev?.sets || []), ...(Array.isArray(data.sets) ? data.sets : [])],
      }));
    } else {
      setFeaturedSets(data);
    }
  };

  const loadArchivedSets = async (append = false) => {
    setArchivedLoading(true);
    setArchivedError('');
    const args: Record<string, any> = {
      limit: archivedLimit && archivedLimit > 0 ? archivedLimit : 30,
      masks: archivedMasks,
      stickers_per_set: 5,
      ...accountArgs(),
    };
    const offset = archivedOffsetInput.trim();
    if (append) {
      if (archivedSets?.offset_id && String(archivedSets.offset_id) !== '0') args.offset_id = archivedSets.offset_id;
    } else if (offset) {
      args.offset_id = offset;
    }
    const res = unwrapMcp<any>(await mcpCall('get_archived_stickers', args, 30));
    setArchivedLoading(false);
    if (!res.ok) {
      setArchivedError(t('stickers.archivedFailed', { error: res.error || 'unknown' }));
      if (!append) setArchivedSets(null);
      return;
    }
    const data = res.data || {};
    if (append) {
      setArchivedSets((prev) => ({
        ...data,
        sets: [...(prev?.sets || []), ...(Array.isArray(data.sets) ? data.sets : [])],
      }));
    } else {
      setArchivedSets(data);
    }
  };

  const saveCloseFriends = async () => {
    const users = Array.from(
      new Set(
        closeFriendsInput
          .split(/[\s,，;；]+/)
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    );
    if (users.length > 1000) {
      antdMessage.warning(t('closeFriends.tooMany'));
      return;
    }
    const ok = await confirm({
      title: users.length
        ? t('closeFriends.confirmTitle', { n: users.length })
        : t('closeFriends.confirmClearTitle'),
      message: users.length
        ? t('closeFriends.confirmMessage', { n: users.length })
        : t('closeFriends.confirmClearMessage'),
      confirmText: t('closeFriends.save'),
      danger: true,
    });
    if (!ok) return;
    setCloseFriendsSaving(true);
    setCloseFriendsError('');
    const res = unwrapMcp<any>(
      await mcpCall('edit_close_friends', { users, ...accountArgs() }, 25),
    );
    setCloseFriendsSaving(false);
    if (!res.ok) {
      setCloseFriendsError(t('closeFriends.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setCloseFriendsResult(res.data || { users: [], count: 0 });
    antdMessage.success(
      users.length
        ? t('closeFriends.saved', { n: res.data?.count ?? res.data?.users?.length ?? users.length })
        : t('closeFriends.cleared'),
    );
  };

  const loadMySets = async (append = false) => {
    setMySetsLoading(true);
    setMySetsError('');
    const args: Record<string, any> = { limit: 10, stickers_per_set: 5, ...accountArgs() };
    if (append && mySets?.offset_id && String(mySets.offset_id) !== '0') args.offset_id = mySets.offset_id;
    const res = unwrapMcp<any>(await mcpCall('get_my_stickers', args, 30));
    setMySetsLoading(false);
    if (!res.ok) {
      setMySetsError(t('stickers.myFailed', { error: res.error || 'unknown' }));
      if (!append) setMySets(null);
      return;
    }
    const data = res.data || {};
    if (append) {
      setMySets((prev) => ({
        ...data,
        sets: [...(prev?.sets || []), ...(Array.isArray(data.sets) ? data.sets : [])],
      }));
    } else {
      setMySets(data);
    }
  };

  const markFeaturedRead = async () => {
    const ids: string[] = (Array.isArray(featuredSets?.unread) ? featuredSets?.unread : []).map((id: any) =>
      String(id),
    );
    if (!ids.length) return;
    const ok = await confirm({
      title: t('stickers.readFeaturedConfirmTitle'),
      message: t('stickers.readFeaturedConfirmMessage', { n: ids.length }),
      confirmText: t('stickers.readFeatured'),
    });
    if (!ok) return;
    setFeaturedReadBusy(true);
    let marked = 0;
    let failed = '';
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200);
      const res = unwrapMcp<any>(await mcpCall('read_featured_stickers', { ids: chunk, ...accountArgs() }, 25));
      if (!res.ok) {
        failed = res.error || 'unknown';
        break;
      }
      marked += Number(res.data?.count ?? chunk.length);
    }
    setFeaturedReadBusy(false);
    if (failed) {
      antdMessage.error(t('stickers.readFeaturedFailed', { error: failed }));
      return;
    }
    antdMessage.success(t('stickers.readFeaturedDone', { n: marked }));
    void loadFeaturedSets(false);
  };

  const loadAvailableReactions = async () => {
    setAvailableLoading(true);
    setAvailableError('');
    const res = unwrapMcp<any>(await mcpCall('get_available_reactions', { ...accountArgs() }, 25));
    setAvailableLoading(false);
    if (!res.ok) {
      setAvailableError(t('stickers.availableFailed', { error: res.error || 'unknown' }));
      return;
    }
    setAvailableReactions(res.data || {});
  };

  const loadDefaultTagReactions = async () => {
    setTagReactionsLoading(true);
    setTagReactionsError('');
    const res = unwrapMcp<any>(await mcpCall('get_default_tag_reactions', { ...accountArgs() }, 25));
    setTagReactionsLoading(false);
    if (!res.ok) {
      setTagReactionsError(t('stickers.tagReactionsFailed', { error: res.error || 'unknown' }));
      return;
    }
    setTagReactions(res.data || {});
  };

  const saveRecentSticker = async (documentId: string, unsave: boolean, busyKey: string) => {
    const doc = documentId.trim();
    if (!doc) {
      antdMessage.warning(t('stickers.recentIdRequired'));
      return;
    }
    setRecentSaving(busyKey);
    const args: Record<string, any> = { document_id: doc, attached: recentAttached, ...accountArgs() };
    if (unsave) args.unsave = true;
    const res = unwrapMcp<any>(await mcpCall('save_recent_sticker', args, 20));
    setRecentSaving('');
    if (!res.ok) {
      antdMessage.error(t('stickers.actionFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(unsave ? t('stickers.recentRemoved') : t('stickers.recentAdded'));
    void loadRecentStickers();
  };

  const submitSaveGif = async (unsave: boolean) => {
    const doc = gifDocId.trim();
    if (!doc) {
      antdMessage.warning(t('stickers.gifIdRequired'));
      return;
    }
    setGifBusy(true);
    const args: Record<string, any> = { document_id: doc, ...accountArgs() };
    if (unsave) args.unsave = true;
    const res = unwrapMcp<any>(await mcpCall('save_gif', args, 20));
    setGifBusy(false);
    if (!res.ok) {
      antdMessage.error(t('stickers.actionFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(unsave ? t('stickers.gifUnsaved') : t('stickers.gifSaved'));
  };

  const submitDefaultReaction = async () => {
    if (!defaultReaction) {
      antdMessage.warning(t('stickers.reactionRequired'));
      return;
    }
    setReactionBusy('default');
    const res = unwrapMcp<any>(await mcpCall('set_default_reaction', { emoji: defaultReaction, ...accountArgs() }, 20));
    setReactionBusy('');
    if (!res.ok) {
      antdMessage.error(t('stickers.actionFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(t('stickers.defaultReactionSet', { emoji: defaultReaction }));
    void loadReactionSettings();
  };

  const clearRecentReactions = async () => {
    const ok = await confirm({
      title: t('stickers.clearRecentTitle'),
      message: t('stickers.clearRecentMessage'),
      confirmText: t('stickers.clearRecentOk'),
      danger: true,
    });
    if (!ok) return;
    setReactionBusy('clear');
    const res = unwrapMcp<any>(await mcpCall('clear_recent_reactions', { ...accountArgs() }, 20));
    setReactionBusy('');
    if (!res.ok) {
      antdMessage.error(t('stickers.actionFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(t('stickers.recentCleared'));
    void loadReactionSettings();
  };

  const saveReactionsNotify = async () => {
    setReactNotifySaving(true);
    const res = unwrapMcp<any>(
      await mcpCall(
        'set_reactions_notify_settings',
        {
          messages_notify_from: rnMessages,
          stories_notify_from: rnStories,
          poll_votes_notify_from: rnPolls,
          show_previews: rnPreviews,
          sound: rnSound,
          ...accountArgs(),
        },
        20,
      ),
    );
    setReactNotifySaving(false);
    if (!res.ok) {
      antdMessage.error(t('stickers.reactionsSaveFailed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(t('stickers.reactionsSaved'));
    void loadReactionSettings();
  };

  const submitEmojiStatus = async (clear: boolean) => {
    if (!clear && !emojiStatusPick) {
      antdMessage.warning(t('emojiStatus.pickRequired'));
      return;
    }
    const ok = await confirm({
      title: clear ? t('emojiStatus.clearConfirmTitle') : t('emojiStatus.setConfirmTitle'),
      message: clear ? t('emojiStatus.clearConfirmMessage') : t('emojiStatus.setConfirmMessage', { id: emojiStatusPick }),
      confirmText: clear ? t('emojiStatus.clear') : t('emojiStatus.set'),
      danger: clear,
    });
    if (!ok) return;
    setEmojiStatusBusy(true);
    const args: Record<string, any> = { ...accountArgs(), document_id: clear ? 0 : emojiStatusPick };
    const res = unwrapMcp<any>(await mcpCall('set_emoji_status', args, 25));
    setEmojiStatusBusy(false);
    if (!res.ok) {
      antdMessage.error(t('emojiStatus.failed', { error: res.error || 'unknown' }));
      return;
    }
    antdMessage.success(clear ? t('emojiStatus.cleared') : t('emojiStatus.setDone'));
    void loadEmojiStatus();
  };

  const profileHeader = (
    <Card
      title={
        <Flex align="center" gap={8}>
          <UserRound size={16} />
          <span>{t('profile.title')}</span>
        </Flex>
      }
      extra={
        <Button size="small" icon={<RefreshCw size={13} />} loading={meLoading} onClick={() => void loadMe()}>
          {t('refresh')}
        </Button>
      }
    >
      {meError && <Notice tone="bad">{t('loadFailed', { error: meError })}</Notice>}
      {!me && meLoading && (
        <div className="loading-box">
          <Spin size="small" />
          {t('loading')}
        </div>
      )}
      {me && (
        <Flex align="center" wrap gap={16}>
          <ChatAvatar
            chatId={me.user_id}
            title={me.name}
            type="user"
            accountIndex={activeIndex}
            size={76}
            version={avatarVersion || undefined}
          />
          <div style={{ flex: 1, minWidth: 240 }}>
            <Flex align="center" wrap gap={8}>
              <Typography.Text strong style={{ fontSize: 18 }}>
                {me.name || me.user_id}
              </Typography.Text>
              {me.username ? (
                <Typography.Text type="secondary">@{me.username}</Typography.Text>
              ) : (
                <Typography.Text type="secondary">{t('profile.noUsername')}</Typography.Text>
              )}
              {me.verified && <Tag color="blue">{t('profile.verified')}</Tag>}
              {me.premium && <Tag color="gold">{t('profile.premium')}</Tag>}
              {me.is_self && <Tag>{t('profile.self')}</Tag>}
              {me.bot && <Tag>{t('profile.bot')}</Tag>}
            </Flex>
            <Flex wrap gap={16} style={{ marginTop: 6 }}>
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {t('profile.userId')}: <span className="mono">{me.user_id || '—'}</span>
              </Typography.Text>
              {me.phone && (
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('profile.phone')}: <span className="mono">+{me.phone}</span>
                </Typography.Text>
              )}
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {t('profile.status')}: {me.online ? t('profile.online') : t('profile.offline')}
                {me.status && me.status !== 'unknown' ? ` · ${me.status}` : ''}
              </Typography.Text>
            </Flex>
            <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block', marginTop: 4 }}>
              {me.about || t('profile.aboutEmpty')}
            </Typography.Text>
          </div>
        </Flex>
      )}
      <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 10 }}>
        {t('profile.subtitle')}
      </Typography.Text>
    </Card>
  );

  const profileEdit = (
    <Row gutter={[14, 14]}>
      <Col xs={24} xl={13}>
        <Card title={t('profile.editTitle')}>
          <Form layout="vertical" requiredMark={false} component={false}>
            <Row gutter={12}>
              <Col xs={24} md={12}>
                <Form.Item label={t('profile.firstName')} extra={t('profile.firstNameHint')} style={{ marginBottom: 14 }}>
                  <Input
                    value={firstNameInput}
                    onChange={(event) => setFirstNameInput(event.target.value)}
                    placeholder="First name"
                    disabled={!me}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item label={t('profile.lastName')} extra={t('profile.lastNameHint')} style={{ marginBottom: 14 }}>
                  <Input
                    value={lastNameInput}
                    onChange={(event) => setLastNameInput(event.target.value)}
                    placeholder="Last name"
                    disabled={!me}
                  />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item label={t('profile.about')} extra={t('profile.aboutHint')} style={{ marginBottom: 14 }}>
              <Input.TextArea
                rows={3}
                maxLength={70}
                showCount
                value={aboutInput}
                onChange={(event) => setAboutInput(event.target.value)}
                disabled={!me}
              />
            </Form.Item>
            <Button type="primary" icon={<Save size={14} />} loading={savingProfile} disabled={!me} onClick={() => void saveProfile()}>
              {t('profile.saveProfile')}
            </Button>
          </Form>
          <Divider style={{ margin: '16px 0 12px' }} />
          <Form layout="vertical" requiredMark={false} component={false}>
            <Form.Item label={t('profile.username')} extra={t('profile.usernameHint')} style={{ marginBottom: 10 }}>
              <Input
                addonBefore="@"
                value={usernameInput}
                onChange={(event) => setUsernameInput(event.target.value.replace(/^@+/, ''))}
                placeholder={t('profile.usernamePlaceholder')}
                disabled={!me}
              />
            </Form.Item>
            <Button icon={<Save size={14} />} loading={savingUsername} disabled={!me} onClick={() => void saveUsername()}>
              {t('profile.saveUsername')}
            </Button>
          </Form>
        </Card>
      </Col>
      <Col xs={24} xl={11}>
        <Card title={t('profile.photoTitle')}>
          <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block' }}>
            {t('profile.photoHint')}
          </Typography.Text>
          <Flex wrap gap={8} style={{ marginTop: 12 }}>
            <Button icon={<Camera size={14} />} onClick={openAlbum} disabled={!me}>
              {t('profile.album')}
            </Button>
            <Button danger icon={<Trash2 size={14} />} loading={photoBusy === 'remove'} onClick={() => void removePhoto()} disabled={!me}>
              {t('profile.removePhoto')}
            </Button>
          </Flex>
          <Divider style={{ margin: '14px 0 12px' }} />
          <Typography.Text strong style={{ fontSize: 13 }}>
            {t('profile.uploadTitle')}
          </Typography.Text>
          <Flex gap={8} style={{ marginTop: 8 }}>
            <Input
              value={uploadPath}
              onChange={(event) => setUploadPath(event.target.value)}
              placeholder={t('profile.uploadPlaceholder')}
              disabled={!me}
            />
            <Button icon={<Upload size={14} />} loading={photoBusy === 'upload'} onClick={() => void uploadPhoto()} disabled={!me}>
              {t('profile.upload')}
            </Button>
          </Flex>
        </Card>
        <Card title={t('profile.birthdayTitle')} style={{ marginTop: 14 }}>
          <Flex wrap gap={8} align="center">
            <DatePicker
              value={birthdayValue}
              onChange={(value) => setBirthdayValue(value)}
              placeholder={t('profile.birthdayPlaceholder')}
              format="YYYY-MM-DD"
              allowClear
              disabled={!me}
            />
            <Button type="primary" icon={<Save size={14} />} loading={savingBirthday} onClick={() => void saveBirthday()} disabled={!me}>
              {t('profile.saveBirthday')}
            </Button>
            <Button danger loading={savingBirthday} onClick={() => void clearBirthday()} disabled={!me}>
              {t('profile.clearBirthday')}
            </Button>
          </Flex>
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12.5, marginTop: 10 }}>
            {profileBirthday
              ? t('profile.birthdayCurrent', { date: formatBirthday(profileBirthday) })
              : t('profile.birthdayUnknown')}
          </Typography.Text>
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
            {t('profile.birthdayHint')}
          </Typography.Text>
        </Card>
        <Card
          title={
            <Flex align="center" gap={8}>
              <Smile size={15} />
              <span>{t('emojiStatus.title')}</span>
            </Flex>
          }
          style={{ marginTop: 14 }}
          extra={
            <Button
              size="small"
              type="link"
              icon={<RefreshCw size={12} />}
              loading={emojiStatusLoading}
              style={{ padding: 0 }}
              onClick={() => void loadEmojiStatus()}
            >
              {t('refresh')}
            </Button>
          }
        >
          {emojiStatusError && <Alert type="error" showIcon message={emojiStatusError} style={{ marginBottom: 10 }} />}
          {emojiStatusLoading && !emojiStatus ? (
            <div className="loading-box">
              <Spin size="small" />
              {t('loading')}
            </div>
          ) : emojiStatus ? (
            <Flex vertical gap={10}>
              <Flex wrap gap={6} align="center">
                <Tag color={emojiStatus.has_status ? 'green' : 'default'}>
                  {emojiStatus.has_status ? t('emojiStatus.hasStatus') : t('emojiStatus.noStatus')}
                </Tag>
                {emojiStatus.has_status && emojiStatus.document_id && (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t('emojiStatus.currentId')}: <span className="mono">{emojiStatus.document_id}</span>
                  </Typography.Text>
                )}
                <Tag>{t('emojiStatus.count', { n: emojiStatus.count ?? (emojiStatus.statuses || []).length })}</Tag>
              </Flex>
              <Flex gap={8} wrap align="center">
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {t('emojiStatus.scopeLabel')}
                </Typography.Text>
                <Select
                  size="small"
                  style={{ width: 240 }}
                  value={emojiStatusScope}
                  onChange={(value) => setEmojiStatusScope(value)}
                  options={(['default', 'recent', 'channel_default', 'collectible'] as const).map((value) => ({
                    value,
                    label: `${t(`emojiStatus.scopes.${value}`)} (${value})`,
                  }))}
                />
                {emojiStatus.scope && <Tag color="blue">{String(emojiStatus.scope)}</Tag>}
              </Flex>
              <Flex gap={8} wrap align="center">
                <Select
                  showSearch
                  style={{ flex: '1 1 220px', minWidth: 200 }}
                  value={emojiStatusPick || undefined}
                  onChange={(value) => setEmojiStatusPick(value)}
                  placeholder={t('emojiStatus.pickPlaceholder')}
                  optionFilterProp="label"
                  options={(emojiStatus.statuses || []).map((item: any) => {
                    const id = String(item.document_id ?? item.collectible_id ?? '');
                    return { value: id, label: item.title ? `${item.title} · ${id}` : id };
                  })}
                  notFoundContent={<Empty title={t('emojiStatus.emptyTitle')} />}
                />
                <Button
                  type="primary"
                  icon={<Save size={14} />}
                  loading={emojiStatusBusy}
                  disabled={!emojiStatusPick}
                  onClick={() => void submitEmojiStatus(false)}
                >
                  {t('emojiStatus.set')}
                </Button>
                <Button danger loading={emojiStatusBusy} onClick={() => void submitEmojiStatus(true)}>
                  {t('emojiStatus.clear')}
                </Button>
              </Flex>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {t('emojiStatus.hint')}
              </Typography.Text>
            </Flex>
          ) : null}
        </Card>
      </Col>
    </Row>
  );

  const privacyTab = (
    <Flex vertical gap={14}>
      <Card
        title={
          <Flex align="center" gap={8}>
            <ShieldCheck size={16} />
            <span>{t('privacy.title')}</span>
          </Flex>
        }
        extra={
          <Button
            size="small"
            icon={<RefreshCw size={13} />}
            loading={privacyLoading}
            onClick={() => {
              void loadPrivacy();
              void loadPrivacyCandidates();
            }}
          >
            {t('refresh')}
          </Button>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block', marginBottom: 12 }}>
          {t('privacy.subtitle')}
        </Typography.Text>
        {privacyError && <Notice tone="bad">{t('privacy.loadFailed', { error: privacyError })}</Notice>}
        {!privacy && privacyLoading && (
          <div className="loading-box">
            <Spin size="small" />
            {t('privacy.loading')}
          </div>
        )}
        {!privacy && !privacyLoading && !privacyError && <Empty title={t('privacy.empty')} />}
        {privacy && (
          <Table<{ key: string; rule?: PrivacyRule }>
            size="small"
            rowKey="key"
            pagination={false}
            loading={privacyLoading}
            dataSource={privacyRows}
            columns={privacyColumns}
          />
        )}
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <ShieldCheck size={16} />
            <span>{t('contactSignUp.title')}</span>
          </Flex>
        }
        extra={
          <Button
            size="small"
            icon={<RefreshCw size={13} />}
            loading={signUpNotifyLoading}
            onClick={() => void loadSignUpNotify()}
          >
            {t('refresh')}
          </Button>
        }
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
          {t('contactSignUp.hint')}
        </Typography.Paragraph>
        {signUpNotifyError && <Notice tone="bad">{signUpNotifyError}</Notice>}
        {signUpNotify ? (
          <Flex vertical gap={8}>
            <Flex align="center" gap={8} wrap>
              <Switch
                checked={Boolean(signUpNotify.enabled)}
                loading={signUpNotifySaving}
                onChange={(checked) => void toggleSignUpNotify(checked)}
              />
              <span>{t('contactSignUp.label')}</span>
              <Tag color={signUpNotify.enabled ? 'green' : 'default'}>
                {signUpNotify.enabled ? t('contactSignUp.enabled') : t('contactSignUp.disabled')}
              </Tag>
            </Flex>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('contactSignUp.paramHint')}
            </Typography.Text>
          </Flex>
        ) : signUpNotifyLoading ? (
          <div className="loading-box">
            <Spin size="small" />
            {t('loading')}
          </div>
        ) : null}
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <Users size={16} />
            <span>{t('closeFriends.title')}</span>
          </Flex>
        }
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
          {t('closeFriends.hint')}
        </Typography.Paragraph>
        {closeFriendsError && <Alert type="error" showIcon message={closeFriendsError} style={{ marginBottom: 10 }} />}
        <Flex vertical gap={10}>
          <Input.TextArea
            rows={2}
            value={closeFriendsInput}
            onChange={(event) => setCloseFriendsInput(event.target.value)}
            placeholder={t('closeFriends.placeholder')}
          />
          <Flex align="center" gap={8} wrap>
            <Button
              type="primary"
              loading={closeFriendsSaving}
              icon={<Save size={14} />}
              onClick={() => void saveCloseFriends()}
            >
              {t('closeFriends.save')}
            </Button>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('closeFriends.paramHint')}
            </Typography.Text>
          </Flex>
          {closeFriendsResult && (
            <Flex vertical gap={6}>
              <Flex wrap gap={6} align="center">
                <Tag color="green">{t('closeFriends.savedCount', { n: closeFriendsResult.count ?? closeFriendsResult.users?.length ?? 0 })}</Tag>
              </Flex>
              {(closeFriendsResult.users || []).length === 0 ? (
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('closeFriends.emptyResult')}
                </Typography.Text>
              ) : (
                <Flex wrap gap={6}>
                  {(closeFriendsResult.users || []).map((item: any, index: number) => (
                    <Tag key={`${item.user_id || item.username || index}`}>
                      {item.name || (item.username ? `@${item.username}` : '') || item.user_id || '—'}
                      {item.username && item.name ? ` @${item.username}` : ''}
                      {item.user_id ? ` · ${item.user_id}` : ''}
                    </Tag>
                  ))}
                </Flex>
              )}
            </Flex>
          )}
        </Flex>
      </Card>
    </Flex>
  );

  const blockedColumns: TableProps<BlockedUser>['columns'] = [
    {
      title: t('blocked.columns.user'),
      key: 'user',
      render: (_: unknown, row) => {
        const name = row.title || row.username || row.user_id || row.chat_id;
        return (
          <Flex align="center" gap={8} style={{ minWidth: 0 }}>
            <ChatAvatar
              chatId={row.user_id || row.chat_id}
              title={row.title}
              type={row.type || 'user'}
              accountIndex={activeIndex}
              size={28}
            />
            <div style={{ minWidth: 0 }}>
              <div className="ellipsis" style={{ fontWeight: 500 }}>
                {name}
              </div>
              <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                {row.username ? `@${row.username} · ` : ''}
                <span className="mono">{row.user_id || row.chat_id}</span>
              </Typography.Text>
            </div>
          </Flex>
        );
      },
    },
    {
      title: t('blocked.columns.type'),
      dataIndex: 'type',
      key: 'type',
      width: 100,
      render: (type?: string) => <Tag style={{ marginInlineEnd: 0 }}>{chatTypeLabel(type || 'user')}</Tag>,
    },
    {
      title: t('blocked.columns.date'),
      dataIndex: 'date',
      key: 'date',
      width: 160,
      render: (date?: number) =>
        date ? (
          <span className="mono" style={{ fontSize: 12 }}>
            {fmtTime(date)}
          </span>
        ) : (
          '—'
        ),
    },
    {
      title: t('blocked.columns.action'),
      key: 'action',
      width: 110,
      align: 'right',
      render: (_: unknown, row) => {
        const user = row.user_id || row.chat_id;
        return (
          <Button size="small" danger loading={unblockBusy === user} onClick={() => void unblockUser(row)}>
            {t('blocked.unblock')}
          </Button>
        );
      },
    },
  ];

  const blockedTab = (
    <Card
      title={
        <Flex align="center" gap={8}>
          <Ban size={16} />
          <span>{t('blocked.title')}</span>
        </Flex>
      }
      extra={
        <Button
          size="small"
          icon={<RefreshCw size={13} />}
          loading={blockedLoading}
          onClick={() => setBlockedReload((n) => n + 1)}
        >
          {t('refresh')}
        </Button>
      }
    >
      <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block' }}>
        {t('blocked.subtitle')}
      </Typography.Text>
      <Flex wrap gap={8} align="center" style={{ marginTop: 12 }}>
        <Input
          value={blockInput}
          onChange={(event) => setBlockInput(event.target.value)}
          onPressEnter={() => void blockUser()}
          placeholder={t('blocked.userPlaceholder')}
          style={{ width: 280 }}
          allowClear
        />
        <Button type="primary" icon={<Ban size={14} />} loading={blockBusy} onClick={() => void blockUser()}>
          {t('blocked.add')}
        </Button>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('blocked.addHint')}
        </Typography.Text>
      </Flex>
      {blockedError && (
        <div style={{ marginTop: 12 }}>
          <Notice tone="bad">{blockedError}</Notice>
        </div>
      )}
      {!blocked && blockedLoading && (
        <div className="loading-box">
          <Spin size="small" />
          {t('blocked.loading')}
        </div>
      )}
      {blocked && blocked.length === 0 && !blockedLoading && (
        <div style={{ marginTop: 12 }}>
          <Empty title={t('blocked.empty')} />
        </div>
      )}
      {blocked && blocked.length > 0 && (
        <Table<BlockedUser>
          size="small"
          rowKey={(row) => row.chat_id || row.user_id || ''}
          loading={blockedLoading}
          pagination={false}
          columns={blockedColumns}
          dataSource={blocked}
          style={{ marginTop: 12 }}
          scroll={{ x: 520 }}
        />
      )}
    </Card>
  );

  const folderRules = (folder: ChatFolder): string[] =>
    (folder.rules || []).map((rule) => t(`folders.rules.${rule}`, { defaultValue: rule }));

  const foldersTab = (
    <Card
      title={
        <Flex align="center" gap={8}>
          <FolderOpen size={16} />
          <span>{t('folders.title')}</span>
        </Flex>
      }
      extra={
        <Button size="small" icon={<RefreshCw size={13} />} loading={foldersLoading} onClick={() => void loadFolders()}>
          {t('refresh')}
        </Button>
      }
    >
      <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block' }}>
        {t('folders.subtitle')}
      </Typography.Text>
      {foldersError && (
        <div style={{ marginTop: 10 }}>
          <Notice tone="bad">{foldersError}</Notice>
        </div>
      )}
      {!folders && foldersLoading && (
        <div className="loading-box">
          <Spin size="small" />
          {t('folders.loading')}
        </div>
      )}
      {folders && folders.length === 0 && !foldersLoading && (
        <div style={{ marginTop: 12 }}>
          <Empty title={t('folders.empty')} />
        </div>
      )}
      {folders && folders.length > 0 && (
        <Row gutter={[14, 14]} style={{ marginTop: 12 }}>
          <Col xs={24} md={9} xl={8}>
            <List
              size="small"
              bordered
              dataSource={folders}
              rowKey={(folder) => String(folder.folder_id)}
              renderItem={(folder) => {
                const active = selectedFolder === folder.folder_id;
                const title = folder.title || (folder.folder_id === 0 ? t('folders.allChats') : `#${folder.folder_id}`);
                return (
                  <List.Item
                    className={`folder-row${active ? ' active' : ''}`}
                    onClick={() => setSelectedFolder(folder.folder_id)}
                  >
                    <div style={{ minWidth: 0, width: '100%' }}>
                      <Flex align="center" wrap gap={6}>
                        {folder.icon_emoji && <span>{folder.icon_emoji}</span>}
                        <span style={{ fontWeight: 600 }}>{title}</span>
                        {folder.is_default && (
                          <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                            {t('folders.defaultFolder')}
                          </Tag>
                        )}
                        <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                          #{folder.folder_id}
                        </Typography.Text>
                      </Flex>
                      <Flex wrap gap={4} style={{ marginTop: 4 }}>
                        {folderRules(folder).map((rule) => (
                          <Tag key={rule} style={{ marginInlineEnd: 0 }}>
                            {rule}
                          </Tag>
                        ))}
                        {!!folder.pinned_count && (
                          <Tag color="gold" style={{ marginInlineEnd: 0 }}>
                            {t('folders.pinned', { n: folder.pinned_count })}
                          </Tag>
                        )}
                        {!!folder.always_count && (
                          <Tag color="green" style={{ marginInlineEnd: 0 }}>
                            {t('folders.always', { n: folder.always_count })}
                          </Tag>
                        )}
                        {!!folder.never_count && (
                          <Tag color="red" style={{ marginInlineEnd: 0 }}>
                            {t('folders.never', { n: folder.never_count })}
                          </Tag>
                        )}
                      </Flex>
                    </div>
                  </List.Item>
                );
              }}
            />
          </Col>
          <Col xs={24} md={15} xl={16}>
            <Card
              size="small"
              title={
                <Flex align="center" wrap gap={8}>
                  <span>{t('folders.chats')}</span>
                  {selectedFolder !== null && (
                    <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>
                      {t('folders.chatsTotal', { total: folderChatsTotal })}
                    </Typography.Text>
                  )}
                </Flex>
              }
              extra={
                <Button
                  size="small"
                  icon={<RefreshCw size={13} />}
                  loading={folderChatsLoading}
                  onClick={() => setFolderChatsReload((n) => n + 1)}
                >
                  {t('folders.refreshChats')}
                </Button>
              }
            >
              {folderChatsError && <Notice tone="bad">{folderChatsError}</Notice>}
              {folderChatsLoading && folderChats.length === 0 && (
                <div className="loading-box">
                  <Spin size="small" />
                  {t('folders.chatsLoading')}
                </div>
              )}
              {!folderChatsLoading && !folderChatsError && folderChats.length === 0 && (
                <Empty title={t('folders.chatsEmpty')} />
              )}
              {folderChats.length > 0 && (
                <List
                  size="small"
                  split={false}
                  loading={folderChatsLoading}
                  dataSource={folderChats}
                  rowKey={(chat) => chat.chat_id}
                  renderItem={(chat) => (
                    <List.Item
                      className="chat-row"
                      onClick={() =>
                        openChat({
                          chat_id: chat.chat_id,
                          title: chat.title,
                          type: chat.type,
                          username: chat.username,
                        })
                      }
                    >
                      <ChatAvatar chatId={chat.chat_id} title={chat.title} type={chat.type} accountIndex={activeIndex} />
                      <div className="chat-row-main">
                        <div className="chat-row-top">
                          <span className="chat-row-title">{chat.title || chat.chat_id}</span>
                          <Tag style={{ marginInlineEnd: 0 }}>{chatTypeLabel(chat.type)}</Tag>
                        </div>
                        <div className="chat-row-preview">
                          {chat.username ? `@${chat.username} · ` : ''}
                          <span className="mono">{chat.chat_id}</span>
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
        </Row>
      )}
    </Card>
  );

  const openPwdModal = (mode: 'enable' | 'change' | 'disable') => {
    setPwdCurrent('');
    setPwdNew('');
    setPwdConfirm('');
    setPwdHint(pwdState?.hint || '');
    setPwdFormError('');
    setPwdModal(mode);
  };

  const submitPwdModal = async () => {
    if (!pwdModal) return;
    const cur = pwdCurrent;
    const next = pwdNew;
    if (pwdModal !== 'enable' && !cur) {
      setPwdFormError(t('security.twoFA.currentRequired'));
      return;
    }
    if (pwdModal !== 'disable') {
      if (!next) {
        setPwdFormError(t('security.twoFA.newRequired'));
        return;
      }
      if (next !== pwdConfirm) {
        setPwdFormError(t('security.twoFA.mismatch'));
        return;
      }
    }
    if (pwdModal === 'disable') {
      const ok = await confirm({
        title: t('security.twoFA.disableTitle'),
        message: t('security.twoFA.disableConfirm'),
        confirmText: t('security.twoFA.disable'),
        danger: true,
      });
      if (!ok) return;
    }
    setPwdSaving(true);
    setPwdFormError('');
    let res: ControlResult<{ email_code_length?: number }>;
    if (pwdModal === 'disable') {
      res = await control('remove_cloud_password', { ...accountArgs(), current_password: cur }, 40);
    } else {
      const args: Record<string, any> = { ...accountArgs(), password: next, hint: pwdHint.trim() };
      if (pwdModal === 'change') args.current_password = cur;
      res = await control('set_cloud_password', args, 40);
    }
    setPwdSaving(false);
    if (!res.ok) {
      setPwdFormError(t('security.twoFA.saveFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    antdMessage.success(
      pwdModal === 'disable'
        ? t('security.twoFA.disabled')
        : pwdModal === 'enable'
          ? t('security.twoFA.enabled')
          : t('security.twoFA.changed'),
    );
    setPwdModal(null);
    const codeLength = res.result?.email_code_length || 0;
    if (codeLength > 0) {
      setEmailCode('');
      setEmailCodeError('');
      setEmailCodePurpose('recovery');
      setEmailCodeTarget('');
      setEmailCodeLength(codeLength);
      setEmailCodeModal(true);
      antdMessage.info(t('security.twoFA.emailCodeSent'));
    }
    void loadPasswordState();
  };

  const openEmailModal = () => {
    setEmailCurrent('');
    setEmailInput('');
    setEmailFormError('');
    setEmailModal(true);
  };

  const submitEmailModal = async () => {
    const email = emailInput.trim();
    if (pwdState?.has_password && !emailCurrent) {
      setEmailFormError(t('security.twoFA.currentRequired'));
      return;
    }
    if (!email) {
      setEmailFormError(t('security.twoFA.emailRequired'));
      return;
    }
    setEmailSaving(true);
    setEmailFormError('');
    const args: Record<string, any> = { ...accountArgs(), email };
    if (pwdState?.has_password) args.current_password = emailCurrent;
    const res = await control<{ email_code_length?: number }>('set_cloud_password_email', args, 40);
    setEmailSaving(false);
    if (!res.ok) {
      setEmailFormError(t('security.twoFA.saveFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setEmailModal(false);
    const codeLength = res.result?.email_code_length || 0;
    if (codeLength > 0) {
      setEmailCode('');
      setEmailCodeError('');
      setEmailCodePurpose('recovery');
      setEmailCodeTarget('');
      setEmailCodeLength(codeLength);
      setEmailCodeModal(true);
      antdMessage.info(t('security.twoFA.emailCodeSent'));
    } else {
      antdMessage.success(t('security.twoFA.emailUpdated'));
    }
    void loadPasswordState();
  };

  const submitEmailCode = async () => {
    const code = emailCode.trim();
    if (!code) {
      setEmailCodeError(t('security.twoFA.emailCodeRequired'));
      return;
    }
    setEmailCodeSaving(true);
    setEmailCodeError('');
    const res =
      emailCodePurpose === 'login'
        ? await control('verify_login_email', { ...accountArgs(), code }, 40)
        : await control('confirm_cloud_password_email', { ...accountArgs(), code }, 40);
    setEmailCodeSaving(false);
    if (!res.ok) {
      setEmailCodeError(t('security.twoFA.saveFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setEmailCodeModal(false);
    antdMessage.success(
      emailCodePurpose === 'login' ? t('security.twoFA.loginEmailUpdated') : t('security.twoFA.emailConfirmed'),
    );
    void loadPasswordState();
  };

  const openLoginEmailModal = () => {
    setLoginEmailInput('');
    setLoginEmailFormError('');
    setLoginEmailModal(true);
  };

  const submitLoginEmailModal = async () => {
    const email = loginEmailInput.trim();
    if (!email) {
      setLoginEmailFormError(t('security.twoFA.loginEmailRequired'));
      return;
    }
    setLoginEmailSaving(true);
    setLoginEmailFormError('');
    const res = await control<{ length?: number; email_pattern?: string }>(
      'send_login_email_code',
      { ...accountArgs(), email },
      40,
    );
    setLoginEmailSaving(false);
    if (!res.ok) {
      setLoginEmailFormError(t('security.twoFA.saveFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setLoginEmailModal(false);
    setEmailCode('');
    setEmailCodeError('');
    setEmailCodePurpose('login');
    setEmailCodeLength(res.result?.length || 6);
    setEmailCodeTarget(res.result?.email_pattern || email);
    setEmailCodeModal(true);
    antdMessage.info(t('security.twoFA.loginEmailCodeSent'));
  };

  const onDeletePasskey = async (item: PasskeyItem) => {
    const name = item.name || t('security.passkeys.unnamed');
    const ok = await confirm({
      title: t('security.passkeys.deleteTitle'),
      message: t('security.passkeys.deleteConfirm', { name }),
      confirmText: t('security.passkeys.deleteOk'),
      danger: true,
    });
    if (!ok) return;
    setPasskeyDeleting(item.id);
    const res = await control('passkey_delete', { ...accountArgs(), id: item.id }, 25);
    setPasskeyDeleting('');
    if (!res.ok) {
      antdMessage.error(t('security.passkeys.deleteFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    antdMessage.success(t('security.passkeys.deleted'));
    void loadPasskeys();
  };

  const terminateSession = async (row: ActiveSession) => {
    const name = [row.device_model, row.app_name].filter(Boolean).join(' · ') || row.hash;
    const ok = await confirm({
      title: t('security.devices.terminateTitle'),
      message: t('security.devices.terminateConfirm', { name }),
      confirmText: t('security.devices.terminateOk'),
      danger: true,
    });
    if (!ok) return;
    setSessionBusy(row.hash);
    const res = await control('terminate_session', { ...accountArgs(), hash: row.hash }, 30);
    setSessionBusy('');
    if (!res.ok) {
      antdMessage.error(t('security.devices.terminateFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    antdMessage.success(t('security.devices.terminated'));
    void loadSessions();
  };

  const terminateOtherSessions = async () => {
    const ok = await confirm({
      title: t('security.devices.terminateOthersTitle'),
      message: t('security.devices.terminateOthersConfirm'),
      confirmText: t('security.devices.terminateOthersOk'),
      danger: true,
    });
    if (!ok) return;
    setOthersBusy(true);
    const res = await control('terminate_other_sessions', accountArgs(), 30);
    setOthersBusy(false);
    if (!res.ok) {
      antdMessage.error(t('security.devices.terminateFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    antdMessage.success(t('security.devices.terminatedOthers'));
    void loadSessions();
  };

  const passkeyColumns: TableProps<PasskeyItem>['columns'] = [
    {
      title: t('security.passkeys.columns.name'),
      key: 'name',
      render: (_, item) => item.name || t('security.passkeys.unnamed'),
    },
    {
      title: t('security.passkeys.columns.id'),
      dataIndex: 'id',
      render: (value: string) => (
        <Tooltip title={value}>
          <span className="mono" style={{ fontSize: 12 }}>
            {value.length > 18 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value}
          </span>
        </Tooltip>
      ),
    },
    {
      title: t('security.passkeys.columns.date'),
      dataIndex: 'date',
      render: (value?: number) => fmtTime(value),
    },
    {
      title: t('security.passkeys.columns.lastUsage'),
      dataIndex: 'last_usage_date',
      render: (value?: number) => (value ? fmtTime(value) : t('security.passkeys.never')),
    },
    {
      title: t('common:common.actions'),
      key: 'actions',
      width: 100,
      align: 'right',
      render: (_, item) => (
        <Button
          size="small"
          danger
          icon={<Trash2 size={13} />}
          loading={passkeyDeleting === item.id}
          onClick={() => void onDeletePasskey(item)}
        >
          {t('security.passkeys.delete')}
        </Button>
      ),
    },
  ];

  const sessionColumns: TableProps<ActiveSession>['columns'] = [
    {
      title: t('security.devices.columns.device'),
      key: 'device',
      render: (_, row) => (
        <Flex vertical gap={2}>
          <Flex align="center" wrap gap={6}>
            <span style={{ fontWeight: 600 }}>{row.device_model || row.app_name || '—'}</span>
            {row.current && (
              <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                {t('security.devices.current')}
              </Tag>
            )}
            {row.password_pending && (
              <Tag color="orange" style={{ marginInlineEnd: 0 }}>
                {t('security.devices.passwordPending')}
              </Tag>
            )}
            {row.official_app && (
              <Tag style={{ marginInlineEnd: 0 }}>{t('security.devices.official')}</Tag>
            )}
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {[row.app_name, row.app_version, row.system_version || row.platform].filter(Boolean).join(' · ') || '—'}
          </Typography.Text>
        </Flex>
      ),
    },
    {
      title: t('security.devices.columns.location'),
      key: 'location',
      render: (_, row) => (
        <Flex vertical gap={2}>
          <span>{row.country || row.region || '—'}</span>
          {row.ip && (
            <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
              {row.ip}
            </span>
          )}
        </Flex>
      ),
    },
    {
      title: t('security.devices.columns.created'),
      dataIndex: 'date_created',
      render: (value?: number) => (value ? fmtTime(value) : '—'),
    },
    {
      title: t('security.devices.columns.active'),
      dataIndex: 'date_active',
      render: (value?: number) => (value ? fmtTime(value) : '—'),
    },
    {
      title: t('common:common.actions'),
      key: 'actions',
      width: 130,
      align: 'right',
      render: (_, row) =>
        row.current ? (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('security.devices.thisDevice')}
          </Typography.Text>
        ) : (
          <Button
            size="small"
            danger
            loading={sessionBusy === row.hash}
            disabled={othersBusy}
            onClick={() => void terminateSession(row)}
          >
            {t('security.devices.terminate')}
          </Button>
        ),
    },
  ];

  const securityTab = (
    <Flex vertical gap={14}>
      <Card
        title={
          <Flex align="center" gap={8}>
            <ShieldCheck size={16} />
            <span>{t('security.twoFA.title')}</span>
          </Flex>
        }
        extra={
          <Flex align="center" gap={8}>
            {pwdState && (
              <Tag color={pwdState.has_password ? 'green' : 'default'} style={{ marginInlineEnd: 0 }}>
                {pwdState.has_password ? t('security.twoFA.statusOn') : t('security.twoFA.statusOff')}
              </Tag>
            )}
            <Button size="small" icon={<RefreshCw size={13} />} loading={pwdLoading} onClick={() => void loadPasswordState()}>
              {t('refresh')}
            </Button>
          </Flex>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block' }}>
          {t('security.twoFA.desc')}
        </Typography.Text>
        {pwdError && (
          <div style={{ marginTop: 10 }}>
            <Notice tone="bad">{pwdError}</Notice>
          </div>
        )}
        {!pwdState && pwdLoading && (
          <div className="loading-box">
            <Spin size="small" />
            {t('security.loading')}
          </div>
        )}
        {pwdState && (
          <>
            <Descriptions
              size="small"
              column={2}
              style={{ marginTop: 12 }}
              items={[
                {
                  key: 'status',
                  label: t('security.twoFA.status'),
                  children: pwdState.has_password ? t('security.twoFA.statusOn') : t('security.twoFA.statusOff'),
                },
                {
                  key: 'hint',
                  label: t('security.twoFA.hint'),
                  children: pwdState.hint || '—',
                },
                {
                  key: 'recovery',
                  label: t('security.twoFA.recovery'),
                  children: pwdState.has_recovery
                    ? t('security.twoFA.recoverySet')
                    : pwdState.unconfirmed_pattern
                      ? t('security.twoFA.recoveryPending', { pattern: pwdState.unconfirmed_pattern })
                      : t('security.twoFA.recoveryNotSet'),
                },
                {
                  key: 'loginEmail',
                  label: t('security.twoFA.loginEmail'),
                  children: pwdState.login_email_pattern || '—',
                },
                ...(pwdState.pending_reset_date
                  ? [
                      {
                        key: 'reset',
                        label: t('security.twoFA.pendingReset'),
                        children: fmtTime(pwdState.pending_reset_date),
                      },
                    ]
                  : []),
              ]}
            />
            <Flex wrap gap={8} style={{ marginTop: 12 }}>
              {!pwdState.has_password && (
                <Button type="primary" icon={<ShieldCheck size={14} />} onClick={() => openPwdModal('enable')}>
                  {t('security.twoFA.enable')}
                </Button>
              )}
              {pwdState.has_password && (
                <Button onClick={() => openPwdModal('change')}>{t('security.twoFA.change')}</Button>
              )}
              {pwdState.has_password && (
                <Button danger onClick={() => openPwdModal('disable')}>
                  {t('security.twoFA.disable')}
                </Button>
              )}
              <Button onClick={openEmailModal}>
                {pwdState.has_recovery ? t('security.twoFA.changeEmail') : t('security.twoFA.setEmail')}
              </Button>
              {!!pwdState.login_email_pattern && (
                <Button onClick={openLoginEmailModal}>{t('security.twoFA.changeLoginEmail')}</Button>
              )}
            </Flex>
          </>
        )}
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <KeyRound size={16} />
            <span>{t('security.passkeys.title')}</span>
          </Flex>
        }
        extra={
          <Button size="small" icon={<RefreshCw size={13} />} loading={passkeysLoading} onClick={() => void loadPasskeys()}>
            {t('refresh')}
          </Button>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block' }}>
          {t('security.passkeys.desc')}
        </Typography.Text>
        {passkeysError && (
          <div style={{ marginTop: 10 }}>
            <Notice tone="bad">{passkeysError}</Notice>
          </div>
        )}
        <Table<PasskeyItem>
          rowKey={(item) => item.id}
          size="small"
          pagination={false}
          loading={passkeysLoading}
          dataSource={passkeys}
          columns={passkeyColumns}
          style={{ marginTop: 12 }}
          locale={{ emptyText: <Empty title={t('security.passkeys.empty')} /> }}
        />
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <Smartphone size={16} />
            <span>{t('security.devices.title')}</span>
          </Flex>
        }
        extra={
          <Flex align="center" gap={8}>
            <Button
              size="small"
              danger
              icon={<Trash2 size={13} />}
              loading={othersBusy}
              disabled={!sessions.some((item) => !item.current)}
              onClick={() => void terminateOtherSessions()}
            >
              {t('security.devices.terminateOthers')}
            </Button>
            <Button size="small" icon={<RefreshCw size={13} />} loading={sessionsLoading} onClick={() => void loadSessions()}>
              {t('refresh')}
            </Button>
          </Flex>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block' }}>
          {t('security.devices.desc')}
          {sessionsTtl > 0 ? ` ${t('security.devices.ttl', { days: sessionsTtl })}` : ''}
        </Typography.Text>
        {sessionsError && (
          <div style={{ marginTop: 10 }}>
            <Notice tone="bad">{sessionsError}</Notice>
          </div>
        )}
        <Table<ActiveSession>
          rowKey={(row) => row.hash}
          size="small"
          pagination={false}
          loading={sessionsLoading}
          dataSource={sessions}
          columns={sessionColumns}
          style={{ marginTop: 12 }}
          scroll={{ x: 760 }}
          locale={{ emptyText: <Empty title={t('security.devices.empty')} /> }}
        />
      </Card>
    </Flex>
  );

  const renderStickerRows = (stickers: any[], mode: 'faved' | 'recent') => (
    <Flex vertical gap={8}>
      {stickers.map((item: any, index: number) => {
        const docId = String(item.document_id ?? '');
        const busyKey = `fav:${docId}`;
        return (
          <Flex key={`${docId}:${index}`} align="center" gap={10} wrap>
            <StickerThumb documentId={docId} emoji={item.emoji} size={40} accountIndex={activeIndex} />
            <Typography.Text className="mono" style={{ fontSize: 12 }}>
              {docId || '—'}
            </Typography.Text>
            {item.format && <Tag>{item.format}</Tag>}
            {(item.width || item.height) && (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {item.width ?? '?'}×{item.height ?? '?'}
              </Typography.Text>
            )}
            {item.index !== undefined && (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                #{item.index}
              </Typography.Text>
            )}
            <span style={{ flex: 1 }} />
            {mode === 'faved' ? (
              <Button
                size="small"
                danger
                loading={stickerBusy === busyKey}
                disabled={!docId}
                onClick={() => void toggleFavSticker(docId, true)}
              >
                {t('stickers.unfave')}
              </Button>
            ) : (
              <>
                <Button
                  size="small"
                  loading={stickerBusy === busyKey}
                  disabled={!docId}
                  onClick={() => void toggleFavSticker(docId, false)}
                >
                  {t('stickers.fave')}
                </Button>
                <Button
                  size="small"
                  loading={recentSaving === `row:${docId}`}
                  disabled={!docId || (recentSaving !== '' && recentSaving !== `row:${docId}`)}
                  onClick={() => void saveRecentSticker(docId, true, `row:${docId}`)}
                >
                  {t('stickers.recentRemove')}
                </Button>
              </>
            )}
          </Flex>
        );
      })}
    </Flex>
  );

  const renderStickerPreview = (item: any, key: string) => (
    <div
      key={key}
      title={item.document_id ? `document_id: ${item.document_id}` : undefined}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 8px 4px 4px',
        border: '1px solid var(--line-soft)',
        borderRadius: 10,
      }}
    >
      <StickerThumb documentId={item.document_id} emoji={item.emoji} size={44} accountIndex={activeIndex} />
      <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.25 }}>
        <span style={{ fontSize: 12.5 }}>
          {item.emoji || '🙂'}
          {item.format ? ` · ${item.format}` : ''}
        </span>
        {(item.width || item.height) && (
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            {item.width ?? '?'}×{item.height ?? '?'}
          </Typography.Text>
        )}
      </div>
    </div>
  );

  const renderStickerSets = (sets: any[], source: 'search' | 'featured' | 'my' | 'archived') => (
    <Flex vertical gap={8}>
      {sets.map((item: any, index: number) => {
        const setKey = String(item.set_id ?? item.short_name ?? index);
        const target = String(item.short_name || item.set_id || '');
        const covers: any[] = Array.isArray(item.covers) ? item.covers : [];
        const stickers: any[] = Array.isArray(item.stickers) ? item.stickers : [];
        const actions: ('install' | 'uninstall' | 'archive' | 'unarchive')[] = item.installed
          ? item.archived
            ? ['unarchive', 'uninstall']
            : ['archive', 'uninstall']
          : ['install'];
        const tags: string[] = [];
        if (item.official) tags.push(t('stickers.setTags.official'));
        if (item.featured) tags.push(t('stickers.setTags.featured'));
        if (item.emoji) tags.push(t('stickers.setTags.emoji'));
        if (item.masks) tags.push(t('stickers.setTags.masks'));
        if (item.creator) tags.push(t('stickers.setTags.creator'));
        if (item.special) tags.push(t('stickers.setTags.special'));
        if (item.not_loaded) tags.push(t('stickers.setTags.notLoaded'));
        return (
          <div
            key={`${setKey}:${index}`}
            style={{ padding: '8px 10px', border: '1px solid var(--line-soft)', borderRadius: 8 }}
          >
            <Flex align="center" wrap gap={8}>
              <Typography.Text strong style={{ fontSize: 13 }}>
                {item.title || item.short_name || item.set_id || '—'}
              </Typography.Text>
              {item.short_name && (
                <Typography.Text type="secondary" className="mono" style={{ fontSize: 12 }}>
                  @{item.short_name}
                </Typography.Text>
              )}
              <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                set_id {item.set_id}
              </Typography.Text>
              <span style={{ flex: 1 }} />
              {actions.map((action) => {
                const busyKey = `setrow:${action}:${setKey}`;
                return (
                  <Button
                    key={action}
                    size="small"
                    danger={action === 'uninstall'}
                    loading={stickerBusy === busyKey}
                    disabled={!target || (stickerBusy !== '' && stickerBusy !== busyKey)}
                    onClick={() =>
                      void runToggleStickerSet(action, target, {
                        busyKey,
                        after:
                          source === 'search'
                            ? () => void runSearchSets(false)
                            : source === 'featured'
                              ? () => void loadFeaturedSets(false)
                              : source === 'archived'
                                ? () => void loadArchivedSets(false)
                                : () => void loadMySets(false),
                      })
                    }
                  >
                    {t(`stickers.actions.${action}`)}
                  </Button>
                );
              })}
            </Flex>
            <Flex wrap gap={6} align="center" style={{ marginTop: 6 }}>
              <Tag>{t('stickers.setCount', { n: item.count ?? 0 })}</Tag>
              {item.installed && <Tag color="green">{t('stickers.setTags.installed')}</Tag>}
              {item.archived && <Tag>{t('stickers.setTags.archived')}</Tag>}
              {item.unread && <Tag color="red">{t('stickers.setTags.unread')}</Tag>}
              {tags.map((tag) => (
                <Tag key={tag}>{tag}</Tag>
              ))}
            </Flex>
            {covers.length > 0 && (
              <Flex wrap gap={6} style={{ marginTop: 6 }}>
                {covers.map((cover: any, ci: number) => renderStickerPreview(cover, `${cover.document_id || ci}:${ci}`))}
              </Flex>
            )}
            {covers.length === 0 && stickers.length > 0 && (
              <Flex wrap gap={6} style={{ marginTop: 6 }}>
                {stickers.map((st: any, si: number) => renderStickerPreview(st, `${st.document_id || si}:${si}`))}
              </Flex>
            )}
          </div>
        );
      })}
    </Flex>
  );

  const notifyFromOptions = [
    { value: 'contacts', label: t('stickers.notifyFrom.contacts') },
    { value: 'all', label: t('stickers.notifyFrom.all') },
    { value: 'none', label: t('stickers.notifyFrom.none') },
  ];
  const soundOptions = [
    { value: 'default', label: t('stickers.soundDefault') },
    { value: 'none', label: t('stickers.soundNone') },
  ];

  const stickersTab = (
    <Flex vertical gap={14}>
      <Card
        title={
          <Flex align="center" gap={8}>
            <Smile size={16} />
            <span>{t('stickers.favedTitle')}</span>
          </Flex>
        }
        extra={
          <Button size="small" icon={<RefreshCw size={13} />} loading={favedLoading} onClick={() => void loadFavedStickers()}>
            {t('refresh')}
          </Button>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('stickers.favedHint')}
        </Typography.Text>
        {favedError && <Alert type="error" showIcon message={favedError} style={{ marginTop: 10 }} />}
        {favedLoading && !favedStickers ? (
          <div className="loading-box">
            <Spin size="small" />
            {t('loading')}
          </div>
        ) : favedStickers ? (
          <Flex vertical gap={10} style={{ marginTop: 10 }}>
            <Flex wrap gap={6}>
              <Tag>{t('stickers.count', { n: favedStickers.count ?? favedStickers.stickers?.length ?? 0 })}</Tag>
              <Tag>{t('stickers.total', { n: favedStickers.total ?? 0 })}</Tag>
            </Flex>
            {(favedStickers.stickers || []).length === 0 ? (
              <Empty title={t('stickers.favedEmptyTitle')} hint={t('stickers.favedEmptyHint')} />
            ) : (
              renderStickerRows(favedStickers.stickers, 'faved')
            )}
            {(favedStickers.packs || []).length > 0 && (
              <div>
                <Typography.Text strong style={{ fontSize: 12.5 }}>
                  {t('stickers.packsTitle')}
                </Typography.Text>
                <Flex wrap gap={6} style={{ marginTop: 6 }}>
                  {(favedStickers.packs || []).map((pack: any, index: number) => (
                    <Tag key={index}>
                      {pack.emoticon || '—'} · {(pack.documents || []).length}
                    </Tag>
                  ))}
                </Flex>
              </div>
            )}
          </Flex>
        ) : null}
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <span>{t('stickers.recentTitle')}</span>
          </Flex>
        }
        extra={
          <Flex align="center" gap={8} wrap>
            <Flex align="center" gap={6}>
              <Switch size="small" checked={recentAttached} onChange={setRecentAttached} />
              <span style={{ fontSize: 12 }}>{t('stickers.attached')}</span>
            </Flex>
            <Button size="small" icon={<RefreshCw size={13} />} loading={recentLoading} onClick={() => void loadRecentStickers()}>
              {t('refresh')}
            </Button>
          </Flex>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('stickers.recentHint')}
        </Typography.Text>
        {recentError && <Alert type="error" showIcon message={recentError} style={{ marginTop: 10 }} />}
        {recentLoading && !recentStickers ? (
          <div className="loading-box">
            <Spin size="small" />
            {t('loading')}
          </div>
        ) : recentStickers ? (
          <Flex vertical gap={10} style={{ marginTop: 10 }}>
            <Flex wrap gap={6}>
              <Tag>{t('stickers.count', { n: recentStickers.count ?? recentStickers.stickers?.length ?? 0 })}</Tag>
              <Tag>{t('stickers.total', { n: recentStickers.total ?? 0 })}</Tag>
            </Flex>
            {(recentStickers.stickers || []).length === 0 ? (
              <Empty title={t('stickers.recentEmptyTitle')} hint={t('stickers.recentEmptyHint')} />
            ) : (
              renderStickerRows(recentStickers.stickers, 'recent')
            )}
          </Flex>
        ) : null}
        <Flex gap={8} wrap align="center" style={{ marginTop: 10 }}>
          <Input
            style={{ flex: '1 1 240px', maxWidth: 360 }}
            value={recentDocInput}
            onChange={(event) => setRecentDocInput(event.target.value)}
            placeholder={t('stickers.recentPlaceholder')}
          />
          <Button
            size="small"
            type="primary"
            loading={recentSaving === 'form:add'}
            disabled={recentSaving !== '' && recentSaving !== 'form:add'}
            onClick={() => void saveRecentSticker(recentDocInput, false, 'form:add')}
          >
            {t('stickers.recentAdd')}
          </Button>
          <Button
            size="small"
            loading={recentSaving === 'form:remove'}
            disabled={recentSaving !== '' && recentSaving !== 'form:remove'}
            onClick={() => void saveRecentSticker(recentDocInput, true, 'form:remove')}
          >
            {t('stickers.recentRemove')}
          </Button>
        </Flex>
        <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 6 }}>
          {t('stickers.recentManualHint')}
        </Typography.Text>
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <Smile size={16} />
            <span>{t('stickers.searchTitle')}</span>
          </Flex>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('stickers.searchHint')}
        </Typography.Text>
        <Flex gap={8} wrap align="center" style={{ marginTop: 10 }}>
          <Segmented
            size="small"
            value={searchKind}
            onChange={(value) => {
              const next = value as 'sticker' | 'emoji';
              if (next === searchKind) return;
              setSearchKind(next);
              setSetSearchData(null);
              setSetSearchError('');
            }}
            options={[
              { value: 'sticker', label: t('stickers.kindSticker') },
              { value: 'emoji', label: t('stickers.kindEmoji') },
            ]}
          />
          <Input
            style={{ flex: '1 1 240px', maxWidth: 360 }}
            value={setSearchQuery}
            onChange={(event) => setSetSearchQuery(event.target.value)}
            placeholder={t('stickers.searchPlaceholder')}
            onPressEnter={() => void runSearchSets(false)}
          />
          <Flex align="center" gap={6}>
            <Switch size="small" checked={setSearchExcludeFeatured} onChange={setSetSearchExcludeFeatured} />
            <span style={{ fontSize: 12 }}>{t('stickers.excludeFeatured')}</span>
          </Flex>
          <Button type="primary" size="small" loading={setSearchLoading} onClick={() => void runSearchSets(false)}>
            {t('stickers.search')}
          </Button>
        </Flex>
        {setSearchError && <Alert type="error" showIcon message={setSearchError} style={{ marginTop: 10 }} />}
        {setSearchData && (
          <Flex vertical gap={10} style={{ marginTop: 10 }}>
            <Flex wrap gap={6} align="center">
              <Tag>{t('stickers.count', { n: setSearchData.sets?.length ?? 0 })}</Tag>
              <Tag>{t('stickers.total', { n: setSearchData.total ?? 0 })}</Tag>
              {setSearchData.kind && <Tag color="purple">{String(setSearchData.kind)}</Tag>}
              {setSearchData.hash && (
                <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                  hash {setSearchData.hash}
                </Typography.Text>
              )}
            </Flex>
            {(setSearchData.sets || []).length === 0 ? (
              <Empty title={t('stickers.searchEmptyTitle')} hint={t('stickers.searchEmptyHint')} />
            ) : (
              renderStickerSets(setSearchData.sets || [], 'search')
            )}
            {(setSearchData.sets || []).length > 0 &&
              (setSearchData.sets || []).length < (setSearchData.total ?? 0) && (
                <Button size="small" loading={setSearchLoading} onClick={() => void runSearchSets(true)}>
                  {t('stickers.loadMore')}
                </Button>
              )}
          </Flex>
        )}
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <Smile size={16} />
            <span>{t('stickers.featuredTitle')}</span>
          </Flex>
        }
        extra={
          <Flex align="center" gap={8} wrap>
            <Segmented
              size="small"
              value={featuredKind}
              onChange={(value) => {
                const next = value as 'sticker' | 'emoji' | 'old';
                if (next === featuredKind) return;
                setFeaturedKind(next);
                setFeaturedSets(null);
                setFeaturedError('');
              }}
              options={[
                { value: 'sticker', label: t('stickers.kindSticker') },
                { value: 'emoji', label: t('stickers.kindEmoji') },
                { value: 'old', label: t('stickers.kindOld') },
              ]}
            />
            {featuredKind === 'sticker' &&
              Array.isArray(featuredSets?.unread) &&
              featuredSets.unread.length > 0 && (
                <Button size="small" loading={featuredReadBusy} onClick={() => void markFeaturedRead()}>
                  {t('stickers.readFeatured')}
                </Button>
              )}
            <Button size="small" type="primary" loading={featuredLoading} onClick={() => void loadFeaturedSets(false)}>
              {t('stickers.featuredLoad')}
            </Button>
          </Flex>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('stickers.featuredHint')}
        </Typography.Text>
        {featuredError && <Alert type="error" showIcon message={featuredError} style={{ marginTop: 10 }} />}
        {featuredSets && (
          <Flex vertical gap={10} style={{ marginTop: 10 }}>
            <Flex wrap gap={6} align="center">
              <Tag>{t('stickers.count', { n: featuredSets.sets?.length ?? 0 })}</Tag>
              <Tag>{t('stickers.total', { n: featuredSets.total ?? 0 })}</Tag>
              {typeof featuredSets.count_total === 'number' && (
                <Tag>{t('stickers.countTotal', { n: featuredSets.count_total })}</Tag>
              )}
              {featuredSets.premium && <Tag color="gold">{t('stickers.featuredPremium')}</Tag>}
              {featuredSets.kind && <Tag color="purple">{String(featuredSets.kind)}</Tag>}
              {featuredKind === 'old' && <Tag color="blue">{t('stickers.kindOld')}</Tag>}
              {Array.isArray(featuredSets.unread) && featuredSets.unread.length > 0 && (
                <Tag color="red">{t('stickers.featuredUnread', { n: featuredSets.unread.length })}</Tag>
              )}
              {featuredSets.hash && (
                <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                  hash {featuredSets.hash}
                </Typography.Text>
              )}
            </Flex>
            {(featuredSets.sets || []).length === 0 ? (
              <Empty title={t('stickers.featuredEmptyTitle')} hint={t('stickers.featuredEmptyHint')} />
            ) : (
              renderStickerSets(featuredSets.sets || [], 'featured')
            )}
            {(featuredSets.sets || []).length > 0 && (featuredSets.sets || []).length < (featuredSets.total ?? 0) && (
              <Button size="small" loading={featuredLoading} onClick={() => void loadFeaturedSets(true)}>
                {t('stickers.loadMore')}
              </Button>
            )}
          </Flex>
        )}
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <Smile size={16} />
            <span>{t('stickers.myTitle')}</span>
          </Flex>
        }
        extra={
          <Button
            size="small"
            icon={<RefreshCw size={13} />}
            loading={mySetsLoading}
            onClick={() => void loadMySets(false)}
          >
            {t('stickers.myLoad')}
          </Button>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('stickers.myHint')}
        </Typography.Text>
        {mySetsError && <Alert type="error" showIcon message={mySetsError} style={{ marginTop: 10 }} />}
        {mySets && (
          <Flex vertical gap={10} style={{ marginTop: 10 }}>
            <Flex wrap gap={6} align="center">
              <Tag>{t('stickers.count', { n: mySets.sets?.length ?? 0 })}</Tag>
              <Tag>{t('stickers.total', { n: mySets.total ?? 0 })}</Tag>
              {mySets.offset_id && String(mySets.offset_id) !== '0' && (
                <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                  offset_id {mySets.offset_id}
                </Typography.Text>
              )}
            </Flex>
            {(mySets.sets || []).length === 0 ? (
              <Empty title={t('stickers.myEmptyTitle')} hint={t('stickers.myEmptyHint')} />
            ) : (
              renderStickerSets(mySets.sets || [], 'my')
            )}
            {(mySets.sets || []).length > 0 &&
              (mySets.sets || []).length < (mySets.total ?? 0) &&
              mySets.offset_id &&
              String(mySets.offset_id) !== '0' && (
                <Button size="small" loading={mySetsLoading} onClick={() => void loadMySets(true)}>
                  {t('stickers.loadMore')}
                </Button>
              )}
          </Flex>
        )}
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <Archive size={16} />
            <span>{t('stickers.archivedTitle')}</span>
          </Flex>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('stickers.archivedHint')}
        </Typography.Text>
        <Flex gap={10} wrap align="center" style={{ marginTop: 10 }}>
          <Checkbox checked={archivedMasks} onChange={(event) => setArchivedMasks(event.target.checked)}>
            {t('stickers.archivedMasks')}
          </Checkbox>
          <InputNumber
            style={{ width: 130 }}
            min={1}
            max={100}
            precision={0}
            value={archivedLimit}
            onChange={(value) => setArchivedLimit(typeof value === 'number' ? value : 30)}
            addonBefore="limit"
          />
          <Input
            style={{ width: 220 }}
            value={archivedOffsetInput}
            onChange={(event) => setArchivedOffsetInput(event.target.value)}
            placeholder={t('stickers.archivedOffsetPlaceholder')}
          />
          <Button
            type="primary"
            icon={<Archive size={14} />}
            loading={archivedLoading}
            onClick={() => void loadArchivedSets(false)}
          >
            {t('stickers.archivedLoad')}
          </Button>
        </Flex>
        {archivedError && <Alert type="error" showIcon message={archivedError} style={{ marginTop: 10 }} />}
        {archivedSets && (
          <Flex vertical gap={10} style={{ marginTop: 10 }}>
            <Flex wrap gap={6} align="center">
              <Tag>{t('stickers.count', { n: archivedSets.sets?.length ?? 0 })}</Tag>
              <Tag>{t('stickers.total', { n: archivedSets.total ?? 0 })}</Tag>
              <Tag>limit {archivedSets.limit ?? archivedLimit}</Tag>
              {archivedSets.offset_id !== undefined && archivedSets.offset_id !== null && (
                <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                  offset_id {String(archivedSets.offset_id)}
                </Typography.Text>
              )}
              {archivedSets.masks && <Tag color="purple">{t('stickers.archivedMasksTag')}</Tag>}
            </Flex>
            {(archivedSets.sets || []).length === 0 ? (
              <Empty title={t('stickers.archivedEmptyTitle')} hint={t('stickers.archivedEmptyHint')} />
            ) : (
              renderStickerSets(archivedSets.sets || [], 'archived')
            )}
            {(archivedSets.sets || []).length > 0 &&
              (archivedSets.sets || []).length < (archivedSets.total ?? 0) &&
              archivedSets.offset_id &&
              String(archivedSets.offset_id) !== '0' && (
                <Button size="small" loading={archivedLoading} onClick={() => void loadArchivedSets(true)}>
                  {t('stickers.loadMore')}
                </Button>
              )}
          </Flex>
        )}
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <span>{t('stickers.setTitle')}</span>
          </Flex>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('stickers.setHint')}
        </Typography.Text>
        <Flex gap={8} wrap align="center" style={{ marginTop: 10 }}>
          <Input
            style={{ flex: '1 1 240px', maxWidth: 360 }}
            value={stickerSetInput}
            onChange={(event) => setStickerSetInput(event.target.value)}
            placeholder={t('stickers.setPlaceholder')}
          />
          {(['install', 'uninstall', 'archive', 'unarchive'] as const).map((action) => (
            <Button
              key={action}
              size="small"
              danger={action === 'uninstall'}
              loading={stickerBusy === `set:${action}`}
              disabled={stickerBusy !== '' && stickerBusy !== `set:${action}`}
              onClick={() => void toggleStickerSet(action)}
            >
              {t(`stickers.actions.${action}`)}
            </Button>
          ))}
        </Flex>
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <span>{t('stickers.gifTitle')}</span>
          </Flex>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('stickers.gifHint')}
        </Typography.Text>
        <Flex gap={8} wrap align="center" style={{ marginTop: 10 }}>
          <Input
            style={{ flex: '1 1 240px', maxWidth: 360 }}
            value={gifDocId}
            onChange={(event) => setGifDocId(event.target.value)}
            placeholder={t('stickers.gifPlaceholder')}
          />
          <Button size="small" loading={gifBusy} onClick={() => void submitSaveGif(false)}>
            {t('stickers.gifSave')}
          </Button>
          <Button size="small" danger loading={gifBusy} onClick={() => void submitSaveGif(true)}>
            {t('stickers.gifUnsave')}
          </Button>
        </Flex>
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <span>{t('stickers.reactionsTitle')}</span>
          </Flex>
        }
        extra={
          <Button
            size="small"
            icon={<RefreshCw size={13} />}
            loading={reactionsLoading}
            onClick={() => void loadReactionSettings()}
          >
            {t('refresh')}
          </Button>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('stickers.reactionsHint')}
        </Typography.Text>
        {reactionsError && <Alert type="error" showIcon message={reactionsError} style={{ marginTop: 10 }} />}
        {reactionsLoading && topReactions.length === 0 && recentReactions.length === 0 ? (
          <div className="loading-box">
            <Spin size="small" />
            {t('loading')}
          </div>
        ) : (
          <Flex vertical gap={12} style={{ marginTop: 10 }}>
            <div>
              <Typography.Text strong style={{ fontSize: 12.5 }}>
                {t('stickers.topTitle')}
              </Typography.Text>
              <Flex wrap gap={6} style={{ marginTop: 6 }}>
                {topReactions.length === 0 ? (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t('stickers.noReactions')}
                  </Typography.Text>
                ) : (
                  topReactions.map((item: any, index: number) => (
                    <Tag key={`${item.emoji || item.custom_emoji_id || 'r'}:${index}`}>
                      {item.emoji || item.custom_emoji_id || '—'}
                    </Tag>
                  ))
                )}
              </Flex>
            </div>
            <Flex gap={8} wrap align="center">
              <Select
                style={{ width: 180 }}
                value={defaultReaction || undefined}
                onChange={(value) => setDefaultReaction(value)}
                placeholder={t('stickers.defaultPlaceholder')}
                options={topReactions
                  .filter((item: any) => item.emoji)
                  .map((item: any) => ({ value: String(item.emoji), label: String(item.emoji) }))}
              />
              <Button
                size="small"
                type="primary"
                loading={reactionBusy === 'default'}
                disabled={!defaultReaction}
                onClick={() => void submitDefaultReaction()}
              >
                {t('stickers.setDefault')}
              </Button>
            </Flex>
            <div>
              <Typography.Text strong style={{ fontSize: 12.5 }}>
                {t('stickers.recentReactionsTitle')}
              </Typography.Text>
              <Flex wrap gap={6} align="center" style={{ marginTop: 6 }}>
                {recentReactions.length === 0 ? (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t('stickers.noReactions')}
                  </Typography.Text>
                ) : (
                  recentReactions.map((item: any, index: number) => (
                    <Tag key={`${item.emoji || item.custom_emoji_id || 'r'}:${index}`}>
                      {item.emoji || item.custom_emoji_id || '—'}
                    </Tag>
                  ))
                )}
                <Button size="small" danger loading={reactionBusy === 'clear'} onClick={() => void clearRecentReactions()}>
                  {t('stickers.clearRecent')}
                </Button>
              </Flex>
            </div>
          </Flex>
        )}
        <Divider style={{ margin: '12px 0' }} />
        <Flex vertical gap={8}>
          <Flex gap={8} wrap align="center">
            <Button size="small" loading={availableLoading} onClick={() => void loadAvailableReactions()}>
              {t('stickers.availableLoad')}
            </Button>
            <Button size="small" loading={tagReactionsLoading} onClick={() => void loadDefaultTagReactions()}>
              {t('stickers.tagReactionsLoad')}
            </Button>
          </Flex>
          {availableError && <Alert type="error" showIcon message={availableError} />}
          {availableReactions && (
            <div>
              <Flex gap={6} wrap align="center">
                <Typography.Text strong style={{ fontSize: 12.5 }}>
                  {t('stickers.availableTitle')}
                </Typography.Text>
                <Tag>{t('stickers.availableCount', { n: availableReactions.count ?? 0 })}</Tag>
                <Tag color="green">
                  {t('stickers.availableActive', {
                    n: (availableReactions.reactions || []).filter((item: any) => !item.inactive).length,
                  })}
                </Tag>
                {availableReactions.hash !== undefined && (
                  <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                    hash {availableReactions.hash}
                  </Typography.Text>
                )}
              </Flex>
              <Flex wrap gap={6} style={{ marginTop: 6 }}>
                {(availableReactions.reactions || []).map((item: any, index: number) => (
                  <Tooltip
                    key={`${item.reaction || item.title || 'r'}:${index}`}
                    title={`${item.title || item.reaction || ''}${item.premium ? ' · Premium' : ''}${
                      item.inactive ? ' · inactive' : ''
                    }`}
                  >
                    <Tag color={item.inactive ? 'default' : undefined}>
                      {item.reaction || item.title || '—'}
                      {item.premium ? ' ★' : ''}
                    </Tag>
                  </Tooltip>
                ))}
              </Flex>
            </div>
          )}
          {tagReactionsError && <Alert type="error" showIcon message={tagReactionsError} />}
          {tagReactions && (
            <div>
              <Flex gap={6} wrap align="center">
                <Typography.Text strong style={{ fontSize: 12.5 }}>
                  {t('stickers.tagReactionsTitle')}
                </Typography.Text>
                <Tag>{t('stickers.availableCount', { n: tagReactions.count ?? 0 })}</Tag>
              </Flex>
              <Flex wrap gap={6} style={{ marginTop: 6 }}>
                {(tagReactions.reactions || []).map((item: any, index: number) => (
                  <Tag key={`${item.custom_emoji_id || item.emoji || item.type || 'r'}:${index}`}>
                    {item.emoji || item.custom_emoji_id || item.type || '—'}
                  </Tag>
                ))}
              </Flex>
            </div>
          )}
        </Flex>
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <span>{t('stickers.reactionsNotifyTitle')}</span>
          </Flex>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('stickers.reactionsNotifyHint')}
        </Typography.Text>
        {reactionsError && <Alert type="error" showIcon message={reactionsError} style={{ marginTop: 10 }} />}
        <Row gutter={[12, 12]} style={{ marginTop: 10 }}>
          <Col xs={24} md={8}>
            <Typography.Text style={{ fontSize: 12.5 }}>{t('stickers.messagesNotifyFrom')}</Typography.Text>
            <Select style={{ width: '100%', marginTop: 4 }} value={rnMessages} onChange={setRnMessages} options={notifyFromOptions} />
          </Col>
          <Col xs={24} md={8}>
            <Typography.Text style={{ fontSize: 12.5 }}>{t('stickers.storiesNotifyFrom')}</Typography.Text>
            <Select style={{ width: '100%', marginTop: 4 }} value={rnStories} onChange={setRnStories} options={notifyFromOptions} />
          </Col>
          <Col xs={24} md={8}>
            <Typography.Text style={{ fontSize: 12.5 }}>{t('stickers.pollVotesNotifyFrom')}</Typography.Text>
            <Select style={{ width: '100%', marginTop: 4 }} value={rnPolls} onChange={setRnPolls} options={notifyFromOptions} />
          </Col>
          <Col xs={24} md={8}>
            <Typography.Text style={{ fontSize: 12.5 }}>{t('stickers.showPreviews')}</Typography.Text>
            <div style={{ marginTop: 8 }}>
              <Switch checked={rnPreviews} onChange={setRnPreviews} />
            </div>
          </Col>
          <Col xs={24} md={8}>
            <Typography.Text style={{ fontSize: 12.5 }}>{t('stickers.sound')}</Typography.Text>
            <Select style={{ width: '100%', marginTop: 4 }} value={rnSound} onChange={setRnSound} options={soundOptions} />
          </Col>
          <Col xs={24} md={8}>
            <div style={{ marginTop: 24 }}>
              <Button
                type="primary"
                icon={<Save size={14} />}
                loading={reactNotifySaving}
                onClick={() => void saveReactionsNotify()}
              >
                {t('stickers.saveReactionsNotify')}
              </Button>
            </div>
          </Col>
        </Row>
      </Card>
    </Flex>
  );

  return (
    <Flex vertical gap={14}>
      {profileHeader}
      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'profile', label: t('tabs.profile'), children: profileEdit },
          { key: 'privacy', label: t('tabs.privacy'), children: privacyTab },
          { key: 'security', label: t('tabs.security'), children: securityTab },
          { key: 'stickers', label: t('tabs.stickers'), children: stickersTab },
          { key: 'blocked', label: t('tabs.blocked'), children: blockedTab },
          { key: 'folders', label: t('tabs.folders'), children: foldersTab },
        ]}
      />

      <Modal
        open={albumOpen}
        title={t('profile.album')}
        width={620}
        onCancel={() => setAlbumOpen(false)}
        footer={
          <Flex justify="space-between" align="center">
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('profile.albumCount', { total: photosTotal })}
            </Typography.Text>
            <Flex gap={8}>
              <Button size="small" icon={<RefreshCw size={13} />} loading={photosLoading} onClick={() => void loadPhotos()}>
                {t('refresh')}
              </Button>
              <Button size="small" onClick={() => setAlbumOpen(false)}>
                {t('common:common.cancel')}
              </Button>
            </Flex>
          </Flex>
        }
      >
        {photosError && <Alert type="error" showIcon message={photosError} style={{ marginBottom: 10 }} />}
        {photosLoading && photos.length === 0 ? (
          <div className="loading-box">
            <Spin size="small" />
            {t('loading')}
          </div>
        ) : photos.length === 0 ? (
          <Empty title={t('profile.albumEmpty')} />
        ) : (
          <Image.PreviewGroup>
            <List
              size="small"
              dataSource={photos}
              renderItem={(photo, index) => (
                <List.Item
                  actions={[
                    <Button
                      key="set"
                      size="small"
                      type="primary"
                      loading={photoBusy === photo.photo_id}
                      disabled={photoBusy !== ''}
                      onClick={() => void setPhotoById(photo.photo_id)}
                    >
                      {t('profile.setAsAvatar')}
                    </Button>,
                  ]}
                >
                  <List.Item.Meta
                    avatar={
                      <Image
                        width={56}
                        height={56}
                        src={userPhotoUrl(photo.photo_id, { accountIndex: activeIndex, user: me?.user_id })}
                        fallback={PHOTO_PLACEHOLDER}
                        style={{ objectFit: 'cover', borderRadius: 6 }}
                        preview={{ mask: <span style={{ fontSize: 12 }}>{t('profile.viewPhoto')}</span> }}
                      />
                    }
                    title={
                      <span>
                        #{index + 1}{' '}
                        <Typography.Text type="secondary" className="mono" style={{ fontSize: 12 }}>
                          {photo.photo_id}
                        </Typography.Text>
                      </span>
                    }
                    description={photo.date ? fmtTime(photo.date) : ''}
                  />
                </List.Item>
              )}
            />
          </Image.PreviewGroup>
        )}
      </Modal>

      <Modal
        open={!!editKey}
        title={editKey ? t(`privacy.items.${editKey}.title`) : ''}
        width={640}
        onCancel={() => {
          if (!pSaving) setEditKey(null);
        }}
        onOk={() => void savePrivacy()}
        okText={t('privacy.save')}
        cancelText={t('common:common.cancel')}
        confirmLoading={pSaving}
        destroyOnHidden
      >
        {pError && <Alert type="error" showIcon message={pError} style={{ marginBottom: 12 }} />}
        {editKey && !isAllowOnly && (
          <>
            <Typography.Text strong style={{ display: 'block', fontSize: 13, marginBottom: 8 }}>
              {t(`privacy.items.${editKey}.header`)}
            </Typography.Text>
            <Radio.Group
              value={pOption}
              onChange={(event) => setPOption(event.target.value as PrivacyOption)}
              style={{ width: '100%' }}
            >
              <Flex vertical gap={8}>
                {editOptionList.map((option) => {
                  const locked = premiumLocked && option !== 'everyone';
                  const active = pOption === option;
                  return (
                    <Radio
                      key={option}
                      value={option}
                      disabled={locked}
                      style={{
                        marginInlineEnd: 0,
                        padding: '8px 12px',
                        borderRadius: 8,
                        border: `1px solid ${active ? 'var(--accent)' : 'var(--line-soft)'}`,
                        background: active ? 'var(--panel-3)' : 'transparent',
                        width: '100%',
                      }}
                    >
                      {t(`privacy.options.${option}`)}
                    </Radio>
                  );
                })}
              </Flex>
            </Radio.Group>
            {premiumLocked && (
              <Alert
                type="warning"
                showIcon
                message={t('privacy.items.voices.premiumHint')}
                style={{ marginTop: 12 }}
              />
            )}
            {editKey === 'phone_number' && (
              <Alert
                type="info"
                showIcon
                message={
                  pOption === 'nobody' && pFindOption !== 'everyone'
                    ? t('privacy.items.phone_number.warningContacts')
                    : t('privacy.items.phone_number.warning')
                }
                style={{ marginTop: 12 }}
              />
            )}
            {editKey === 'last_seen' && (
              <Alert type="info" showIcon message={t('privacy.items.last_seen.warning')} style={{ marginTop: 12 }} />
            )}
            {editKey === 'forwards' && (
              <Alert type="info" showIcon message={t('privacy.items.forwards.warning')} style={{ marginTop: 12 }} />
            )}
            {editKey === 'calls_p2p' && (
              <Alert type="info" showIcon message={t('privacy.items.calls_p2p.warning')} style={{ marginTop: 12 }} />
            )}
            {editKey === 'birthday' && !profileBirthday && (
              <Alert
                type="warning"
                showIcon
                message={t('privacy.items.birthday.notSet')}
                action={
                  <Button
                    size="small"
                    onClick={() => {
                      setEditKey(null);
                      setTab('profile');
                    }}
                  >
                    {t('privacy.goProfile')}
                  </Button>
                }
                style={{ marginTop: 12 }}
              />
            )}
            {editMeta.includeFindByPhone && pOption === 'nobody' && (
              <>
                <Divider style={{ margin: '14px 0 12px' }} />
                <Typography.Text strong style={{ display: 'block', fontSize: 13, marginBottom: 8 }}>
                  {t('privacy.items.phone_number.findHeader')}
                </Typography.Text>
                <Radio.Group
                  value={pFindOption}
                  onChange={(event) => setPFindOption(event.target.value as PrivacyOption)}
                  style={{ width: '100%' }}
                >
                  <Flex vertical gap={8}>
                    {(['everyone', 'contacts'] as PrivacyOption[]).map((option) => {
                      const active = pFindOption === option;
                      return (
                        <Radio
                          key={option}
                          value={option}
                          style={{
                            marginInlineEnd: 0,
                            padding: '8px 12px',
                            borderRadius: 8,
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--line-soft)'}`,
                            background: active ? 'var(--panel-3)' : 'transparent',
                            width: '100%',
                          }}
                        >
                          {t(`privacy.options.${option}`)}
                        </Radio>
                      );
                    })}
                  </Flex>
                </Radio.Group>
              </>
            )}
          </>
        )}

        {(showAlways || showNever) && (
          <>
            {!isAllowOnly && (
              <Typography.Text strong style={{ display: 'block', fontSize: 13, marginTop: 18, marginBottom: 4 }}>
                {t('privacy.exceptionsTitle')}
              </Typography.Text>
            )}
            {candidatesError ? (
              <Alert
                type="warning"
                showIcon
                style={{ marginTop: 8, marginBottom: 10 }}
                message={t('privacy.candidatesLoadFailed', { error: candidatesError })}
                action={
                  <Button size="small" loading={candidatesLoading} onClick={() => void loadPrivacyCandidates()}>
                    {t('privacy.retry')}
                  </Button>
                }
              />
            ) : (
              !candidatesLoading && (
                <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 6, marginBottom: 4 }}>
                  {candidateCount > 0 ? t('privacy.candidatesSummary', { count: candidateCount }) : t('privacy.candidatesNone')}
                </Typography.Text>
              )
            )}
          </>
        )}

        <Form layout="vertical" requiredMark={false} component={false}>
          {isAllowOnly && editKey && (
            <Form.Item
              label={t('privacy.items.no_paid_messages.allowLabel')}
              extra={t('privacy.items.no_paid_messages.hint')}
              style={{ marginBottom: 0 }}
            >
              {privacyUserSelect(pAllow, changePAllow, t('privacy.allowUsersPlaceholder'))}
            </Form.Item>
          )}
          {showAlways && !isAllowOnly && (
            <div style={{ marginTop: 8 }}>
              <Form.Item
                label={t(`privacy.exceptionLabels.${editMeta.labelKind}.allow`)}
                extra={exceptionsHint}
                style={{ marginBottom: 10 }}
              >
                {privacyUserSelect(pAllow, changePAllow, t('privacy.allowUsersPlaceholder'))}
              </Form.Item>
              {editMeta.allowPremiums && (
                <Checkbox
                  checked={pAllowPremiums}
                  onChange={(event) => setPAllowPremiums(event.target.checked)}
                  style={{ marginBottom: 6 }}
                >
                  {t('privacy.toggles.allowPremiums')}
                </Checkbox>
              )}
              {editMeta.allowMiniApps && (
                <Checkbox
                  checked={pAllowMiniapps}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setPAllowMiniapps(checked);
                    if (checked) setPExcludeMiniapps(false);
                  }}
                  style={{ marginBottom: 6 }}
                >
                  {t('privacy.toggles.allowMiniapps')}
                </Checkbox>
              )}
            </div>
          )}
          {showNever && (
            <div style={{ marginTop: 8 }}>
              <Form.Item
                label={t(`privacy.exceptionLabels.${editMeta.labelKind}.deny`)}
                extra={exceptionsHint}
                style={{ marginBottom: 10 }}
              >
                {privacyUserSelect(pExclude, changePExclude, t('privacy.excludeUsersPlaceholder'))}
              </Form.Item>
              {editMeta.allowMiniApps === 'both' && (
                <Checkbox
                  checked={pExcludeMiniapps}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setPExcludeMiniapps(checked);
                    if (checked) setPAllowMiniapps(false);
                  }}
                >
                  {t('privacy.toggles.excludeMiniapps')}
                </Checkbox>
              )}
            </div>
          )}
        </Form>
      </Modal>

      <Modal
        open={!!pwdModal}
        title={
          pwdModal === 'disable'
            ? t('security.twoFA.disableTitle')
            : pwdModal === 'change'
              ? t('security.twoFA.changeTitle')
              : t('security.twoFA.enableTitle')
        }
        onCancel={() => {
          if (!pwdSaving) setPwdModal(null);
        }}
        onOk={() => void submitPwdModal()}
        okText={
          pwdModal === 'disable'
            ? t('security.twoFA.disable')
            : pwdModal === 'change'
              ? t('security.twoFA.change')
              : t('security.twoFA.enable')
        }
        okButtonProps={pwdModal === 'disable' ? { danger: true } : undefined}
        cancelText={t('common:common.cancel')}
        confirmLoading={pwdSaving}
        destroyOnHidden
      >
        {pwdFormError && <Alert type="error" showIcon message={pwdFormError} style={{ marginBottom: 12 }} />}
        {pwdModal === 'disable' && (
          <Alert type="warning" showIcon message={t('security.twoFA.disableWarn')} style={{ marginBottom: 12 }} />
        )}
        <Form layout="vertical" requiredMark={false} component={false}>
          {pwdModal !== 'enable' && (
            <Form.Item label={t('security.twoFA.current')} style={{ marginBottom: 14 }}>
              <Input.Password
                value={pwdCurrent}
                onChange={(event) => setPwdCurrent(event.target.value)}
                autoComplete="current-password"
              />
            </Form.Item>
          )}
          {pwdModal !== 'disable' && (
            <>
              <Form.Item label={t('security.twoFA.new')} extra={t('security.twoFA.newHint')} style={{ marginBottom: 14 }}>
                <Input.Password
                  value={pwdNew}
                  onChange={(event) => setPwdNew(event.target.value)}
                  autoComplete="new-password"
                />
              </Form.Item>
              <Form.Item label={t('security.twoFA.confirm')} style={{ marginBottom: 14 }}>
                <Input.Password
                  value={pwdConfirm}
                  onChange={(event) => setPwdConfirm(event.target.value)}
                  autoComplete="new-password"
                />
              </Form.Item>
              <Form.Item label={t('security.twoFA.hintLabel')} extra={t('security.twoFA.hintHelp')} style={{ marginBottom: 0 }}>
                <Input value={pwdHint} onChange={(event) => setPwdHint(event.target.value)} maxLength={64} />
              </Form.Item>
            </>
          )}
        </Form>
      </Modal>

      <Modal
        open={emailModal}
        title={t('security.twoFA.emailTitle')}
        onCancel={() => {
          if (!emailSaving) setEmailModal(false);
        }}
        onOk={() => void submitEmailModal()}
        okText={t('security.twoFA.emailOk')}
        cancelText={t('common:common.cancel')}
        confirmLoading={emailSaving}
        destroyOnHidden
      >
        {emailFormError && <Alert type="error" showIcon message={emailFormError} style={{ marginBottom: 12 }} />}
        <Form layout="vertical" requiredMark={false} component={false}>
          {pwdState?.has_password && (
            <Form.Item label={t('security.twoFA.current')} style={{ marginBottom: 14 }}>
              <Input.Password
                value={emailCurrent}
                onChange={(event) => setEmailCurrent(event.target.value)}
                autoComplete="current-password"
              />
            </Form.Item>
          )}
          <Form.Item label={t('security.twoFA.email')} style={{ marginBottom: 0 }}>
            <Input
              value={emailInput}
              onChange={(event) => setEmailInput(event.target.value)}
              placeholder={t('security.twoFA.emailPlaceholder')}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={loginEmailModal}
        title={t('security.twoFA.loginEmailTitle')}
        onCancel={() => {
          if (!loginEmailSaving) setLoginEmailModal(false);
        }}
        onOk={() => void submitLoginEmailModal()}
        okText={t('security.twoFA.loginEmailOk')}
        cancelText={t('common:common.cancel')}
        confirmLoading={loginEmailSaving}
        destroyOnHidden
      >
        {loginEmailFormError && <Alert type="error" showIcon message={loginEmailFormError} style={{ marginBottom: 12 }} />}
        <Alert type="info" showIcon message={t('security.twoFA.loginEmailDesc')} style={{ marginBottom: 12 }} />
        <Form layout="vertical" requiredMark={false} component={false}>
          <Form.Item label={t('security.twoFA.loginEmail')} style={{ marginBottom: 0 }}>
            <Input
              value={loginEmailInput}
              onChange={(event) => setLoginEmailInput(event.target.value)}
              placeholder={t('security.twoFA.loginEmailPlaceholder')}
              onPressEnter={() => void submitLoginEmailModal()}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={emailCodeModal}
        title={
          emailCodePurpose === 'login'
            ? t('security.twoFA.loginEmailCodeTitle')
            : t('security.twoFA.emailCodeTitle')
        }
        onCancel={() => {
          if (!emailCodeSaving) setEmailCodeModal(false);
        }}
        onOk={() => void submitEmailCode()}
        okText={t('security.twoFA.confirmCode')}
        cancelText={t('common:common.cancel')}
        confirmLoading={emailCodeSaving}
        destroyOnHidden
      >
        {emailCodeError && <Alert type="error" showIcon message={emailCodeError} style={{ marginBottom: 12 }} />}
        <Alert
          type="info"
          showIcon
          message={
            emailCodePurpose === 'login'
              ? t('security.twoFA.loginEmailCodeHint', {
                  pattern: emailCodeTarget || '—',
                  length: emailCodeLength || 6,
                })
              : t('security.twoFA.emailCodeHint', { length: emailCodeLength || 6 })
          }
          style={{ marginBottom: 12 }}
        />
        <Input
          value={emailCode}
          onChange={(event) => setEmailCode(event.target.value)}
          placeholder={t('security.twoFA.emailCodePlaceholder')}
          onPressEnter={() => void submitEmailCode()}
        />
      </Modal>
    </Flex>
  );
}
