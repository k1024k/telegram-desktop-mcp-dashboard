import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert, Button, Card, Col, Collapse, Flex, Input, InputNumber, Row, Segmented, Tabs, Typography } from 'antd';
import { Layers, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { control, getCatalog } from '../api';
import { ChatPicker } from '../components/ChatPicker';
import { ForumTopicsPanel } from '../components/ForumTopicsPanel';
import { PollMessagePicker } from '../components/PollMessagePicker';
import { ScenarioSummary } from '../components/ScenarioSummary';
import { ToolCard, type FieldOverride } from '../components/ToolCard';
import { Empty, LoadingBox } from '../components/ui';
import { toolDescription } from '../i18n/mcpContent';
import { useApp } from '../state/AppContext';
import type { Catalog, Chat, ToolDef } from '../types';
import { formatAccount } from '../utils';

type MsgSection = 'read' | 'send' | 'stickers';
type ChatSection = 'manage' | 'folders' | 'communities';
type TabKey = 'forum' | 'polls' | 'stories' | 'contacts' | 'messages' | 'chats' | 'misc';

interface CardOpts {
  hiddenKeys?: string[];
  preset?: Record<string, any>;
  disabled?: boolean;
}

interface ScenarioDef {
  tool: string;
  fields: string[];
  full?: boolean;
}

const TAB_KEYS: TabKey[] = ['forum', 'polls', 'stories', 'contacts', 'messages', 'chats', 'misc'];

const FORUM_TOOLS = ['get_forum_topics_by_id', 'reorder_pinned_forum_topics', 'list_forum_topic_icons'];
const POLL_SEND_TOOLS = ['send_poll'];
const POLL_INSPECT_TOOLS = ['get_poll_results', 'vote_poll', 'retract_vote', 'get_poll_voters', 'close_poll'];
const STORY_MANAGE_TOOLS = ['send_story', 'send_story_to_chat', 'list_my_stories', 'edit_story'];
const STORY_ALBUM_TOOLS = [
  'get_story_albums',
  'get_story_album_stories',
  'create_story_album',
  'update_story_album',
  'reorder_story_albums',
];
const CONTACT_TOOLS = [
  'get_full_user',
  'get_user_status',
  'get_common_chats',
  'list_contact_aliases',
  'set_contact_alias',
  'delete_contact_alias',
  'import_contacts',
];

const READ_TOOLS = [
  'get_message_by_link',
  'get_message_link',
  'get_messages_by_ids',
  'get_history',
  'translate_message',
  'get_message_views',
  'get_message_reads',
  'get_message_stats',
  'get_channel_stats',
  'get_message_reactions',
  'get_reaction_users',
  'get_post_comments',
  'get_message_edit_data',
  'get_send_status',
  'wait_for_new_message',
  'get_call_history',
  'get_invite_importers',
];

const SEND_TOOLS = [
  'reply_to_message',
  'send_contact',
  'send_location',
  'send_dice',
  'send_todo_list',
  'send_typing',
  'send_sticker',
  'send_existing_media',
  'send_voice',
  'send_video',
  'send_animation',
  'send_audio',
  'send_video_note',
  'send_album',
  'edit_caption',
  'edit_message_media',
  'toggle_todo_item',
  'unpin_all_messages',
];

const STICKER_TOOLS = ['get_sticker_sets', 'search_stickers', 'get_sticker_set', 'get_saved_gifs', 'get_attached_stickers'];

const MANAGE_TOOLS = [
  'join_chat',
  'create_group',
  'create_channel',
  'edit_chat_info',
  'set_chat_photo',
  'set_chat_username',
  'set_chat_member_rank',
  'get_chat_member',
  'edit_invite_link',
  'get_chat_available_reactions',
  'set_chat_available_reactions',
  'set_chat_discussion',
  'list_archived_chats',
  'export_chat_history',
  'export_unread_messages',
  'export_channel_admin_log',
  'get_chat_boost_status',
  'get_chat_boost_list',
  'update_personal_channel',
];

const FOLDER_TOOLS = [
  'create_folder',
  'update_folder',
  'reorder_folders',
  'add_chat_to_folder',
  'remove_chat_from_folder',
];

const COMMUNITY_TOOLS = [
  'list_communities',
  'create_community',
  'edit_community',
  'add_community_chat',
  'remove_community_chat',
  'set_community_collapsed',
  'get_community_peer_link_requests',
  'approve_community_request',
  'decline_community_request',
  'approve_all_community_requests',
  'decline_all_community_requests',
  'unban_community_participant',
  'get_community_participant_chats',
];

const MISC_ACCOUNT_TOOLS = ['passkey_register_start', 'passkey_register_submit'];
const MISC_BOT_TOOLS = [
  'get_bot_commands',
  'set_bot_commands',
  'reset_bot_commands',
  'get_attach_menu_bots',
  'get_attach_menu_bot',
  'toggle_bot_in_attach_menu',
];
const MISC_SAVED_TOOLS = [
  'get_saved_ringtones',
  'save_ringtone',
  'get_saved_dialogs',
  'get_pinned_saved_dialogs',
  'get_saved_history',
  'toggle_saved_dialog_pin',
  'get_available_effects',
  'get_emoji_keywords',
  'get_emoji_keywords_languages',
  'get_suggested_dialog_filters',
  'wait_for_events',
];

const DANGER_TOOLS = [
  'logout_account',
  'delete_account',
  'qr_login_accept',
  'delete_chat',
  'leave_chat',
  'migrate_chat_to_supergroup',
  'clear_chat_history',
  'remove_chat_photo',
  'delete_invite_link',
  'delete_revoked_invite_links',
  'unlink_chat_discussion',
  'delete_folder',
  'delete_community',
  'ban_community_participant',
  'delete_story',
  'delete_story_album',
  'delete_contact',
  'delete_contacts',
  'report_reaction',
];

const DANGER_SET = new Set(DANGER_TOOLS);

const ALL_CARD_TOOLS: string[] = Array.from(
  new Set([
    ...FORUM_TOOLS,
    ...POLL_SEND_TOOLS,
    ...POLL_INSPECT_TOOLS,
    ...STORY_MANAGE_TOOLS,
    ...STORY_ALBUM_TOOLS,
    ...CONTACT_TOOLS,
    ...READ_TOOLS,
    ...SEND_TOOLS,
    ...STICKER_TOOLS,
    ...MANAGE_TOOLS,
    ...FOLDER_TOOLS,
    ...COMMUNITY_TOOLS,
    ...MISC_ACCOUNT_TOOLS,
    ...MISC_BOT_TOOLS,
    ...MISC_SAVED_TOOLS,
    ...DANGER_TOOLS,
  ]),
);

const ADVANCED_TOOL_COUNT = ALL_CARD_TOOLS.filter((name) => !DANGER_SET.has(name)).length;

const SCENARIOS: ScenarioDef[] = [
  { tool: 'get_full_user', fields: ['user', 'fetch'] },
  { tool: 'get_user_status', fields: ['user'] },
  { tool: 'get_common_chats', fields: ['user', 'limit'] },
  { tool: 'translate_message', fields: ['to_lang', 'text', 'chat', 'message_id'] },
  { tool: 'get_message_link', fields: ['chat', 'message_id'] },
  { tool: 'get_message_by_link', fields: ['link'] },
  { tool: 'get_message_reactions', fields: ['chat', 'message_id'] },
  { tool: 'reply_to_message', fields: ['chat', 'message_id', 'text'] },
  { tool: 'send_location', fields: ['chat', 'latitude', 'longitude', 'title', 'address'] },
  { tool: 'send_dice', fields: ['chat', 'emoji'] },
  { tool: 'create_folder', fields: ['title', 'icon_emoji'] },
  { tool: 'search_stickers', fields: ['query', 'limit'] },
  {
    tool: 'send_poll',
    fields: [
      'chat',
      'question',
      'options',
      'quiz',
      'correct_option',
      'multiple_choice',
      'public_votes',
      'close_period',
      'description',
    ],
    full: true,
  },
  { tool: 'get_poll_results', fields: ['chat', 'message_id', 'refresh'], full: true },
  { tool: 'vote_poll', fields: ['chat', 'message_id', 'options'], full: true },
  { tool: 'get_history', fields: ['chat', 'limit', 'fetch'], full: true },
  { tool: 'list_my_stories', fields: ['chat', 'fetch'], full: true },
  { tool: 'send_story', fields: ['file_path', 'caption', 'privacy', 'period', 'pinned', 'no_forwards'], full: true },
];

export function ExtrasPage() {
  const { t } = useTranslation(['extras', 'common']);
  const { activeIndex, accounts, reloadKey } = useApp();

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [chatsError, setChatsError] = useState('');

  const [search, setSearch] = useState('');
  const [advOpen, setAdvOpen] = useState<string[]>([]);
  const [tab, setTab] = useState<TabKey>('forum');
  const [forumChat, setForumChat] = useState('');
  const [pollChat, setPollChat] = useState('');
  const [pollMessageId, setPollMessageId] = useState<number | null>(null);
  const [msgSection, setMsgSection] = useState<MsgSection>('read');
  const [msgChat, setMsgChat] = useState('');
  const [chatSection, setChatSection] = useState<ChatSection>('manage');

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    const res = await getCatalog(false);
    setLoading(false);
    if (!res || !Array.isArray(res.tools)) {
      setError(t('loadFailed'));
      return;
    }
    setError('');
    setCatalog(res);
  }, [t]);

  const loadChats = useCallback(async () => {
    setChatsLoading(true);
    setChatsError('');
    const args: Record<string, any> = { limit: 100, type: 'all' };
    if (activeIndex !== null) args.account_index = activeIndex;
    const res = await control<{ chats?: Chat[] }>('list_chats', args, 20);
    setChatsLoading(false);
    if (!res.ok) {
      setChats([]);
      setChatsError(t('chatsFailed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setChats(res.result?.chats || []);
  }, [activeIndex, t]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    void loadChats();
  }, [loadChats, reloadKey]);

  const toolMap = useMemo(() => {
    const map = new Map<string, ToolDef>();
    for (const tool of catalog?.tools || []) map.set(tool.name, tool);
    return map;
  }, [catalog]);

  const query = search.trim().toLowerCase();
  const scenarioToolSet = useMemo(() => new Set(SCENARIOS.map((item) => item.tool)), []);

  const matchesQuery = useCallback(
    (...parts: (string | undefined)[]) => parts.some((part) => (part || '').toLowerCase().includes(query)),
    [query],
  );

  const scenarioMatches = useMemo(() => {
    if (!query) return SCENARIOS;
    return SCENARIOS.filter((def) => {
      const tool = toolMap.get(def.tool);
      return matchesQuery(
        def.tool,
        t(`scenarios.items.${def.tool}.title`, { defaultValue: '' }),
        t(`scenarios.items.${def.tool}.desc`, { defaultValue: '' }),
        t(`toolTitles.${def.tool}`, { defaultValue: '' }),
        tool ? toolDescription(tool) : '',
      );
    });
  }, [query, t, toolMap, matchesQuery]);

  const advancedMatches = useMemo(() => {
    if (!query) return [];
    return ALL_CARD_TOOLS.filter((name) => {
      if (scenarioToolSet.has(name)) return false;
      const tool = toolMap.get(name);
      if (!tool) return false;
      return matchesQuery(name, t(`toolTitles.${name}`, { defaultValue: '' }), toolDescription(tool));
    });
  }, [query, t, toolMap, matchesQuery, scenarioToolSet]);

  const safeMatches = useMemo(() => advancedMatches.filter((name) => !DANGER_SET.has(name)), [advancedMatches]);
  const dangerMatches = useMemo(() => advancedMatches.filter((name) => DANGER_SET.has(name)), [advancedMatches]);

  const scenarioLabels = (tool: string, fields: string[]): Record<string, FieldOverride> => {
    const out: Record<string, FieldOverride> = {};
    for (const key of fields) {
      const base = `scenarios.items.${tool}.fields.${key}`;
      const cfg: FieldOverride = {};
      const label = t(`${base}.label`, { defaultValue: '' });
      if (label) cfg.label = label;
      const help = t(`${base}.help`, { defaultValue: '' });
      if (help) cfg.help = help;
      const placeholder = t(`${base}.placeholder`, { defaultValue: '' });
      if (placeholder) cfg.placeholder = placeholder;
      const optionsRaw = t(`${base}.options`, { returnObjects: true, defaultValue: null }) as unknown;
      if (optionsRaw && typeof optionsRaw === 'object' && !Array.isArray(optionsRaw)) {
        const entries = Object.entries(optionsRaw as Record<string, unknown>).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        );
        if (entries.length > 0) {
          cfg.options = entries.map(([value, labelText]) => ({ value, label: labelText }));
        }
      }
      out[key] = cfg;
    }
    return out;
  };

  const scenarioVisibleWhen = (tool: string) => {
    if (tool === 'send_poll') {
      return { correct_option: (values: Record<string, string>) => values.quiz === 'true' };
    }
    return undefined;
  };

  const scenarioNotice = (tool: string) => {
    if (tool !== 'translate_message') return undefined;
    return (values: Record<string, string>) => {
      const text = (values.text || '').trim();
      const chat = (values.chat || '').trim();
      const messageId = (values.message_id || '').trim();
      const base = 'scenarios.items.translate_message.notices';
      if (text && (chat || messageId)) {
        return <Alert type="warning" showIcon message={t(`${base}.both`)} />;
      }
      if (!text && !chat && !messageId) {
        return <Alert type="info" showIcon message={t(`${base}.empty`)} />;
      }
      if (!text && chat && !messageId) {
        return <Alert type="info" showIcon message={t(`${base}.needMessage`)} />;
      }
      if (!text && !chat && messageId) {
        return <Alert type="info" showIcon message={t(`${base}.needChat`)} />;
      }
      return null;
    };
  };

  const scenarioFieldExtra = (tool: string) => {
    if (tool === 'get_poll_results' || tool === 'vote_poll') {
      return {
        message_id: (values: Record<string, string>, setValue: (key: string, value: string) => void) => (
          <Flex vertical gap={4}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('pollPicker.label')}
            </Typography.Text>
            <PollMessagePicker
              chat={values.chat || ''}
              value={values.message_id || ''}
              onPick={(id) => setValue('message_id', id)}
            />
          </Flex>
        ),
      };
    }
    return undefined;
  };

  const renderScenarioCards = (defs: ScenarioDef[]): ReactNode => (
    <Row gutter={[12, 12]}>
      {defs.map((def) => {
        const tool = toolMap.get(def.tool);
        if (!tool) return null;
        return (
          <Col key={def.tool} xs={24} lg={def.full ? 24 : 12}>
            <ToolCard
              tool={tool}
              title={t(`scenarios.items.${def.tool}.title`)}
              hint={t(`scenarios.items.${def.tool}.desc`)}
              chats={chats}
              onlyKeys={def.fields}
              order={def.fields}
              labels={scenarioLabels(def.tool, def.fields)}
              humanizeBoolean
              visibleWhen={scenarioVisibleWhen(def.tool)}
              notice={scenarioNotice(def.tool)}
              fieldExtra={scenarioFieldExtra(def.tool)}
              renderResult={(data) => <ScenarioSummary tool={def.tool} data={data} />}
              rawCollapsed
            />
          </Col>
        );
      })}
    </Row>
  );

  const renderToolCards = (names: string[]): ReactNode => {
    const items = names.map((name) => toolMap.get(name)).filter((tool): tool is ToolDef => Boolean(tool));
    if (items.length === 0) return null;
    return (
      <Row gutter={[12, 12]}>
        {items.map((tool) => {
          const visible = Object.keys(tool.inputSchema?.properties || {}).filter(
            (key) => key !== 'account_index',
          ).length;
          return (
            <Col key={tool.name} xs={24} lg={visible > 7 ? 24 : 12}>
              <ToolCard tool={tool} title={t(`toolTitles.${tool.name}`)} chats={chats} />
            </Col>
          );
        })}
      </Row>
    );
  };

  const renderCards = (names: string[], opts: CardOpts = {}): ReactNode => {
    const hidden = new Set([...(opts.hiddenKeys || []), 'account_index']);
    const items = names.map((name) => toolMap.get(name)).filter((tool): tool is ToolDef => Boolean(tool));
    if (items.length === 0) return null;
    return (
      <Row gutter={[12, 12]}>
        {items.map((tool) => {
          const visible = Object.keys(tool.inputSchema?.properties || {}).filter((key) => !hidden.has(key)).length;
          const full = visible > 7;
          return (
            <Col key={tool.name} xs={24} lg={full ? 24 : 12}>
              <ToolCard
                tool={tool}
                title={t(`toolTitles.${tool.name}`)}
                chats={chats}
                hiddenKeys={opts.hiddenKeys}
                preset={opts.preset}
                disabled={opts.disabled}
              />
            </Col>
          );
        })}
      </Row>
    );
  };

  const sectionTitle = (key: string, hintKey?: string): ReactNode => (
    <Flex vertical gap={2} style={{ marginTop: 4 }}>
      <Typography.Text strong style={{ fontSize: 13.5 }}>
        {t(`sections.${key}`)}
      </Typography.Text>
      {hintKey && (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t(`sections.${hintKey}`)}
        </Typography.Text>
      )}
    </Flex>
  );

  const chatContextCard = (label: string, value: string, onChange: (next: string) => void, hint: string): ReactNode => (
    <Card size="small">
      <Flex vertical gap={6} style={{ maxWidth: 620 }}>
        <Typography.Text strong style={{ fontSize: 13 }}>
          {label}
        </Typography.Text>
        <ChatPicker value={value} onChange={onChange} chats={chats} placeholder={t('context.chatPlaceholder')} />
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {hint}
        </Typography.Text>
      </Flex>
    </Card>
  );

  const renderTab = (): ReactNode => {
    if (tab === 'forum') {
      const noChat = !forumChat.trim();
      return (
        <Flex vertical gap={12}>
          {chatContextCard(t('context.forumChatLabel'), forumChat, setForumChat, t('context.forumChatHint'))}
          <ForumTopicsPanel chat={forumChat} accountIndex={activeIndex} />
          {sectionTitle('forumMore')}
          {noChat && <Alert type="info" showIcon message={t('context.chatRequired')} />}
          {renderCards(FORUM_TOOLS, {
            hiddenKeys: ['chat'],
            preset: { chat: forumChat },
            disabled: noChat,
          })}
        </Flex>
      );
    }
    if (tab === 'polls') {
      const noChat = !pollChat.trim();
      const noMessage = pollMessageId === null;
      return (
        <Flex vertical gap={12}>
          <Card size="small">
            <Flex wrap gap={12} align="flex-end">
              <div style={{ flex: 1, minWidth: 280, maxWidth: 620 }}>
                <Typography.Text strong style={{ fontSize: 13 }}>
                  {t('context.pollChatLabel')}
                </Typography.Text>
                <ChatPicker
                  value={pollChat}
                  onChange={setPollChat}
                  chats={chats}
                  placeholder={t('context.chatPlaceholder')}
                  style={{ marginTop: 6 }}
                />
              </div>
              <div>
                <Typography.Text strong style={{ fontSize: 13 }}>
                  {t('context.messageIdLabel')}
                </Typography.Text>
                <InputNumber
                  value={pollMessageId}
                  onChange={(value) => setPollMessageId(typeof value === 'number' ? value : null)}
                  min={1}
                  precision={0}
                  placeholder={t('context.messageIdPlaceholder')}
                  style={{ width: 180, marginTop: 6, display: 'block' }}
                />
              </div>
              <div style={{ flex: 1, minWidth: 260, maxWidth: 420 }}>
                <Typography.Text strong style={{ fontSize: 13 }}>
                  {t('context.pollPickerLabel')}
                </Typography.Text>
                <div style={{ marginTop: 6 }}>
                  <PollMessagePicker
                    chat={pollChat}
                    value={pollMessageId !== null ? String(pollMessageId) : ''}
                    onPick={(id) => setPollMessageId(id ? Number(id) : null)}
                  />
                </div>
              </div>
            </Flex>
            <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 8 }}>
              {t('context.pollHint')}
            </Typography.Text>
          </Card>
          {sectionTitle('pollSend', 'pollSendHint')}
          {noChat && <Alert type="info" showIcon message={t('context.chatRequired')} />}
          {renderCards(POLL_SEND_TOOLS, {
            hiddenKeys: ['chat'],
            preset: { chat: pollChat },
            disabled: noChat,
          })}
          {sectionTitle('pollInspect', 'pollInspectHint')}
          {noChat || noMessage ? (
            <Alert type="info" showIcon message={t('context.pollContextRequired')} />
          ) : null}
          {renderCards(POLL_INSPECT_TOOLS, {
            hiddenKeys: ['chat', 'message_id'],
            preset: { chat: pollChat, message_id: pollMessageId ?? undefined },
            disabled: noChat || noMessage,
          })}
        </Flex>
      );
    }
    if (tab === 'stories') {
      return (
        <Flex vertical gap={12}>
          {sectionTitle('storiesManage', 'storiesManageHint')}
          {renderCards(STORY_MANAGE_TOOLS)}
          {sectionTitle('storiesAlbums', 'storiesAlbumsHint')}
          {renderCards(STORY_ALBUM_TOOLS)}
        </Flex>
      );
    }
    if (tab === 'contacts') {
      return (
        <Flex vertical gap={12}>
          {sectionTitle('contactsUsers', 'contactsUsersHint')}
          {renderCards(CONTACT_TOOLS)}
        </Flex>
      );
    }
    if (tab === 'messages') {
      const noChat = !msgChat.trim();
      return (
        <Flex vertical gap={12}>
          <Segmented
            value={msgSection}
            onChange={(value) => setMsgSection(value as MsgSection)}
            options={[
              { value: 'read', label: t('sections.msgRead') },
              { value: 'send', label: t('sections.msgSend') },
              { value: 'stickers', label: t('sections.msgStickers') },
            ]}
          />
          {msgSection === 'read' && (
            <>
              {sectionTitle('msgRead', 'msgReadHint')}
              {renderCards(READ_TOOLS)}
            </>
          )}
          {msgSection === 'send' && (
            <>
              {chatContextCard(t('context.msgChatLabel'), msgChat, setMsgChat, t('context.msgChatHint'))}
              {noChat && <Alert type="info" showIcon message={t('context.chatRequired')} />}
              {renderCards(SEND_TOOLS, {
                hiddenKeys: ['chat'],
                preset: { chat: msgChat },
                disabled: noChat,
              })}
            </>
          )}
          {msgSection === 'stickers' && (
            <>
              {sectionTitle('msgStickers', 'msgStickersHint')}
              {renderCards(STICKER_TOOLS)}
            </>
          )}
        </Flex>
      );
    }
    if (tab === 'chats') {
      return (
        <Flex vertical gap={12}>
          <Segmented
            value={chatSection}
            onChange={(value) => setChatSection(value as ChatSection)}
            options={[
              { value: 'manage', label: t('sections.chatManage') },
              { value: 'folders', label: t('sections.chatFolders') },
              { value: 'communities', label: t('sections.chatCommunities') },
            ]}
          />
          {chatSection === 'manage' && (
            <>
              {sectionTitle('chatManage', 'chatManageHint')}
              {renderCards(MANAGE_TOOLS)}
            </>
          )}
          {chatSection === 'folders' && (
            <>
              {sectionTitle('chatFolders', 'chatFoldersHint')}
              {renderCards(FOLDER_TOOLS)}
            </>
          )}
          {chatSection === 'communities' && (
            <>
              {sectionTitle('chatCommunities', 'chatCommunitiesHint')}
              {renderCards(COMMUNITY_TOOLS)}
            </>
          )}
        </Flex>
      );
    }
    return (
      <Flex vertical gap={12}>
        {sectionTitle('miscAccount', 'miscAccountHint')}
        {renderCards(MISC_ACCOUNT_TOOLS)}
        {sectionTitle('miscBot', 'miscBotHint')}
        {renderCards(MISC_BOT_TOOLS)}
        {sectionTitle('miscSaved', 'miscSavedHint')}
        {renderCards(MISC_SAVED_TOOLS)}
      </Flex>
    );
  };

  if (loading && !catalog) return <LoadingBox text={t('loading')} />;
  if (error && !catalog) {
    return (
      <Flex vertical gap={14}>
        <Alert type="error" showIcon message={t('loadFailedWith', { error })} />
        <div>
          <Button icon={<RefreshCw size={14} />} onClick={() => void loadCatalog()}>
            {t('retry')}
          </Button>
        </div>
      </Flex>
    );
  }
  if (!catalog) return null;

  const searchTotal = scenarioMatches.length + advancedMatches.length;

  return (
    <Flex vertical gap={14}>
      <Card>
        <Flex justify="space-between" align="flex-start" wrap gap={12}>
          <Flex align="center" gap={12}>
            <span className="palette-item-icon" style={{ width: 40, height: 40 }}>
              <Layers size={20} />
            </span>
            <div>
              <Typography.Text strong style={{ fontSize: 16 }}>
                {t('title')}
              </Typography.Text>
              <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block', marginTop: 3, maxWidth: 860 }}>
                {t('subtitle')}
              </Typography.Text>
            </div>
          </Flex>
          <Flex align="center" gap={8}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('currentAccount', { account: formatAccount(accounts, activeIndex) })}
            </Typography.Text>
            <Button
              size="small"
              icon={<RefreshCw size={14} />}
              loading={chatsLoading}
              onClick={() => {
                void loadChats();
                void loadCatalog();
              }}
            >
              {t('refresh')}
            </Button>
          </Flex>
        </Flex>
        <Input
          id="extras-search"
          allowClear
          prefix={<Search size={15} />}
          placeholder={t('scenarios.searchPlaceholder')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          style={{ marginTop: 12, maxWidth: 560 }}
        />
        {chatsError && <Alert type="warning" showIcon message={chatsError} style={{ marginTop: 10 }} />}
      </Card>

      {query ? (
        <Flex vertical gap={12}>
          <Typography.Text strong style={{ fontSize: 13.5 }}>
            {t('scenarios.searchResult', { q: search.trim(), n: searchTotal })}
          </Typography.Text>
          {searchTotal === 0 ? (
            <Empty title={t('scenarios.searchEmptyTitle')} hint={t('scenarios.searchEmptyHint')} />
          ) : (
            <>
              {scenarioMatches.length > 0 && (
                <Flex vertical gap={8}>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    {t('scenarios.searchScenarioTitle')}
                  </Typography.Text>
                  {renderScenarioCards(scenarioMatches)}
                </Flex>
              )}
              {safeMatches.length > 0 && (
                <Flex vertical gap={8}>
                  <Typography.Text strong style={{ fontSize: 13 }}>
                    {t('scenarios.searchOtherTitle', { n: safeMatches.length })}
                  </Typography.Text>
                  {renderToolCards(safeMatches)}
                </Flex>
              )}
              {dangerMatches.length > 0 && (
                <Flex vertical gap={8}>
                  <Flex align="center" gap={6}>
                    <ShieldAlert size={14} color="var(--danger)" />
                    <Typography.Text strong style={{ fontSize: 13, color: 'var(--danger)' }}>
                      {t('scenarios.searchDangerTitle', { n: dangerMatches.length })}
                    </Typography.Text>
                  </Flex>
                  <Alert type="warning" showIcon message={t('scenarios.dangerWarning')} />
                  {renderToolCards(dangerMatches)}
                </Flex>
              )}
            </>
          )}
        </Flex>
      ) : (
        <Flex vertical gap={14}>
          <Flex vertical gap={2}>
            <Typography.Text strong style={{ fontSize: 14 }}>
              {t('scenarios.sectionTitle')}
            </Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t('scenarios.sectionHint')}
            </Typography.Text>
          </Flex>
          {renderScenarioCards(SCENARIOS)}
          <Collapse
            activeKey={advOpen}
            onChange={(keys) => setAdvOpen((Array.isArray(keys) ? keys : [keys]).map(String))}
            items={[
              {
                key: 'advanced',
                label: (
                  <Flex align="center" wrap gap={8}>
                    <Typography.Text strong>{t('scenarios.advancedTitle')}</Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t('scenarios.advancedHint', { n: ADVANCED_TOOL_COUNT })}
                    </Typography.Text>
                  </Flex>
                ),
                children: (
                  <Tabs
                    activeKey={tab}
                    onChange={(key) => setTab(key as TabKey)}
                    items={TAB_KEYS.map((key) => ({
                      key,
                      label: t(`tabs.${key}`),
                      children: key === tab ? renderTab() : null,
                    }))}
                  />
                ),
              },
              {
                key: 'danger',
                label: (
                  <Flex align="center" wrap gap={8}>
                    <ShieldAlert size={15} color="var(--danger)" />
                    <Typography.Text strong style={{ color: 'var(--danger)' }}>
                      {t('scenarios.dangerTitle')}
                    </Typography.Text>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {t('scenarios.dangerHint', { n: DANGER_TOOLS.length })}
                    </Typography.Text>
                  </Flex>
                ),
                children: (
                  <Flex vertical gap={10}>
                    <Alert type="error" showIcon message={t('scenarios.dangerWarning')} />
                    {renderToolCards(DANGER_TOOLS)}
                  </Flex>
                ),
              },
            ]}
          />
        </Flex>
      )}
    </Flex>
  );
}
