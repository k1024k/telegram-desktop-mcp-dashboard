import type { ReactNode } from 'react';
import { Descriptions, Flex, List, Progress, Tag, Typography } from 'antd';
import { useTranslation } from 'react-i18next';
import { chatTypeLabel, fmtShort, fmtTime } from '../utils';
import { CopyButton } from './ui';

type Tr = (key: string, opts?: Record<string, unknown>) => string;
type Dict = Record<string, any>;

function Box({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        padding: '8px 10px',
        borderRadius: 8,
        background: 'var(--bg-2)',
        border: '1px solid var(--line-soft)',
      }}
    >
      {children}
    </div>
  );
}

const STATUS_KEYS: Record<string, string> = {
  online: 'statusOnline',
  recently: 'statusRecently',
  within_week: 'statusWithinWeek',
  within_month: 'statusWithinMonth',
  long_ago: 'statusLongAgo',
  hidden: 'statusHidden',
  unknown: 'statusUnknown',
};

function statusLabel(status: string, tr: Tr): string {
  return tr(STATUS_KEYS[status] || 'statusUnknown');
}

function UserStatus({ data, tr }: { data: Dict; tr: Tr }) {
  const status = String(data.status || (data.online ? 'online' : 'unknown'));
  const hidden = Boolean(data.hidden) || status === 'hidden';
  const online = Boolean(data.online) || status === 'online';
  if (hidden) return <Tag>{tr('statusHidden')}</Tag>;
  return (
    <Flex wrap gap={6} align="center">
      <Tag color={online ? 'green' : 'default'} style={{ marginInlineEnd: 0 }}>
        {statusLabel(status, tr)}
      </Tag>
      {online && data.online_till ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {tr('onlineUntil', { time: fmtShort(data.online_till) })}
        </Typography.Text>
      ) : null}
    </Flex>
  );
}

function MessageBody({ msg, tr }: { msg: Dict; tr: Tr }) {
  const sender =
    msg.from_name ||
    (msg.from_username ? `@${msg.from_username}` : '') ||
    msg.from_id ||
    tr('unknownSender');
  return (
    <Box>
      <Flex wrap gap={8} align="center" style={{ marginBottom: 4 }}>
        <Typography.Text strong style={{ fontSize: 12.5 }}>
          {sender}
        </Typography.Text>
        {msg.out && (
          <Tag color="blue" style={{ marginInlineEnd: 0 }}>
            {tr('tagSelf')}
          </Tag>
        )}
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {fmtTime(msg.date)}
        </Typography.Text>
        <span className="mono" style={{ fontSize: 11.5, color: 'var(--dim)' }}>
          #{msg.message_id}
        </span>
      </Flex>
      <Typography.Text style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
        {msg.text
          ? msg.text
          : msg.has_media
            ? tr('mediaMessage')
            : msg.is_service
              ? tr('serviceMessage')
              : tr('emptyMessage')}
      </Typography.Text>
    </Box>
  );
}

const KIND_KEYS: Record<string, string> = {
  text: 'kindText',
  poll: 'kindPoll',
  location: 'kindLocation',
  dice: 'kindDice',
  story: 'kindStory',
  contact: 'kindContact',
  sticker: 'kindSticker',
};

function StorySentSummary({ data, tr }: { data: Dict; tr: Tr }) {
  const mediaLabel =
    data.media === 'photo' ? tr('storyPhoto') : data.media === 'video' ? tr('storyVideo') : data.media || tr('none');
  const hours = typeof data.period === 'number' ? Math.round(data.period / 3600) : null;
  const items = [
    { key: 'id', label: tr('storyId'), children: <span className="mono">{data.story_id ?? tr('none')}</span> },
    { key: 'media', label: tr('storyMedia'), children: mediaLabel },
    { key: 'expires', label: tr('storyExpires'), children: data.expires_at ? fmtTime(data.expires_at) : tr('none') },
    {
      key: 'period',
      label: tr('storyPeriod'),
      children: hours ? tr('storyHours', { n: hours }) : data.period ? `${data.period}s` : tr('none'),
    },
  ];
  return (
    <Flex vertical gap={8}>
      <Flex wrap gap={6} align="center">
        {data.sent === false && data.queued ? (
          <Tag color="orange" style={{ marginInlineEnd: 0 }}>
            {tr('sentQueued')}
          </Tag>
        ) : (
          <Tag color="green" style={{ marginInlineEnd: 0 }}>
            {tr('sentOk')}
          </Tag>
        )}
        {data.pinned && (
          <Tag color="blue" style={{ marginInlineEnd: 0 }}>
            {tr('storyPinned')}
          </Tag>
        )}
        {data.no_forwards && (
          <Tag style={{ marginInlineEnd: 0 }}>
            {tr('storyNoForwards')}
          </Tag>
        )}
      </Flex>
      <Descriptions size="small" column={2} bordered items={items} />
    </Flex>
  );
}

