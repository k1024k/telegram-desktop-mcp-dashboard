import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Empty as AntdEmpty, Input, Modal, Tag, Typography } from 'antd';
import type { InputRef } from 'antd';
import {
  ArrowRight,
  CornerDownLeft,
  Languages,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Wrench,
} from 'lucide-react';
import { control, getCatalog } from '../api';
import { toolDescription } from '../i18n/mcpContent';
import { NAV_ITEMS } from '../nav';
import { useApp } from '../state/AppContext';
import { useTheme } from '../state/ThemeContext';
import type { Catalog, Chat, ToolDef } from '../types';
import { chatTypeLabel } from '../utils';

interface PaletteItem {
  id: string;
  group: 'page' | 'action' | 'chat' | 'tool';
  title: string;
  subtitle?: string;
  icon: ReactNode;
  extra?: ReactNode;
  haystack: string;
  run: () => void;
}

interface Props {
  open: boolean;
  onClose: () => void;
}

function truncate(text: string, max: number): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

export function CommandPalette({ open, onClose }: Props) {
  const { t, i18n } = useTranslation(['palette', 'common']);
  const navigate = useNavigate();
  const { activeIndex: accountIndex, bumpReload, setSettingsOpen } = useApp();
  const { theme, toggleTheme } = useTheme();
  const inputRef = useRef<InputRef>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [chatsError, setChatsError] = useState('');
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [toolsLoading, setToolsLoading] = useState(false);
  const [toolsError, setToolsError] = useState('');

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCursor(0);
    let cancelled = false;
    setChatsLoading(true);
    setChatsError('');
    const args: Record<string, any> = { limit: 100, type: 'all' };
    if (accountIndex !== null) args.account_index = accountIndex;
    void control<{ chats?: Chat[] }>('list_chats', args, 20).then((res) => {
      if (cancelled) return;
      setChatsLoading(false);
      if (!res.ok) {
        setChatsError(res.error || t('common:common.unknownError'));
        return;
      }
      setChats(res.result?.chats || []);
    });
    setToolsLoading(true);
    setToolsError('');
    void getCatalog(false).then((res) => {
      if (cancelled) return;
      setToolsLoading(false);
      if (res.ok === false || res.error) {
        setToolsError(res.error || t('common:common.unknownError'));
        return;
      }
      setCatalog(res);
    });
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, accountIndex, t]);

  const closeAnd = (action: () => void) => {
    onClose();
    action();
  };

  const q = query.trim().toLowerCase();

  const items = useMemo<PaletteItem[]>(() => {
    const pages: PaletteItem[] = NAV_ITEMS.map((nav) => {
      const label = t(`common:nav.${nav.key}`);
      const Icon = nav.icon;
      return {
        id: `page:${nav.to}`,
        group: 'page',
        title: label,
        subtitle: `#${nav.to}`,
        icon: <Icon size={15} />,
        haystack: `${label} ${nav.key} ${nav.to}`.toLowerCase(),
        run: () => closeAnd(() => navigate(nav.to)),
      };
    });

    const actions: PaletteItem[] = [
      {
        id: 'action:theme',
        group: 'action',
        title: t('actions.toggleTheme'),
        subtitle: theme === 'dark' ? t('common:topbar.themeDark') : t('common:topbar.themeLight'),
        icon: <Moon size={15} />,
        haystack: t('actions.toggleTheme').toLowerCase(),
        run: () => closeAnd(toggleTheme),
      },
      {
        id: 'action:refresh',
        group: 'action',
        title: t('actions.refresh'),
        icon: <RefreshCw size={15} />,
        haystack: t('actions.refresh').toLowerCase(),
        run: () => closeAnd(bumpReload),
      },
      {
        id: 'action:settings',
        group: 'action',
        title: t('actions.settings'),
        icon: <Settings size={15} />,
        haystack: t('actions.settings').toLowerCase(),
        run: () => closeAnd(() => setSettingsOpen(true)),
      },
      {
        id: 'action:language',
        group: 'action',
        title: t('actions.language'),
        subtitle: i18n.language === 'zh-CN' ? 'zh-CN → en-US' : 'en-US → zh-CN',
        icon: <Languages size={15} />,
        haystack: t('actions.language').toLowerCase(),
        run: () => closeAnd(() => void i18n.changeLanguage(i18n.language === 'zh-CN' ? 'en-US' : 'zh-CN')),
      },
    ];

    const chatItems: PaletteItem[] = chats
      .filter((chat) => {
        if (!q) return true;
        return `${chat.title || ''} ${chat.username || ''} ${chat.chat_id}`.toLowerCase().includes(q);
      })
      .slice(0, q ? 12 : 8)
      .map((chat) => {
        const title = chat.title || chat.chat_id;
        const subtitleParts = [chatTypeLabel(chat.type)];
        if (chat.username) subtitleParts.push(`@${chat.username}`);
        subtitleParts.push(`ID ${chat.chat_id}`);
        return {
          id: `chat:${chat.chat_id}`,
          group: 'chat',
          title,
          subtitle: subtitleParts.join(' · '),
          icon: <span style={{ fontSize: 14 }}>#</span>,
          haystack: `${title} ${chat.username || ''} ${chat.chat_id}`.toLowerCase(),
          run: () => {
            const params = new URLSearchParams();
            params.set('chat', chat.chat_id);
            if (chat.title) params.set('title', chat.title);
            if (chat.type) params.set('type', chat.type);
            if (chat.username) params.set('username', chat.username);
            closeAnd(() => navigate(`/chats?${params.toString()}`));
          },
        };
      });

    const tools: ToolDef[] = catalog?.tools || [];
    const toolItems: PaletteItem[] = tools
      .filter((tool) => {
        if (!q) return true;
        const desc = `${tool.description || ''} ${toolDescription(tool)}`.toLowerCase();
        return tool.name.toLowerCase().includes(q) || desc.includes(q);
      })
      .slice(0, q ? 12 : 6)
      .map((tool) => {
        const description = toolDescription(tool) || tool.description || '';
        return {
          id: `tool:${tool.name}`,
          group: 'tool',
          title: tool.name,
          subtitle: truncate(description, 90),
          icon: <Wrench size={15} />,
          extra: (
            <Tag color={tool.annotations?.readOnlyHint ? 'green' : 'blue'} style={{ marginInlineEnd: 0 }}>
              {tool.annotations?.readOnlyHint ? t('common:badges.readOnly') : t('common:badges.write')}
            </Tag>
          ),
          haystack: `${tool.name} ${description}`.toLowerCase(),
          run: () => closeAnd(() => navigate(`/tools?tool=${encodeURIComponent(tool.name)}`)),
        };
      });

    const matchedPages = q ? pages.filter((item) => item.haystack.includes(q)) : pages;
    const matchedActions = q ? actions.filter((item) => item.haystack.includes(q)) : actions;
    return [...matchedPages, ...matchedActions, ...chatItems, ...toolItems];
  }, [accountIndex, bumpReload, catalog, chats, i18n, navigate, onClose, q, setSettingsOpen, t, theme, toggleTheme]);

  useEffect(() => {
    setCursor((current) => {
      if (items.length === 0) return 0;
      return Math.min(current, items.length - 1);
    });
  }, [items]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-palette-index="${cursor}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursor, open]);

  const runItem = (item?: PaletteItem) => {
    if (!item) return;
    item.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (items.length > 0) setCursor((current) => (current + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (items.length > 0) setCursor((current) => (current - 1 + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      runItem(items[cursor]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  const groups: { key: PaletteItem['group']; label: string }[] = [
    { key: 'page', label: t('groups.page') },
    { key: 'action', label: t('groups.action') },
    { key: 'chat', label: t('groups.chat') },
    { key: 'tool', label: t('groups.tool') },
  ];
  const loading = chatsLoading || toolsLoading;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      closable={false}
      width={640}
      centered={false}
      style={{ top: 84 }}
      styles={{ body: { padding: 0 } }}
      maskClosable
      destroyOnHidden
    >
      <div className="palette-input">
        <Input
          ref={inputRef}
          size="large"
          variant="borderless"
          prefix={<Search size={17} />}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setCursor(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={t('placeholder')}
          aria-label={t('title')}
          allowClear
        />
      </div>
      <div className="palette-list" ref={listRef}>
        {items.length === 0 ? (
          <AntdEmpty
            image={AntdEmpty.PRESENTED_IMAGE_SIMPLE}
            description={
              <div style={{ fontSize: 12.5 }}>
                <div>{t('empty')}</div>
                <div style={{ color: 'var(--muted)', marginTop: 4 }}>{t('emptyHint')}</div>
              </div>
            }
          />
        ) : (
          groups.map((group) => {
            const groupItems = items.filter((item) => item.group === group.key);
            if (groupItems.length === 0) return null;
            return (
              <div key={group.key}>
                <div className="palette-group">{group.label}</div>
                {groupItems.map((item) => {
                  const index = items.indexOf(item);
                  const active = index === cursor;
                  return (
                    <div
                      key={item.id}
                      data-palette-index={index}
                      className={`palette-item${active ? ' active' : ''}`}
                      onMouseEnter={() => setCursor(index)}
                      onClick={() => runItem(item)}
                    >
                      <span className="palette-item-icon">{item.icon}</span>
                      <div className="palette-item-main">
                        <div className="palette-item-title">{item.title}</div>
                        {item.subtitle && <div className="palette-item-sub">{item.subtitle}</div>}
                      </div>
                      {item.extra}
                      {active ? <CornerDownLeft size={14} style={{ color: 'var(--accent)', flex: '0 0 auto' }} /> : <ArrowRight size={14} style={{ color: 'var(--dim)', flex: '0 0 auto' }} />}
                    </div>
                  );
                })}
              </div>
            );
          })
        )}
        {loading && (
          <div className="palette-loading">
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('loading')}
            </Typography.Text>
          </div>
        )}
        {chatsError && (
          <div className="palette-loading" style={{ color: 'var(--danger)' }}>
            {t('chatsFailed', { error: chatsError })}
          </div>
        )}
        {toolsError && (
          <div className="palette-loading" style={{ color: 'var(--danger)' }}>
            {t('toolsFailed', { error: toolsError })}
          </div>
        )}
      </div>
      <div className="palette-foot">
        <span>{t('hint')}</span>
        <span className="palette-kbd">Ctrl K</span>
      </div>
    </Modal>
  );
}
