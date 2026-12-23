import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Flex, Select, Typography } from 'antd';
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { mcpCall } from '../api';
import { useApp } from '../state/AppContext';

interface Props {
  chat: string;
  value: string;
  onPick: (messageId: string) => void;
}

interface PollOption {
  value: string;
  label: string;
}

/** 从会话最近消息里找出投票消息，方便选择 message_id（search_messages filter=poll + get_media_info 补充问题文本） */
export function PollMessagePicker({ chat, value, onPick }: Props) {
  const { t } = useTranslation(['extras', 'common']);
  const { activeIndex } = useApp();
  const [options, setOptions] = useState<PollOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const reqRef = useRef(0);
  const chatKey = chat.trim();

  const load = useCallback(
    async (target: string) => {
      const req = ++reqRef.current;
      if (!target) {
        setOptions([]);
        setError('');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      const searchArgs: Record<string, any> = { chat: target, filter: 'poll', limit: 10 };
      if (activeIndex !== null) searchArgs.account_index = activeIndex;
      const res = await mcpCall<{ messages?: any[] }>('search_messages', searchArgs, 25);
      if (req !== reqRef.current) return;
      if (!res.ok || res.isError) {
        setOptions([]);
        setLoading(false);
        setError(t('pollPicker.error', { error: res.error || res.text || t('common:common.unknownError') }));
        return;
      }
      const messages = Array.isArray(res.structuredContent?.messages)
        ? res.structuredContent!.messages!.slice(0, 10)
        : [];
      const details = await Promise.all(
        messages.map(async (msg) => {
          const infoArgs: Record<string, any> = { chat: target, message_id: msg.message_id };
          if (activeIndex !== null) infoArgs.account_index = activeIndex;
          const info = await mcpCall<any>('get_media_info', infoArgs, 15);
          const media = info.ok && !info.isError ? info.structuredContent?.media : null;
          return { msg, media: media && media.type === 'poll' ? media : null };
        }),
      );
      if (req !== reqRef.current) return;
      setOptions(
        details.map(({ msg, media }) => {
          const id = String(msg.message_id);
          const text = media?.question || t('pollPicker.untitled', { id });
          const parts = [t('pollPicker.option', { id, text })];
          if (media?.quiz) parts.push(t('pollPicker.quizTag'));
          if (media?.closed) parts.push(t('pollPicker.closedTag'));
          if (typeof media?.total_voters === 'number' && media.total_voters > 0) {
            parts.push(t('pollPicker.voters', { n: media.total_voters }));
          }
          return { value: id, label: parts.join(' · ') };
        }),
      );
      setLoading(false);
    },
    [activeIndex, t],
  );

  useEffect(() => {
    const target = chat.trim();
    setOptions([]);
    setError('');
    if (!target) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = window.setTimeout(() => {
      void load(target);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [chat, load]);

  const notFound =
    error ||
    (loading ? t('pollPicker.loading') : chatKey ? t('pollPicker.empty') : t('pollPicker.needChat'));

  return (
    <Flex vertical gap={4}>
      <Flex gap={6} align="center">
        <Select
          showSearch
          allowClear
          loading={loading}
          disabled={!chatKey}
          value={value || undefined}
          onChange={(next) => onPick(next ? String(next) : '')}
          options={options}
          placeholder={chatKey ? t('pollPicker.placeholder') : t('pollPicker.needChat')}
          optionFilterProp="label"
          notFoundContent={notFound}
          style={{ flex: 1, minWidth: 200 }}
        />
        <Button
          icon={<RefreshCw size={14} />}
          loading={loading}
          disabled={!chatKey}
          onClick={() => void load(chatKey)}
          title={t('pollPicker.refresh')}
          aria-label={t('pollPicker.refresh')}
        />
      </Flex>
      {error && (
        <Typography.Text type="danger" style={{ fontSize: 12 }}>
          {error}
        </Typography.Text>
      )}
    </Flex>
  );
}