function SentSummary({ data, tool, tr }: { data: Dict; tool: string; tr: Tr }) {
  if (tool === 'send_story') return <StorySentSummary data={data} tr={tr} />;
  const kindKey = KIND_KEYS[String(data.kind || '')];
  const kindLabel = kindKey ? tr(kindKey) : data.kind ? String(data.kind) : tr('kindText');
  const items: { key: string; label: string; children: ReactNode }[] = [
    { key: 'chat', label: tr('chatId'), children: <span className="mono">{data.chat_id || tr('none')}</span> },
    { key: 'kind', label: tr('sentKind'), children: kindLabel },
  ];
  if (data.message_id !== undefined && data.message_id !== null) {
    items.push({
      key: 'mid',
      label: tr('messageId'),
      children: <span className="mono">{data.message_id}</span>,
    });
  }
  if (data.send_id !== undefined && data.send_id !== null) {
    items.push({ key: 'sid', label: tr('sendId'), children: <span className="mono">{data.send_id}</span> });
  }
  if (data.emoji) {
    items.push({ key: 'emoji', label: tr('diceEmoji'), children: <span style={{ fontSize: 16 }}>{data.emoji}</span> });
  }
  if (data.schedule_date) {
    items.push({ key: 'sched', label: tr('scheduledAt'), children: fmtTime(data.schedule_date) });
  }
  return (
    <Flex vertical gap={8}>
      <Flex wrap gap={6} align="center">
        {data.sent ? (
          <Tag color="green" style={{ marginInlineEnd: 0 }}>
            {tr('sentOk')}
          </Tag>
        ) : data.queued ? (
          <Tag color="orange" style={{ marginInlineEnd: 0 }}>
            {tr('sentQueued')}
          </Tag>
        ) : (
          <Tag color="red" style={{ marginInlineEnd: 0 }}>
            {tr('resultFail')}
          </Tag>
        )}
        {tool === 'send_poll' && data.quiz && (
          <Tag color="purple" style={{ marginInlineEnd: 0 }}>
            {tr('pollQuiz')}
          </Tag>
        )}
        {tool === 'send_location' && data.venue && (
          <Tag style={{ marginInlineEnd: 0 }}>{tr('kindVenue')}</Tag>
        )}
        {data.attached_media && <Tag style={{ marginInlineEnd: 0 }}>{tr('attachedMedia')}</Tag>}
        {data.solution_media && <Tag style={{ marginInlineEnd: 0 }}>{tr('solutionMedia')}</Tag>}
      </Flex>
      <Descriptions size="small" column={2} bordered items={items} />
    </Flex>
  );
}

