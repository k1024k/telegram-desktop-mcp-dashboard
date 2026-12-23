import { useMemo, type CSSProperties } from 'react';
import { AutoComplete } from 'antd';
import type { Chat } from '../types';

interface Props {
  value?: string;
  onChange?: (value: string) => void;
  chats: Chat[];
  placeholder?: string;
  style?: CSSProperties;
  disabled?: boolean;
}

/** 会话选择器：下拉展示已加载会话，也支持直接输入会话 ID / @username。 */
export function ChatPicker({ value, onChange, chats, placeholder, style, disabled }: Props) {
  const options = useMemo(() => {
    const q = (value || '').trim().toLowerCase();
    return chats
      .filter((chat) => {
        if (!q) return true;
        return (
          chat.chat_id.toLowerCase().includes(q) ||
          (chat.title || '').toLowerCase().includes(q) ||
          (chat.username || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 80)
      .map((chat) => ({
        value: chat.chat_id,
        label: `${chat.title || chat.chat_id}${chat.username ? ' @' + chat.username : ''} · ${chat.chat_id}`,
      }));
  }, [chats, value]);

  return (
    <AutoComplete
      value={value}
      onChange={(next) => onChange?.(typeof next === 'string' ? next : '')}
      options={options}
      placeholder={placeholder}
      style={{ width: '100%', ...style }}
      disabled={disabled}
      allowClear
      filterOption={false}
    />
  );
}
