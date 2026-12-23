import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Flex,
  Image,
  Input,
  List,
  Modal,
  Row,
  Segmented,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
} from 'antd';
import { Aperture, Download, Eye, FileText, Film, Heart, Pin, RefreshCw, Send, Users } from 'lucide-react';
import { mcpCall, storyMediaUrl, unwrapMcp } from '../api';
import { ChatAvatar } from '../components/ChatAvatar';
import { useConfirm } from '../components/Confirm';
import { useToast } from '../components/Toast';
import { Empty } from '../components/ui';
import { useApp } from '../state/AppContext';
import type {
  StoryInfo,
  StoryReactionsResult,
  StorySource,
  StoryViewItem,
  StoryViewsResult,
} from '../types';
import { fetchAndSave, fmtBytes, fmtShort, fmtTime } from '../utils';

const STORY_PLACEHOLDER =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" fill="#1e2c3b"/><circle cx="120" cy="90" r="34" fill="none" stroke="#4a5a6e" stroke-width="6"/><circle cx="120" cy="90" r="12" fill="#4a5a6e"/></svg>',
  );

const STORY_REACTIONS = ['❤️', '🔥', '👍', '😂', '😢', '🎉'];

export function StoriesPage() {
  const { t } = useTranslation(['stories', 'common']);
  const { activeIndex, reloadKey, openChat } = useApp();
  const toast = useToast();
  const confirm = useConfirm();

  const [includeHidden, setIncludeHidden] = useState(false);
  const [sources, setSources] = useState<StorySource[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [selectedStoryId, setSelectedStoryId] = useState<number | null>(null);

  const [story, setStory] = useState<StoryInfo | null>(null);
  const [storyLoading, setStoryLoading] = useState(false);
  const [storyError, setStoryError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [reactionBusy, setReactionBusy] = useState('');

  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [viewersError, setViewersError] = useState('');
  const [viewersData, setViewersData] = useState<StoryViewsResult | null>(null);
  const [viewersMore, setViewersMore] = useState(false);

  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [reactionsLoading, setReactionsLoading] = useState(false);
  const [reactionsError, setReactionsError] = useState('');
  const [reactionsData, setReactionsData] = useState<StoryReactionsResult | null>(null);
  const [reactionsMore, setReactionsMore] = useState(false);

  const sourcesReqRef = useRef(0);

  // 置顶 / 归档故事（get_pinned_stories / get_archived_stories）
  const [peerChat, setPeerChat] = useState('');
  const [peerKind, setPeerKind] = useState<'pinned' | 'archived'>('pinned');
  const [peerStories, setPeerStories] = useState<Record<string, any> | null>(null);
  const [peerStoriesLoading, setPeerStoriesLoading] = useState(false);
  const [peerStoriesError, setPeerStoriesError] = useState('');

  // 可发起讨论的群组（get_groups_for_discussion）
  const [discussionGroups, setDiscussionGroups] = useState<any[] | null>(null);
  const [discussionTotal, setDiscussionTotal] = useState(0);
  const [discussionLoading, setDiscussionLoading] = useState(false);
  const [discussionError, setDiscussionError] = useState('');

  // 可发故事的频道（get_chats_to_send_story）
  const [storyChats, setStoryChats] = useState<any[] | null>(null);
  const [storyChatsTotal, setStoryChatsTotal] = useState(0);
  const [storyChatsLoading, setStoryChatsLoading] = useState(false);
  const [storyChatsError, setStoryChatsError] = useState('');

  // 按 ID 读取故事（get_stories_by_id）
  const [byIdChat, setByIdChat] = useState('');
  const [byIdInput, setByIdInput] = useState('');
  const [byIdFetch, setByIdFetch] = useState(true);
  const [byIdData, setByIdData] = useState<Record<string, any> | null>(null);
  const [byIdLoading, setByIdLoading] = useState(false);
  const [byIdError, setByIdError] = useState('');

  // 故事置顶管理（toggle_story_pinned / toggle_story_pinned_to_top）
  const [pinChat, setPinChat] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [pinAction, setPinAction] = useState<'pin' | 'unpin'>('pin');
  const [pinBusy, setPinBusy] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinResult, setPinResult] = useState<Record<string, any> | null>(null);

  const loadStoryChats = useCallback(async () => {
    setStoryChatsLoading(true);
    setStoryChatsError('');
    const args: Record<string, any> = {};
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<{ channels?: any[]; total?: number }>(await mcpCall('get_chats_to_send_story', args, 20));
    setStoryChatsLoading(false);
    if (!res.ok) {
      setStoryChats(null);
      setStoryChatsError(t('sendStory.loadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const channels = res.data?.channels || [];
    setStoryChats(channels);
    setStoryChatsTotal(res.data?.total ?? channels.length);
  }, [activeIndex, t]);

  useEffect(() => {
    setStoryChats(null);
    setStoryChatsError('');
    setPeerStories(null);
    setPeerStoriesError('');
    setDiscussionGroups(null);
    setDiscussionError('');
    setByIdData(null);
    setByIdError('');
    setPinResult(null);
    setPinError('');
  }, [activeIndex]);

  const loadPeerStories = async () => {
    const chat = peerChat.trim();
    if (!chat) {
      toast.warn(t('peerStories.chatRequired'));
      return;
    }
    setPeerStoriesLoading(true);
    setPeerStoriesError('');
    const args: Record<string, any> = { chat, limit: 20 };
    if (activeIndex !== null) args.account_index = activeIndex;
    const tool = peerKind === 'pinned' ? 'get_pinned_stories' : 'get_archived_stories';
    const res = unwrapMcp<Record<string, any>>(await mcpCall(tool, args, 25));
    setPeerStoriesLoading(false);
    if (!res.ok) {
      setPeerStories(null);
      setPeerStoriesError(t('peerStories.loadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setPeerStories(res.data || {});
  };

  const loadDiscussionGroups = async () => {
    setDiscussionLoading(true);
    setDiscussionError('');
    const args: Record<string, any> = {};
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<{ channels?: any[]; total?: number }>(
      await mcpCall('get_groups_for_discussion', args, 25),
    );
    setDiscussionLoading(false);
    if (!res.ok) {
      setDiscussionGroups(null);
      setDiscussionError(
        t('discussionGroups.loadFailed', { error: res.error || t('common:common.unknownError') }),
      );
      return;
    }
    const channels = res.data?.channels || [];
    setDiscussionGroups(channels);
    setDiscussionTotal(res.data?.total ?? channels.length);
  };

  const parseStoryIds = (input: string): number[] | null => {
    const ids = Array.from(
      new Set(
        input
          .split(/[\s,，;；]+/)
          .map((item) => item.trim())
          .filter(Boolean)
          .map((item) => Number(item)),
      ),
    );
    if (ids.length === 0 || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
      toast.warn(t('storyById.idsInvalid'));
      return null;
    }
    if (ids.length > 100) {
      toast.warn(t('storyById.tooMany'));
      return null;
    }
    return ids;
  };

  const loadStoriesById = async () => {
    const chat = byIdChat.trim();
    if (!chat) {
      toast.warn(t('storyById.chatRequired'));
      return;
    }
    const ids = parseStoryIds(byIdInput);
    if (!ids) return;
    setByIdLoading(true);
    setByIdError('');
    const args: Record<string, any> = { chat, story_ids: ids, fetch: byIdFetch };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<Record<string, any>>(await mcpCall('get_stories_by_id', args, 25));
    setByIdLoading(false);
    if (!res.ok) {
      setByIdData(null);
      setByIdError(t('storyById.loadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setByIdData(res.data || {});
  };

  const toggleStoryPin = async (tool: 'toggle_story_pinned' | 'toggle_story_pinned_to_top') => {
    const ids = parseStoryIds(pinInput);
    if (!ids) return;
    const chat = pinChat.trim();
    const pinned = pinAction === 'pin';
    const actionLabel = pinned ? t('storyPin.pin') : t('storyPin.unpin');
    const targetLabel = tool === 'toggle_story_pinned' ? t('storyPin.targetProfile') : t('storyPin.targetTop');
    const ok = await confirm({
      title: t('storyPin.confirmTitle', { action: actionLabel, target: targetLabel }),
      message: t('storyPin.confirmMessage', {
        tool,
        action: actionLabel,
        target: targetLabel,
        ids: ids.join(', '),
        chat: chat || t('storyPin.ownAccount'),
      }),
      confirmText: actionLabel,
      danger: true,
    });
    if (!ok) return;
    setPinBusy(tool);
    setPinError('');
    const args: Record<string, any> = { pinned, story_ids: ids };
    if (chat) args.chat = chat;
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<Record<string, any>>(await mcpCall(tool, args, 25));
    setPinBusy('');
    if (!res.ok) {
      setPinError(t('storyPin.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setPinResult({ ...(res.data || {}), tool });
    toast.ok(t('storyPin.done', { action: actionLabel, target: targetLabel, n: ids.length }));
  };

  const storyReqRef = useRef(0);
  const viewersReqRef = useRef(0);
  const reactionsReqRef = useRef(0);

  const loadSources = useCallback(async () => {
    const reqId = ++sourcesReqRef.current;
    setLoading(true);
    setError('');
    const args: Record<string, any> = { include_hidden: includeHidden, limit: 50, limit_stories: 20 };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<{ sources?: StorySource[] }>(await mcpCall('list_stories', args, 30));
    if (reqId !== sourcesReqRef.current) return;
    setLoading(false);
    if (!res.ok) {
      setSources([]);
      setError(t('loadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const list = res.data?.sources || [];
    setSources(list);
    setSelectedSourceId((prev) => (prev && list.some((item) => item.chat_id === prev) ? prev : list[0]?.chat_id || null));
  }, [activeIndex, includeHidden, t]);

  useEffect(() => {
    void loadSources();
  }, [loadSources, reloadKey]);

  // 切换账号时清空已选来源与故事详情
  useEffect(() => {
    setSelectedSourceId(null);
    setSelectedStoryId(null);
    setStory(null);
    setStoryError('');
    setViewersOpen(false);
    setReactionsOpen(false);
  }, [activeIndex]);

  // 切换来源时清空故事详情
  useEffect(() => {
    storyReqRef.current += 1;
    setSelectedStoryId(null);
    setStory(null);
    setStoryError('');
    setStoryLoading(false);
  }, [selectedSourceId]);

  const loadStory = useCallback(
    async (sourceChatId: string, storyId: number) => {
      const reqId = ++storyReqRef.current;
      setStoryLoading(true);
      setStoryError('');
      setStory(null);
      const args: Record<string, any> = { chat: sourceChatId, story_id: storyId, fetch: true };
      if (activeIndex !== null) args.account_index = activeIndex;
      const res = unwrapMcp<StoryInfo>(await mcpCall('get_story', args, 25));
      if (reqId !== storyReqRef.current) return;
      setStoryLoading(false);
      if (!res.ok) {
        setStoryError(t('detailFailed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      setStory(res.data || null);
    },
    [activeIndex, t],
  );

  const selectedSource = sources.find((item) => item.chat_id === selectedSourceId) || null;
  const stories = selectedSource?.stories || [];

  const selectStory = (storyId: number) => {
    if (!selectedSource) return;
    setSelectedStoryId(storyId);
    void loadStory(selectedSource.chat_id, storyId);
  };

  const downloadStory = async () => {
    if (!story) return;
    const media = story.media;
    if (!media || (!media.photo_id && !media.document_id)) {
      toast.warn(t('noMedia'));
      return;
    }
    setDownloading(true);
    try {
      const result = await fetchAndSave(
        storyMediaUrl(story.chat_id, story.story_id, { accountIndex: activeIndex, download: true }),
        `story_${story.chat_id}_${story.story_id}`,
      );
      if (!result.ok) {
        toast.error(t('downloadFailed', { error: result.error || t('common:common.unknownError') }));
        return;
      }
      toast.ok(t('downloadStarted'));
    } finally {
      setDownloading(false);
    }
  };

  const sendStoryReaction = async (emoji: string) => {
    if (!story || reactionBusy) return;
    const chatId = story.chat_id || selectedSource?.chat_id || '';
    if (!chatId) return;
    const ok = await confirm({
      title: t('reactionConfirmTitle'),
      message: t('reactionConfirm', { emoji, id: story.story_id }),
      confirmText: t('reactionSend'),
    });
    if (!ok) return;
    setReactionBusy(emoji);
    const args: Record<string, any> = { chat: chatId, story_id: story.story_id, emoji };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<{ reacted?: boolean }>(await mcpCall('send_story_reaction', args, 20));
    setReactionBusy('');
    if (!res.ok) {
      toast.error(t('reactionFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    toast.ok(t('reactionSent', { emoji }));
    void loadStory(chatId, story.story_id);
    void loadSources();
  };

  const fetchViews = async (storyInfo: StoryInfo, offset = 0, append = false) => {
    const reqId = ++viewersReqRef.current;
    if (append) setViewersMore(true);
    else {
      setViewersLoading(true);
      setViewersData(null);
    }
    setViewersError('');
    const args: Record<string, any> = { chat: storyInfo.chat_id, story_id: storyInfo.story_id, limit: 50 };
    if (offset > 0) args.offset = offset;
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<StoryViewsResult>(await mcpCall('get_story_views', args, 20));
    if (reqId !== viewersReqRef.current) return;
    setViewersLoading(false);
    setViewersMore(false);
    if (!res.ok) {
      setViewersError(t('viewersLoadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const data = res.data || {};
    setViewersData((prev) => {
      if (!append || !prev) return data;
      return { ...data, views: [...(prev.views || []), ...(data.views || [])] };
    });
  };

  const openViewers = () => {
    if (!story) return;
    setViewersOpen(true);
    void fetchViews(story, 0, false);
  };

  const fetchReactions = async (storyInfo: StoryInfo, offset = 0, append = false) => {
    const reqId = ++reactionsReqRef.current;
    if (append) setReactionsMore(true);
    else {
      setReactionsLoading(true);
      setReactionsData(null);
    }
    setReactionsError('');
    const args: Record<string, any> = { chat: storyInfo.chat_id, story_id: storyInfo.story_id, limit: 50 };
    if (offset > 0) args.offset = offset;
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = unwrapMcp<StoryReactionsResult>(await mcpCall('get_story_reactions', args, 20));
    if (reqId !== reactionsReqRef.current) return;
    setReactionsLoading(false);
    setReactionsMore(false);
    if (!res.ok) {
      setReactionsError(t('reactionsLoadFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const data = res.data || {};
    setReactionsData((prev) => {
      if (!append || !prev) return data;
      return { ...data, reactions: [...(prev.reactions || []), ...(data.reactions || [])] };
    });
  };

  const openReactions = () => {
    if (!story) return;
    setReactionsOpen(true);
    void fetchReactions(story, 0, false);
  };

  const kindLabel = (kind?: string) => {
    const key = kind || 'view';
    return t(`kindLabels.${key}`, { defaultValue: key });
  };

  const renderStoryCards = (stories: any[]) => (
    <Flex vertical gap={8}>
      {stories.map((item: any, index: number) => (
        <div
          key={`${item.story_id ?? index}`}
          style={{ padding: '8px 10px', border: '1px solid var(--line-soft)', borderRadius: 8 }}
        >
          <Flex wrap gap={8} align="center">
            <Typography.Text strong style={{ fontSize: 13 }}>
              {t('storyItemTitle', { id: item.story_id })}
            </Typography.Text>
            {item.date && (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {fmtTime(item.date)}
              </Typography.Text>
            )}
            {item.expires && (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {t('expiresAt', { time: fmtTime(item.expires) })}
              </Typography.Text>
            )}
            {item.pinned_to_top && <Tag color="gold">{t('flags.pinned')}</Tag>}
            {item.expired && <Tag>{t('flags.expired')}</Tag>}
            {item.media?.type && (
              <Tag>{t(`mediaTypes.${item.media.type}`, { defaultValue: item.media.type })}</Tag>
            )}
          </Flex>
          {item.caption && (
            <Typography.Paragraph
              type="secondary"
              style={{
                margin: '4px 0 0',
                fontSize: 12.5,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {item.caption}
            </Typography.Paragraph>
          )}
          <Flex wrap gap={6} style={{ marginTop: 6 }}>
            <Tag icon={<Eye size={11} />}>{t('viewsCount', { n: item.views ?? 0 })}</Tag>
            <Tag icon={<Heart size={11} />}>{t('reactionsCount', { n: item.reactions ?? 0 })}</Tag>
            <Tag>{t('forwardsCount', { n: item.forwards ?? 0 })}</Tag>
          </Flex>
        </div>
      ))}
    </Flex>
  );

  const renderPeople = (items: StoryViewItem[], emptyText: string) => {
    if (!items.length) {
      return <Empty title={emptyText} />;
    }
    return (
      <List
        size="small"
        dataSource={items}
        rowKey={(item) =>
          `${item.kind || 'view'}-${item.peer_id || item.name || item.username || ''}-${item.date || 0}-${item.emoji || ''}`
        }
        renderItem={(item) => (
          <List.Item
            extra={<Tag>{kindLabel(item.kind)}</Tag>}
          >
            <List.Item.Meta
              title={
                <Flex gap={8} wrap align="center">
                  <span>{item.name || (item.username ? `@${item.username}` : '') || item.peer_id || t('anonymous')}</span>
                  {item.emoji && <span style={{ fontSize: 16 }}>{item.emoji}</span>}
                  {!item.emoji && item.custom_emoji_id && <Tag color="purple">emoji {item.custom_emoji_id}</Tag>}
                </Flex>
              }
              description={
                <Flex gap={8} wrap align="center">
                  {item.username && <span>@{item.username}</span>}
                  {item.peer_id && <span className="mono">ID {item.peer_id}</span>}
                  {item.date && <span>{fmtTime(item.date)}</span>}
                </Flex>
              }
            />
          </List.Item>
        )}
      />
    );
  };

  const renderDetail = () => {
    if (selectedStoryId === null) {
      return <Empty title={t('detailEmpty')} />;
    }
    if (storyLoading) {
      return (
        <div className="loading-box">
          <Spin size="small" />
          {t('loadingDetail')}
        </div>
      );
    }
    if (storyError) {
      return <Alert type="error" showIcon message={storyError} />;
    }
    if (!story) return null;

    const media = story.media;
    const isPhoto = !!media && (media.type === 'photo' || (media.mime || '').startsWith('image/'));
    const chatId = story.chat_id || selectedSource?.chat_id || '';
    const privacyKey = story.privacy || 'other';
    const flags: string[] = [];
    if (story.mine) flags.push(t('flags.mine'));
    if (story.out) flags.push(t('flags.out'));
    if (story.pinned_to_top) flags.push(t('flags.pinned'));
    if (story.edited) flags.push(t('flags.edited'));
    if (story.expired) flags.push(t('flags.expired'));
    if (story.forbids_forward) flags.push(t('flags.forbidsForward'));
    if (story.in_profile) flags.push(t('flags.inProfile'));
    const mediaTypeKey = media?.type || 'unknown';
    const mediaRows = [
      { key: 'type', label: t('meta.mediaType'), value: t(`mediaTypes.${mediaTypeKey}`, { defaultValue: mediaTypeKey }) },
      media?.file_name ? { key: 'file_name', label: t('meta.fileName'), value: media.file_name } : null,
      media?.size !== undefined && media?.size !== null ? { key: 'size', label: t('meta.size'), value: fmtBytes(media.size) } : null,
      media?.width && media?.height
        ? { key: 'dimensions', label: t('meta.dimensions'), value: `${media.width} × ${media.height}` }
        : null,
      media?.duration_ms
        ? { key: 'duration', label: t('meta.duration'), value: `${(Number(media.duration_ms) / 1000).toFixed(1)} s` }
        : null,
    ].filter(Boolean) as { key: string; label: string; value: string }[];

    return (
      <Flex vertical gap={14}>
        <Flex vertical gap={10}>
          {isPhoto && chatId ? (
            <div>
              <Image
                src={storyMediaUrl(chatId, story.story_id, { accountIndex: activeIndex })}
                style={{ maxWidth: '100%', maxHeight: 420, objectFit: 'contain', borderRadius: 10 }}
                fallback={STORY_PLACEHOLDER}
                preview={{ mask: <span style={{ fontSize: 12 }}>{t('openMedia')}</span> }}
              />
            </div>
          ) : media ? (
            <Flex align="center" gap={12} className="story-media-placeholder">
              <div className="media-file-icon">{media.type === 'video' ? <Film size={20} /> : <FileText size={20} />}</div>
              <Flex vertical>
                <Typography.Text strong>{t(`mediaTypes.${mediaTypeKey}`, { defaultValue: mediaTypeKey })}</Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {media.file_name || media.mime || `story #${story.story_id}`}
                </Typography.Text>
              </Flex>
            </Flex>
          ) : (
            <Typography.Text type="secondary">{t('noCaption')}</Typography.Text>
          )}

          <Flex wrap gap={8} align="center">
            <Tag color="blue">{t(`privacyLabels.${privacyKey}`, { defaultValue: privacyKey })}</Tag>
            {flags.map((flag) => (
              <Tag key={flag}>{flag}</Tag>
            ))}
          </Flex>

          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('caption')}
            </Typography.Text>
            <Typography.Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {story.caption || t('noCaption')}
            </Typography.Paragraph>
          </div>

          <Flex wrap gap={8} align="center">
            <Tag icon={<Eye size={12} />}>{t('viewsCount', { n: story.views ?? 0 })}</Tag>
            <Tag icon={<Heart size={12} />}>{t('reactionsCount', { n: story.reactions ?? 0 })}</Tag>
            <Tag>{t('forwardsCount', { n: story.forwards ?? 0 })}</Tag>
          </Flex>

          <Space wrap>
            <Button icon={<Eye size={14} />} onClick={openViewers}>
              {t('viewers')}
            </Button>
            <Button icon={<Heart size={14} />} onClick={openReactions}>
              {t('reactions')}
            </Button>
            <Button
              icon={<Download size={14} />}
              loading={downloading}
              disabled={!media || (!media.photo_id && !media.document_id)}
              onClick={() => void downloadStory()}
            >
              {downloading ? t('downloading') : t('downloadMedia')}
            </Button>
          </Space>

          <Flex wrap gap={8} align="center">
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('reactionLabel')}
            </Typography.Text>
            {STORY_REACTIONS.map((emoji) => (
              <Button
                key={emoji}
                size="small"
                loading={reactionBusy === emoji}
                disabled={reactionBusy !== '' && reactionBusy !== emoji}
                onClick={() => void sendStoryReaction(emoji)}
              >
                {emoji}
              </Button>
            ))}
          </Flex>
        </Flex>

        <Descriptions
          size="small"
          bordered
          column={1}
          items={[
            {
              key: 'author',
              label: t('meta.author'),
              children: `${story.title || '—'}${story.username ? ` (@${story.username})` : ''}`,
            },
            {
              key: 'peerType',
              label: t('meta.peerType'),
              children: t(`peerTypes.${story.peer_type || 'unknown'}`, { defaultValue: story.peer_type || t('peerTypes.unknown') }),
            },
            { key: 'storyId', label: t('meta.storyId'), children: <span className="mono">{story.story_id}</span> },
            { key: 'date', label: t('meta.date'), children: fmtTime(story.date) },
            { key: 'expires', label: t('meta.expires'), children: fmtTime(story.expires) },
            ...mediaRows.map((row) => ({ key: row.key, label: row.label, children: row.value })),
            ...(story.repost?.source_title || story.repost?.source_name
              ? [
                  {
                    key: 'repost',
                    label: t('repost'),
                    children: `${story.repost.source_title || story.repost.source_name || ''}${
                      story.repost.source_story_id ? ` #${story.repost.source_story_id}` : ''
                    }`,
                  },
                ]
              : []),
            ...(story.album_ids?.length
              ? [{ key: 'albums', label: t('albumIds'), children: story.album_ids.join(', ') }]
              : []),
          ]}
        />
      </Flex>
    );
  };

  return (
    <Flex vertical gap={14}>
      <Card
        title={
          <Flex align="center" gap={8}>
            <Aperture size={16} />
            {t('title')}
          </Flex>
        }
        extra={
          <Space wrap>
            <Flex align="center" gap={8}>
              <Switch checked={includeHidden} onChange={setIncludeHidden} size="small" />
              <span>{t('includeHidden')}</span>
            </Flex>
            <Button icon={<RefreshCw size={14} />} loading={loading} onClick={() => void loadSources()}>
              {t('refresh')}
            </Button>
          </Space>
        }
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
          {t('subtitle')}
        </Typography.Paragraph>
      </Card>

      {error && <Alert type="error" showIcon message={error} />}

      <Card
        title={
          <Flex align="center" gap={8}>
            <Send size={16} />
            {t('sendStory.title')}
          </Flex>
        }
        extra={
          <Button
            size="small"
            type="primary"
            icon={<RefreshCw size={13} />}
            loading={storyChatsLoading}
            onClick={() => void loadStoryChats()}
          >
            {t('sendStory.submit')}
          </Button>
        }
      >
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('sendStory.hintPrefix')}
          <span className="mono">get_chats_to_send_story</span>
          {t('sendStory.hintSuffix')}
        </Typography.Text>
        {storyChatsError && <Alert type="error" showIcon message={storyChatsError} style={{ marginTop: 10 }} />}
        {storyChats && (
          <Flex vertical gap={10} style={{ marginTop: 10 }}>
            <Flex wrap gap={6} align="center">
              <Tag>{t('sendStory.count', { n: storyChats.length })}</Tag>
              <Tag>{t('sendStory.total', { n: storyChatsTotal })}</Tag>
            </Flex>
            {storyChats.length === 0 ? (
              <Empty title={t('sendStory.emptyTitle')} hint={t('sendStory.emptyHint')} />
            ) : (
              <Flex vertical gap={8}>
                {storyChats.map((item: any) => (
                  <Flex
                    key={item.chat_id || item.username || item.title}
                    align="center"
                    wrap
                    gap={10}
                    style={{ padding: '8px 10px', border: '1px solid var(--line-soft)', borderRadius: 8 }}
                  >
                    <ChatAvatar
                      chatId={String(item.chat_id || '')}
                      title={item.title}
                      type={item.type || 'channel'}
                      accountIndex={activeIndex}
                      size={36}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <Flex align="center" wrap gap={6}>
                        <Typography.Text strong>{item.title || item.username || item.chat_id || '—'}</Typography.Text>
                        {item.username && <Typography.Text type="secondary">@{item.username}</Typography.Text>}
                        {item.broadcast && <Tag>{t('sendStory.broadcast')}</Tag>}
                        {item.megagroup && <Tag>{t('sendStory.megagroup')}</Tag>}
                        {item.forum && <Tag>{t('sendStory.forum')}</Tag>}
                        {item.is_public && <Tag color="green">{t('sendStory.public')}</Tag>}
                      </Flex>
                      <Flex wrap gap={8} style={{ marginTop: 2 }}>
                        {item.chat_id && (
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            <span className="mono">{item.chat_id}</span>
                          </Typography.Text>
                        )}
                        {item.members_count !== undefined && item.members_count !== null && (
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            {t('sendStory.members', { n: fmtShort(item.members_count) })}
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
                        {t('sendStory.openChat')}
                      </Button>
                    )}
                  </Flex>
                ))}
              </Flex>
            )}
          </Flex>
        )}
      </Card>

      <Row gutter={[14, 14]}>
        <Col xs={24} lg={12}>
          <Card
            title={
              <Flex align="center" gap={8}>
                <Pin size={16} />
                <span>{t('peerStories.title')}</span>
              </Flex>
            }
          >
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t('peerStories.hint')}
            </Typography.Text>
            <Flex gap={8} wrap align="center" style={{ marginTop: 10 }}>
              <Input
                style={{ flex: '1 1 200px', maxWidth: 300 }}
                value={peerChat}
                onChange={(event) => setPeerChat(event.target.value)}
                placeholder={t('peerStories.chatPlaceholder')}
                onPressEnter={() => void loadPeerStories()}
              />
              {selectedSource && (
                <Button size="small" onClick={() => setPeerChat(selectedSource.chat_id)}>
                  {t('peerStories.useCurrent')}
                </Button>
              )}
              <Segmented
                size="small"
                value={peerKind}
                onChange={(value) => {
                  setPeerKind(value as 'pinned' | 'archived');
                  setPeerStories(null);
                  setPeerStoriesError('');
                }}
                options={[
                  { value: 'pinned', label: t('peerStories.kindPinned') },
                  { value: 'archived', label: t('peerStories.kindArchived') },
                ]}
              />
              <Button type="primary" size="small" loading={peerStoriesLoading} onClick={() => void loadPeerStories()}>
                {t('peerStories.load')}
              </Button>
            </Flex>
            {peerStoriesError && <Alert type="error" showIcon message={peerStoriesError} style={{ marginTop: 10 }} />}
            {peerStories && (
              <Flex vertical gap={10} style={{ marginTop: 10 }}>
                <Flex wrap gap={6} align="center">
                  <Tag>{t('peerStories.count', { n: peerStories.count ?? peerStories.stories?.length ?? 0 })}</Tag>
                  <Tag>{t('peerStories.total', { n: peerStories.total ?? 0 })}</Tag>
                  <Tag color="blue">{String(peerStories.kind || peerKind)}</Tag>
                  {peerStories.chat_id && (
                    <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                      chat_id {peerStories.chat_id}
                    </Typography.Text>
                  )}
                  {peerStories.pinned_to_top !== undefined && peerStories.pinned_to_top !== null && (
                    <Tag color="gold">{t('peerStories.pinnedToTop', { id: peerStories.pinned_to_top })}</Tag>
                  )}
                </Flex>
                {(peerStories.stories || []).length === 0 ? (
                  <Empty title={t('peerStories.emptyTitle')} hint={t('peerStories.emptyHint')} />
                ) : (
                  renderStoryCards(peerStories.stories || [])
                )}
              </Flex>
            )}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card
            title={
              <Flex align="center" gap={8}>
                <Users size={16} />
                <span>{t('discussionGroups.title')}</span>
              </Flex>
            }
            extra={
              <Button
                size="small"
                type="primary"
                icon={<RefreshCw size={13} />}
                loading={discussionLoading}
                onClick={() => void loadDiscussionGroups()}
              >
                {t('discussionGroups.load')}
              </Button>
            }
          >
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t('discussionGroups.hint')}
            </Typography.Text>
            {discussionError && <Alert type="error" showIcon message={discussionError} style={{ marginTop: 10 }} />}
            {discussionGroups && (
              <Flex vertical gap={10} style={{ marginTop: 10 }}>
                <Flex wrap gap={6} align="center">
                  <Tag>{t('discussionGroups.count', { n: discussionGroups.length })}</Tag>
                  <Tag>{t('discussionGroups.total', { n: discussionTotal })}</Tag>
                </Flex>
                {discussionGroups.length === 0 ? (
                  <Empty title={t('discussionGroups.emptyTitle')} hint={t('discussionGroups.emptyHint')} />
                ) : (
                  <Flex vertical gap={8}>
                    {discussionGroups.map((item: any) => (
                      <Flex
                        key={item.chat_id || item.username || item.title}
                        align="center"
                        wrap
                        gap={10}
                        style={{ padding: '8px 10px', border: '1px solid var(--line-soft)', borderRadius: 8 }}
                      >
                        <ChatAvatar
                          chatId={String(item.chat_id || '')}
                          title={item.title}
                          type={item.type || 'channel'}
                          accountIndex={activeIndex}
                          size={32}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Flex align="center" wrap gap={6}>
                            <Typography.Text strong>{item.title || item.username || item.chat_id || '—'}</Typography.Text>
                            {item.username && <Typography.Text type="secondary">@{item.username}</Typography.Text>}
                            {item.megagroup && <Tag>{t('sendStory.megagroup')}</Tag>}
                          </Flex>
                          <Flex wrap gap={8} style={{ marginTop: 2 }}>
                            {item.chat_id && (
                              <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                                {item.chat_id}
                              </Typography.Text>
                            )}
                            {item.members_count !== undefined && item.members_count !== null && (
                              <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                                {t('sendStory.members', { n: fmtShort(item.members_count) })}
                              </Typography.Text>
                            )}
                          </Flex>
                        </div>
                        {item.chat_id && (
                          <Button
                            size="small"
                            onClick={() =>
                              openChat({
                                chat_id: String(item.chat_id),
                                title: item.title || String(item.chat_id),
                                type: item.type || 'channel',
                                username: item.username,
                              })
                            }
                          >
                            {t('sendStory.openChat')}
                          </Button>
                        )}
                      </Flex>
                    ))}
                  </Flex>
                )}
              </Flex>
            )}
          </Card>
        </Col>
      </Row>

      <Row gutter={[14, 14]}>
        <Col xs={24} lg={12}>
          <Card
            title={
              <Flex align="center" gap={8}>
                <Eye size={16} />
                <span>{t('storyById.title')}</span>
              </Flex>
            }
          >
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t('storyById.hint')}
            </Typography.Text>
            <Flex gap={8} wrap align="center" style={{ marginTop: 10 }}>
              <Input
                style={{ flex: '1 1 200px', maxWidth: 300 }}
                value={byIdChat}
                onChange={(event) => setByIdChat(event.target.value)}
                placeholder={t('storyById.chatPlaceholder')}
                onPressEnter={() => void loadStoriesById()}
              />
              {selectedSource && (
                <Button size="small" onClick={() => setByIdChat(selectedSource.chat_id)}>
                  {t('peerStories.useCurrent')}
                </Button>
              )}
            </Flex>
            <Flex gap={8} wrap align="center" style={{ marginTop: 8 }}>
              <Input
                style={{ flex: '1 1 200px', maxWidth: 300 }}
                value={byIdInput}
                onChange={(event) => setByIdInput(event.target.value)}
                placeholder={t('storyById.idsPlaceholder')}
                onPressEnter={() => void loadStoriesById()}
              />
              <Checkbox checked={byIdFetch} onChange={(event) => setByIdFetch(event.target.checked)}>
                {t('storyById.fetchLabel')}
              </Checkbox>
              <Button type="primary" size="small" loading={byIdLoading} onClick={() => void loadStoriesById()}>
                {t('storyById.load')}
              </Button>
            </Flex>
            {byIdError && <Alert type="error" showIcon message={byIdError} style={{ marginTop: 10 }} />}
            {byIdData && (
              <Flex vertical gap={10} style={{ marginTop: 10 }}>
                <Flex wrap gap={6} align="center">
                  <Tag>{t('storyById.count', { n: byIdData.count ?? byIdData.stories?.length ?? 0 })}</Tag>
                  {typeof byIdData.missing_count === 'number' && byIdData.missing_count > 0 && (
                    <Tag color="red">{t('storyById.missingCount', { n: byIdData.missing_count })}</Tag>
                  )}
                  {byIdData.chat_id && (
                    <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                      chat_id {byIdData.chat_id}
                    </Typography.Text>
                  )}
                  {byIdData.title && (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {byIdData.title}
                    </Typography.Text>
                  )}
                </Flex>
                {(byIdData.missing_ids || []).length > 0 && (
                  <Flex wrap gap={6} align="center">
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t('storyById.missingIds')}:
                    </Typography.Text>
                    {(byIdData.missing_ids || []).map((id: any) => (
                      <Tag key={String(id)}>#{String(id)}</Tag>
                    ))}
                  </Flex>
                )}
                {(byIdData.stories || []).length === 0 ? (
                  <Empty title={t('storyById.emptyTitle')} hint={t('storyById.emptyHint')} />
                ) : (
                  renderStoryCards(byIdData.stories || [])
                )}
              </Flex>
            )}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card
            title={
              <Flex align="center" gap={8}>
                <Pin size={16} />
                <span>{t('storyPin.title')}</span>
              </Flex>
            }
          >
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t('storyPin.hint')}
            </Typography.Text>
            <Flex gap={8} wrap align="center" style={{ marginTop: 10 }}>
              <Input
                style={{ flex: '1 1 200px', maxWidth: 300 }}
                value={pinChat}
                onChange={(event) => setPinChat(event.target.value)}
                placeholder={t('storyPin.chatPlaceholder')}
              />
              {selectedSource && (
                <Button size="small" onClick={() => setPinChat(selectedSource.chat_id)}>
                  {t('peerStories.useCurrent')}
                </Button>
              )}
            </Flex>
            <Flex gap={8} wrap align="center" style={{ marginTop: 8 }}>
              <Input
                style={{ flex: '1 1 180px', maxWidth: 280 }}
                value={pinInput}
                onChange={(event) => setPinInput(event.target.value)}
                placeholder={t('storyPin.idsPlaceholder')}
              />
              <Segmented
                size="small"
                value={pinAction}
                onChange={(value) => setPinAction(value as 'pin' | 'unpin')}
                options={[
                  { value: 'pin', label: t('storyPin.pin') },
                  { value: 'unpin', label: t('storyPin.unpin') },
                ]}
              />
            </Flex>
            <Flex gap={8} wrap align="center" style={{ marginTop: 8 }}>
              <Button
                type="primary"
                size="small"
                loading={pinBusy === 'toggle_story_pinned'}
                disabled={pinBusy !== '' && pinBusy !== 'toggle_story_pinned'}
                onClick={() => void toggleStoryPin('toggle_story_pinned')}
              >
                {t('storyPin.togglePinned')}
              </Button>
              <Button
                size="small"
                loading={pinBusy === 'toggle_story_pinned_to_top'}
                disabled={pinBusy !== '' && pinBusy !== 'toggle_story_pinned_to_top'}
                onClick={() => void toggleStoryPin('toggle_story_pinned_to_top')}
              >
                {t('storyPin.togglePinnedToTop')}
              </Button>
            </Flex>
            {pinError && <Alert type="error" showIcon message={pinError} style={{ marginTop: 10 }} />}
            {pinResult && (
              <Flex vertical gap={8} style={{ marginTop: 10 }}>
                <Flex wrap gap={6} align="center">
                  <Tag color="green">{t('storyPin.updated')}</Tag>
                  <Tag color="blue">{String(pinResult.tool)}</Tag>
                  <Tag>{pinResult.pinned ? t('storyPin.pinnedTag') : t('storyPin.unpinnedTag')}</Tag>
                  <Tag>{t('storyPin.changedCount', { n: pinResult.count ?? pinResult.story_ids?.length ?? 0 })}</Tag>
                  {pinResult.chat_id && (
                    <Typography.Text type="secondary" className="mono" style={{ fontSize: 11.5 }}>
                      chat_id {pinResult.chat_id}
                    </Typography.Text>
                  )}
                </Flex>
                <Flex wrap gap={6} align="center">
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    story_ids:
                  </Typography.Text>
                  {(pinResult.story_ids || []).length === 0 ? (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      —
                    </Typography.Text>
                  ) : (
                    (pinResult.story_ids || []).map((id: any) => <Tag key={String(id)}>#{String(id)}</Tag>)
                  )}
                </Flex>
                {Array.isArray(pinResult.pinned_to_top) && (
                  <Flex wrap gap={6} align="center">
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      pinned_to_top:
                    </Typography.Text>
                    {pinResult.pinned_to_top.length === 0 ? (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        —
                      </Typography.Text>
                    ) : (
                      pinResult.pinned_to_top.map((id: any) => <Tag key={String(id)} color="gold">#{String(id)}</Tag>)
                    )}
                  </Flex>
                )}
              </Flex>
            )}
          </Card>
        </Col>
      </Row>

      <Row gutter={[14, 14]}>
        <Col xs={24} lg={9} xl={8}>
          <Card
            title={
              <Flex align="center" gap={8} wrap>
                <span>{t('sourcesTitle')}</span>
                <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>
                  {t('sourcesCount', { n: sources.length })}
                </Typography.Text>
              </Flex>
            }
          >
            {loading && sources.length === 0 ? (
              <div className="loading-box">
                <Spin size="small" />
                {t('common:common.loading')}
              </div>
            ) : sources.length === 0 ? (
              <Empty title={t('sourcesEmptyTitle')} hint={t('sourcesEmptyHint')} />
            ) : (
              <List
                split={false}
                dataSource={sources}
                rowKey={(item) => item.chat_id}
                renderItem={(item) => {
                  const selected = item.chat_id === selectedSourceId;
                  return (
                    <List.Item
                      onClick={() => setSelectedSourceId(item.chat_id)}
                      style={{
                        cursor: 'pointer',
                        borderRadius: 8,
                        padding: '8px 10px',
                        background: selected ? 'var(--accent-soft)' : undefined,
                        border: selected ? '1px solid var(--accent-border)' : '1px solid transparent',
                        marginBottom: 4,
                      }}
                    >
                      <List.Item.Meta
                        avatar={
                          <Badge count={item.unread_count || 0} size="small" offset={[-4, 4]}>
                            <ChatAvatar
                              chatId={item.chat_id}
                              title={item.title}
                              type={item.type}
                              accountIndex={activeIndex}
                              size={38}
                            />
                          </Badge>
                        }
                        title={
                          <Flex gap={6} wrap align="center">
                            <span>{item.title || item.chat_id}</span>
                            {item.hidden && <Tag color="default">{t('hiddenTag')}</Tag>}
                            {item.premium && <Tag color="gold">{t('premiumTag')}</Tag>}
                          </Flex>
                        }
                        description={
                          <Flex gap={6} wrap align="center" style={{ fontSize: 12 }}>
                            {item.username && <span>@{item.username}</span>}
                            <span>{t('storyCount', { n: item.count ?? item.stories?.length ?? 0 })}</span>
                            {!!item.unread_count && <Tag color="blue">{t('unreadBadge', { n: item.unread_count })}</Tag>}
                          </Flex>
                        }
                      />
                    </List.Item>
                  );
                }}
              />
            )}
          </Card>
        </Col>

        <Col xs={24} lg={15} xl={16}>
          {!selectedSource ? (
            <Card>
              <Empty title={t('selectHint')} />
            </Card>
          ) : (
            <Flex vertical gap={14}>
              <Card
                title={
                  <Flex align="center" gap={8} wrap>
                    <span>{t('storiesTitle')}</span>
                    <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12 }}>
                      {selectedSource.title || selectedSource.chat_id} · {t('storyCount', { n: stories.length })}
                    </Typography.Text>
                  </Flex>
                }
              >
                {stories.length === 0 ? (
                  <Empty title={t('sourcesEmptyTitle')} />
                ) : (
                  <List
                    size="small"
                    split={false}
                    dataSource={stories}
                    rowKey={(item) => item.story_id}
                    renderItem={(item, index) => {
                      const selected = item.story_id === selectedStoryId;
                      const unread = index < (selectedSource.unread_count || 0);
                      return (
                        <List.Item
                          onClick={() => selectStory(item.story_id)}
                          style={{
                            cursor: 'pointer',
                            borderRadius: 8,
                            padding: '8px 10px',
                            background: selected ? 'var(--accent-soft)' : undefined,
                            border: selected ? '1px solid var(--accent-border)' : '1px solid transparent',
                            marginBottom: 4,
                          }}
                        >
                          <Flex align="center" gap={8} wrap style={{ width: '100%' }}>
                            <span className="mono">{t('storyItemTitle', { id: item.story_id })}</span>
                            {item.date && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {fmtShort(item.date)}
                              </Typography.Text>
                            )}
                            {item.expires && (
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {t('expiresAt', { time: fmtTime(item.expires) })}
                              </Typography.Text>
                            )}
                            <span className="spacer" />
                            {unread && <Tag color="blue">{t('unread')}</Tag>}
                            {item.video_stream && <Tag color="purple">{t('videoTag')}</Tag>}
                          </Flex>
                        </List.Item>
                      );
                    }}
                  />
                )}
              </Card>

              <Card title={t('detailTitle')}>{renderDetail()}</Card>
            </Flex>
          )}
        </Col>
      </Row>

      <Modal
        open={viewersOpen}
        title={story ? t('viewersTitle', { id: story.story_id }) : ''}
        onCancel={() => setViewersOpen(false)}
        footer={null}
        width={560}
      >
        <Flex vertical gap={10}>
          {viewersError && <Alert type="error" showIcon message={viewersError} />}
          {viewersLoading ? (
            <div className="loading-box">
              <Spin size="small" />
              {t('common:common.loading')}
            </div>
          ) : viewersData ? (
            <>
              <Flex gap={8} wrap>
                <Tag>{t('viewsCount', { n: viewersData.views_count ?? 0 })}</Tag>
                <Tag>{t('forwardsCount', { n: viewersData.forwards_count ?? 0 })}</Tag>
                <Tag>{t('reactionsCount', { n: viewersData.reactions_count ?? 0 })}</Tag>
              </Flex>
              {renderPeople(viewersData.views || [], t('viewersEmpty'))}
              {viewersData.next_offset !== undefined && viewersData.next_offset !== null && story && (
                <Button loading={viewersMore} onClick={() => void fetchViews(story, viewersData.next_offset!, true)}>
                  {t('loadMore')}
                </Button>
              )}
            </>
          ) : null}
        </Flex>
      </Modal>

      <Modal
        open={reactionsOpen}
        title={story ? t('reactionsTitle', { id: story.story_id }) : ''}
        onCancel={() => setReactionsOpen(false)}
        footer={null}
        width={560}
      >
        <Flex vertical gap={10}>
          {reactionsError && <Alert type="error" showIcon message={reactionsError} />}
          {reactionsLoading ? (
            <div className="loading-box">
              <Spin size="small" />
              {t('common:common.loading')}
            </div>
          ) : reactionsData ? (
            <>
              <Flex gap={8} wrap>
                <Tag>{t('reactionsCount', { n: reactionsData.total ?? reactionsData.count ?? 0 })}</Tag>
              </Flex>
              {renderPeople(reactionsData.reactions || [], t('reactionsEmpty'))}
              {reactionsData.next_offset !== undefined && reactionsData.next_offset !== null && story && (
                <Button
                  loading={reactionsMore}
                  onClick={() => void fetchReactions(story, reactionsData.next_offset!, true)}
                >
                  {t('loadMore')}
                </Button>
              )}
            </>
          ) : null}
        </Flex>
      </Modal>
    </Flex>
  );
}