function PollSummary({ poll, voted, tr }: { poll: Dict; voted?: boolean; tr: Tr }) {
  if (!poll || typeof poll !== 'object') return null;
  const options: Dict[] = Array.isArray(poll.options) ? poll.options : [];
  const total = Number(poll.total_voters ?? 0);
  return (
    <Flex vertical gap={8}>
      <Flex wrap gap={6} align="center">
        {voted && (
          <Tag color="green" style={{ marginInlineEnd: 0 }}>
            {tr('pollVoted')}
          </Tag>
        )}
        <Typography.Text strong style={{ fontSize: 13.5 }}>
          {poll.question || tr('none')}
        </Typography.Text>
        {poll.quiz && (
          <Tag color="purple" style={{ marginInlineEnd: 0 }}>
            {tr('pollQuiz')}
          </Tag>
        )}
        {poll.multiple_choice && (
          <Tag style={{ marginInlineEnd: 0 }}>{tr('pollMultiple')}</Tag>
        )}
        {poll.public_votes && <Tag style={{ marginInlineEnd: 0 }}>{tr('pollPublic')}</Tag>}
        {poll.closed && <Tag style={{ marginInlineEnd: 0 }}>{tr('pollClosed')}</Tag>}
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {tr('pollVoters', { n: total })}
        </Typography.Text>
      </Flex>
      {options.length === 0 ? (
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {tr('pollNoVotes')}
        </Typography.Text>
      ) : (
        <Flex vertical gap={6}>
          {options.map((opt, index) => {
            const votes = Number(opt.votes ?? 0);
            const pct = total > 0 ? Math.min(100, Math.round((votes / total) * 100)) : 0;
            return (
              <div key={index}>
                <Flex wrap gap={6} align="center">
                  <span className="mono" style={{ color: 'var(--dim)', fontSize: 12 }}>
                    #{index + 1}
                  </span>
                  <Typography.Text strong={Boolean(opt.chosen || opt.correct)}>
                    {opt.text || `#${index + 1}`}
                  </Typography.Text>
                  {opt.chosen && (
                    <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                      {tr('pollChosen')}
                    </Tag>
                  )}
                  {opt.correct && (
                    <Tag color="green" style={{ marginInlineEnd: 0 }}>
                      {tr('pollCorrect')}
                    </Tag>
                  )}
                  <span style={{ flex: 1 }} />
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {votes} · {pct}%
                  </Typography.Text>
                </Flex>
                <Progress
                  percent={pct}
                  showInfo={false}
                  size="small"
                  strokeColor={opt.correct ? '#52c41a' : undefined}
                />
              </div>
            );
          })}
        </Flex>
      )}
      {poll.solution && (
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {tr('pollSolution')}
          </Typography.Text>
          <Typography.Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap' }}>
            {poll.solution}
          </Typography.Paragraph>
        </div>
      )}
    </Flex>
  );
}

function UserProfileSummary({ data, tr }: { data: Dict; tr: Tr }) {
  const tags: ReactNode[] = [];
  if (data.bot) tags.push(<Tag key="bot" color="purple">{tr('tagBot')}</Tag>);
  if (data.verified) tags.push(<Tag key="verified" color="blue">{tr('tagVerified')}</Tag>);
  if (data.premium) tags.push(<Tag key="premium" color="gold">{tr('tagPremium')}</Tag>);
  if (data.is_contact) tags.push(<Tag key="contact">{tr('tagContact')}</Tag>);
  if (data.is_self) tags.push(<Tag key="self">{tr('tagSelf')}</Tag>);
  return (
    <Flex vertical gap={8}>
      {tags.length > 0 && <Flex wrap gap={4}>{tags}</Flex>}
      <Descriptions
        size="small"
        column={2}
        bordered
        items={[
          { key: 'name', label: tr('userName'), children: data.name || tr('none') },
          {
            key: 'username',
            label: tr('username'),
            children: data.username ? `@${data.username}` : tr('none'),
          },
          {
            key: 'id',
            label: tr('userId'),
            children: <span className="mono">{data.user_id || tr('none')}</span>,
          },
          { key: 'phone', label: tr('phone'), children: data.phone || tr('none') },
          { key: 'status', label: tr('status'), children: <UserStatus data={data} tr={tr} /> },
          {
            key: 'lastSeen',
            label: tr('lastSeen'),
            children: data.online_till ? fmtTime(data.online_till) : tr('none'),
          },
          { key: 'about', label: tr('about'), span: 2, children: data.about || tr('none') },
        ]}
      />
    </Flex>
  );
}

function FolderSummary({ data, tr }: { data: Dict; tr: Tr }) {
  return (
    <Flex vertical gap={8}>
      <Flex wrap gap={6} align="center">
        <Tag color="green" style={{ marginInlineEnd: 0 }}>
          {tr('folderCreated')}
        </Tag>
      </Flex>
      <Descriptions
        size="small"
        column={2}
        bordered
        items={[
          {
            key: 'id',
            label: tr('folderId'),
            children: <span className="mono">{data.folder_id ?? tr('none')}</span>,
          },
          { key: 'title', label: tr('folderTitle'), children: data.title || tr('none') },
          { key: 'icon', label: tr('folderIcon'), children: data.icon_emoji || tr('none') },
          {
            key: 'counts',
            label: tr('folderCounts'),
            children: tr('folderCountsValue', {
              always: data.always_count ?? 0,
              pinned: data.pinned_count ?? 0,
              never: data.never_count ?? 0,
            }),
          },
        ]}
      />
    </Flex>
  );
}

export function ScenarioSummary({ tool, data }: { tool: string; data: any }) {
  const { t } = useTranslation(['extras', 'common']);
  const tr: Tr = (key, opts) => t(`summary.${key}`, opts as any) as string;
  if (!data || typeof data !== 'object') return null;

  if (tool === 'get_full_user') return <UserProfileSummary data={data} tr={tr} />;

  if (tool === 'get_user_status') {
    return (
      <Descriptions
        size="small"
        column={2}
        bordered
        items={[
          { key: 'name', label: tr('userName'), children: data.name || tr('none') },
          {
            key: 'id',
            label: tr('userId'),
            children: <span className="mono">{data.user_id || tr('none')}</span>,
          },
          { key: 'status', label: tr('status'), children: <UserStatus data={data} tr={tr} /> },
          {
            key: 'lastSeen',
            label: tr('lastSeen'),
            children: data.online_till ? fmtTime(data.online_till) : tr('none'),
          },
        ]}
      />
    );
  }

  if (tool === 'get_common_chats') {
    const chats: Dict[] = Array.isArray(data.chats) ? data.chats : [];
    return (
      <Flex vertical gap={8}>
        <Typography.Text strong style={{ fontSize: 13 }}>
          {tr('commonChatsCount', { n: data.count ?? chats.length })}
        </Typography.Text>
        {chats.length === 0 ? (
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {tr('commonChatsEmpty')}
          </Typography.Text>
        ) : (
          <List
            size="small"
            bordered
            dataSource={chats}
            renderItem={(chat: Dict) => (
              <List.Item>
                <Flex wrap gap={8} align="center">
                  <Typography.Text strong>{chat.title || chat.chat_id}</Typography.Text>
                  <Tag style={{ marginInlineEnd: 0 }}>{chatTypeLabel(chat.type)}</Tag>
                  {chat.username && <span className="mono">@{chat.username}</span>}
                  <span className="mono" style={{ fontSize: 12, color: 'var(--dim)' }}>
                    {chat.chat_id}
                  </span>
                  {chat.members_count ? (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {tr('members', { n: chat.members_count })}
                    </Typography.Text>
                  ) : null}
                </Flex>
              </List.Item>
            )}
          />
        )}
      </Flex>
    );
  }

  if (tool === 'translate_message') {
    const translations: string[] = Array.isArray(data.translations)
      ? data.translations.map((item: unknown) => String(item))
      : data.text
        ? [String(data.text)]
        : [];
    return (
      <Flex vertical gap={8}>
        <Flex wrap gap={8} align="center">
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {tr('targetLang')}
          </Typography.Text>
          <Tag color="blue" style={{ marginInlineEnd: 0 }}>
            {data.to_lang || tr('none')}
          </Tag>
        </Flex>
        <Box>
          <Typography.Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {translations.join('\n') || tr('none')}
          </Typography.Paragraph>
        </Box>
        {data.chat_id && (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {tr('chatId')}: {data.chat_id} · {tr('messageId')}: {data.message_id}
          </Typography.Text>
        )}
      </Flex>
    );
  }

  if (tool === 'get_message_link') {
    const link = String(data.link || '');
    return (
      <Flex vertical gap={8}>
        <Flex wrap gap={8} align="center">
          <Tag color={data.is_public ? 'green' : 'default'} style={{ marginInlineEnd: 0 }}>
            {data.is_public ? tr('publicLink') : tr('privateLink')}
          </Tag>
          <a href={link} target="_blank" rel="noreferrer" className="mono" style={{ wordBreak: 'break-all' }}>
            {link || tr('none')}
          </a>
          {link && <CopyButton text={link} label={tr('copyLink')} />}
        </Flex>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {tr('chatId')}: {data.chat_id || tr('none')} · {tr('messageId')}: {data.message_id ?? tr('none')}
        </Typography.Text>
      </Flex>
    );
  }

  if (tool === 'get_message_by_link') {
    const msg: Dict = data.message && typeof data.message === 'object' ? data.message : {};
    return (
      <Flex vertical gap={8}>
        <Flex wrap gap={8} align="center">
          <Typography.Text strong>{data.title || data.chat_id || tr('none')}</Typography.Text>
          <Tag style={{ marginInlineEnd: 0 }}>{chatTypeLabel(data.type)}</Tag>
          {data.username && <span className="mono">@{data.username}</span>}
          {data.link && (
            <a href={data.link} target="_blank" rel="noreferrer" className="mono" style={{ fontSize: 12 }}>
              {data.link}
            </a>
          )}
        </Flex>
        <MessageBody msg={msg} tr={tr} />
      </Flex>
    );
  }

  if (tool === 'get_message_reactions') {
    const reactions: Dict[] = Array.isArray(data.reactions) ? data.reactions : [];
    return (
      <Flex vertical gap={8}>
        <Typography.Text strong style={{ fontSize: 13 }}>
          {tr('reactionsCount', { n: data.count ?? reactions.length })}
        </Typography.Text>
        {reactions.length === 0 ? (
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {tr('reactionsEmpty')}
          </Typography.Text>
        ) : (
          <Flex wrap gap={8}>
            {reactions.map((item, index) => (
              <Tag
                key={index}
                color={item.my ? 'blue' : undefined}
                style={{ fontSize: 14, padding: '2px 10px', marginInlineEnd: 0 }}
              >
                {item.emoji || tr('customEmoji')} × {item.count}
                {item.my ? ` · ${tr('reactedByMe')}` : ''}
              </Tag>
            ))}
          </Flex>
        )}
      </Flex>
    );
  }

  if (tool === 'get_history') {
    const messages: Dict[] = Array.isArray(data.messages) ? data.messages : [];
    const shown = messages.slice(-30);
    return (
      <Flex vertical gap={8}>
        <Flex wrap gap={8} align="center">
          <Typography.Text strong style={{ fontSize: 13 }}>
            {tr('historyTitle', { title: data.title || data.chat_id || tr('none') })}
          </Typography.Text>
          <Tag style={{ marginInlineEnd: 0 }}>{tr('historyCount', { count: data.count ?? messages.length })}</Tag>
          {data.incomplete && (
            <Tag color="orange" style={{ marginInlineEnd: 0 }}>
              {tr('historyIncomplete')}
            </Tag>
          )}
        </Flex>
        {messages.length > shown.length && (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {tr('historyShown', { shown: shown.length, total: messages.length })}
          </Typography.Text>
        )}
        {shown.length === 0 ? (
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {tr('historyEmpty')}
          </Typography.Text>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 380, overflowY: 'auto' }}>
            {shown.map((msg, index) => (
              <MessageBody key={`${msg.message_id ?? 'm'}-${index}`} msg={msg} tr={tr} />
            ))}
          </div>
        )}
      </Flex>
    );
  }

  if (tool === 'reply_to_message' || tool === 'send_location' || tool === 'send_dice' || tool === 'send_poll') {
    return <SentSummary data={data} tool={tool} tr={tr} />;
  }

  if (tool === 'send_story') return <StorySentSummary data={data} tr={tr} />;

  if (tool === 'get_poll_results' || tool === 'vote_poll') {
    const poll: Dict = data.poll && typeof data.poll === 'object' ? data.poll : {};
    if (!poll.question && !Array.isArray(poll.options)) return null;
    return (
      <Flex vertical gap={8}>
        <PollSummary poll={poll} voted={tool === 'vote_poll' ? Boolean(data.voted) : false} tr={tr} />
        {data.chat_id && (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {tr('chatId')}: {data.chat_id} · {tr('messageId')}: {data.message_id ?? tr('none')}
          </Typography.Text>
        )}
      </Flex>
    );
  }

  if (tool === 'list_my_stories') {
    const stories: Dict[] = Array.isArray(data.stories) ? data.stories : [];
    return (
      <Flex vertical gap={8}>
        <Flex wrap gap={8} align="center">
          <Typography.Text strong style={{ fontSize: 13 }}>
            {tr('storiesCount', { n: data.count ?? stories.length })}
          </Typography.Text>
          {data.title && (
            <Tag style={{ marginInlineEnd: 0 }}>{data.title}</Tag>
          )}
          {data.chat_id && (
            <span className="mono" style={{ fontSize: 12, color: 'var(--dim)' }}>
              {data.chat_id}
            </span>
          )}
        </Flex>
        {stories.length === 0 ? (
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {tr('storiesEmpty')}
          </Typography.Text>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 380, overflowY: 'auto' }}>
            {stories.map((story, index) => (
              <Box key={`${story.story_id ?? 's'}-${index}`}>
                <Flex wrap gap={6} align="center">
                  <span className="mono" style={{ fontSize: 12 }}>
                    #{story.story_id ?? index + 1}
                  </span>
                  <Tag style={{ marginInlineEnd: 0 }}>
                    {story.media?.type || (story.video_stream ? tr('storyVideo') : tr('storyPhoto'))}
                  </Tag>
                  {story.pinned_to_top && (
                    <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                      {tr('storyPinnedTag')}
                    </Tag>
                  )}
                  {story.expired && (
                    <Tag color="red" style={{ marginInlineEnd: 0 }}>
                      {tr('storyExpired')}
                    </Tag>
                  )}
                  {story.date ? (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {fmtTime(story.date)}
                    </Typography.Text>
                  ) : null}
                </Flex>
                {story.caption && (
                  <Typography.Paragraph style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>
                    {story.caption}
                  </Typography.Paragraph>
                )}
                <Flex wrap gap={12} style={{ marginTop: 4 }}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {tr('storyViews', { n: story.views ?? 0 })}
                  </Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {tr('storyForwards', { n: story.forwards ?? 0 })}
                  </Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {tr('storyReactions', { n: story.reactions ?? 0 })}
                  </Typography.Text>
                  {story.expires ? (
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {tr('storyExpires')}: {fmtTime(story.expires)}
                    </Typography.Text>
                  ) : null}
                </Flex>
              </Box>
            ))}
          </div>
        )}
      </Flex>
    );
  }

  if (tool === 'search_stickers') {
    const sets: Dict[] = Array.isArray(data.sets) ? data.sets : [];
    return (
      <Flex vertical gap={8}>
        <Typography.Text strong style={{ fontSize: 13 }}>
          {tr('stickerSetsCount', { n: data.count ?? sets.length, total: data.total ?? sets.length })}
        </Typography.Text>
        {sets.length === 0 ? (
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
            {tr('stickerSetsEmpty')}
          </Typography.Text>
        ) : (
          <List
            size="small"
            bordered
            dataSource={sets}
            renderItem={(set: Dict) => (
              <List.Item>
                <Flex vertical gap={4} style={{ width: '100%' }}>
                  <Flex wrap gap={6} align="center">
                    <Typography.Text strong>{set.title || set.short_name || set.set_id}</Typography.Text>
                    {set.short_name && (
                      <span className="mono" style={{ fontSize: 12, color: 'var(--dim)' }}>
                        {set.short_name}
                      </span>
                    )}
                    <Tag style={{ marginInlineEnd: 0 }}>{tr('stickerSetCount', { n: set.count ?? 0 })}</Tag>
                    {set.official && (
                      <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                        {tr('stickerOfficial')}
                      </Tag>
                    )}
                    {set.creator && (
                      <Tag color="purple" style={{ marginInlineEnd: 0 }}>
                        {tr('stickerCreator')}
                      </Tag>
                    )}
                    {set.installed && (
                      <Tag color="green" style={{ marginInlineEnd: 0 }}>
                        {tr('stickerInstalled')}
                      </Tag>
                    )}
                    {set.archived && (
                      <Tag style={{ marginInlineEnd: 0 }}>{tr('stickerArchived')}</Tag>
                    )}
                    {set.masks && (
                      <Tag style={{ marginInlineEnd: 0 }}>{tr('stickerMasks')}</Tag>
                    )}
                    {set.emoji && (
                      <Tag style={{ marginInlineEnd: 0 }}>{tr('stickerEmoji')}</Tag>
                    )}
                  </Flex>
                  {set.set_id && (
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--dim)' }}>
                      set_id {set.set_id}
                    </span>
                  )}
                </Flex>
              </List.Item>
            )}
          />
        )}
      </Flex>
    );
  }

  if (tool === 'create_folder') return <FolderSummary data={data} tr={tr} />;

  return null;
}
