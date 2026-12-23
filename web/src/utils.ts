import i18n from './i18n';
import type { Account, EventItem } from './types';

/** 账号显示名：#索引 名称 @username（找不到时只显示 #索引） */
export function formatAccount(accounts: Account[], index?: number | null): string {
  if (index === null || index === undefined) return '-';
  const account = accounts.find((item) => item.index === index);
  if (!account) return `#${index}`;
  const extra = [account.name || '', account.username ? `@${account.username}` : ''].filter(Boolean).join(' ');
  return extra ? `#${index} ${extra}` : `#${index}`;
}

export function fmtTime(ts?: number): string {
  if (!ts) return '-';
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 通过后端代理地址拉取文件并触发浏览器下载（解析 Content-Disposition 文件名，失败时返回后端错误信息） */
export async function fetchAndSave(url: string, fallbackName: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      let reason = `HTTP ${res.status}`;
      try {
        const data = await res.json();
        if (data?.error) reason = String(data.error);
      } catch {
        /* ignore non-JSON error body */
      }
      return { ok: false, error: reason };
    }
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    let name = fallbackName;
    const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
    const plain = /filename="?([^";]+)"?/i.exec(disposition);
    if (star?.[1]) {
      try {
        name = decodeURIComponent(star[1]);
      } catch {
        /* keep fallback name */
      }
    } else if (plain?.[1]) {
      name = plain[1];
    }
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

export function fmtShort(ts?: number): string {
  if (!ts) return '-';
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtClock(ts?: number): string {
  if (!ts) return '-';
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function fmtAgo(ts?: number): string {
  if (!ts) return '';
  const diff = Date.now() / 1000 - ts;
  if (diff < 60) return i18n.t('common:time.justNow');
  if (diff < 3600) return i18n.t('common:time.minutesAgo', { n: Math.floor(diff / 60) });
  if (diff < 86400) return i18n.t('common:time.hoursAgo', { n: Math.floor(diff / 3600) });
  if (diff < 86400 * 30) return i18n.t('common:time.daysAgo', { n: Math.floor(diff / 86400) });
  return fmtShort(ts);
}

export function fmtMs(ms?: number): string {
  const v = Number(ms ?? 0);
  if (v >= 1000) return `${(v / 1000).toFixed(2)}s`;
  return `${Math.round(v * 10) / 10}ms`;
}

export function fmtNum(n?: number): string {
  return Number(n ?? 0).toLocaleString(i18n.language || 'zh-CN');
}

export function fmtBytes(n?: number): string {
  const v = Number(n ?? 0);
  if (v >= 1024 * 1024) return `${(v / 1024 / 1024).toFixed(2)} MB`;
  if (v >= 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${v} B`;
}

export function fmtPct(rate?: number): string {
  return `${((Number(rate ?? 0)) * 100).toFixed(1)}%`;
}

export function initials(title?: string): string {
  const t = (title || '?').trim();
  if (!t) return '?';
  const first = Array.from(t)[0] || '?';
  return first.toUpperCase();
}

export const CHAT_TYPES = ['user', 'bot', 'group', 'channel'] as const;

export function chatTypeLabel(type?: string): string {
  if (type && (CHAT_TYPES as readonly string[]).includes(type)) {
    return i18n.t(`common:chatTypes.${type}`);
  }
  return type || i18n.t('common:chatTypes.unknown');
}

export function chatAvatarClass(type?: string): string {
  switch (type) {
    case 'group':
      return 'grp';
    case 'channel':
      return 'ch';
    case 'bot':
      return 'bot';
    default:
      return '';
  }
}

export const EVENT_TYPES = [
  'new_message',
  'offline_message',
  'message_edited',
  'message_deleted',
  'reaction',
  'read_outbox',
  'poll_updated',
  'pinned_changed',
  'member_changed',
  'chat_title_changed',
  'admin_changed',
] as const;

export function eventLabel(type: string): string {
  const key = `common:eventTypes.${type}`;
  return i18n.exists(key) ? i18n.t(key) : type;
}

export function eventBadgeClass(type: string): string {
  switch (type) {
    case 'new_message':
    case 'offline_message':
      return 'blue';
    case 'message_edited':
    case 'message_deleted':
      return 'yellow';
    case 'reaction':
      return 'purple';
    case 'read_outbox':
      return 'green';
    default:
      return 'gray';
  }
}

export function eventSummary(ev: EventItem): string {
  const m = ev.message;
  const t = (key: string, opts?: Record<string, unknown>) =>
    i18n.t(`common:eventSummary.${key}`, opts as any) as string;
  switch (ev.type) {
    case 'new_message':
    case 'offline_message':
    case 'message_edited':
    case 'message_deleted': {
      const from = m?.from_name ? t('fromPrefix', { name: m.from_name }) : '';
      const body = m?.text || (m?.has_media ? t('media') : m?.is_service ? t('service') : '');
      return from + body;
    }
    case 'reaction':
      return (ev.reactions || [])
        .map((r) => `${r.emoji || `custom:${r.custom_emoji_id || ''}`} ×${r.count}`)
        .join('  ');
    case 'read_outbox':
      return t('readTill', { id: ev.read_till });
    case 'poll_updated':
      return ev.poll ? t('poll', { question: ev.poll.question || '', voters: ev.poll.total_voters ?? 0 }) : '';
    case 'pinned_changed':
      return ev.has_pinned ? t('pinned', { id: ev.message_id }) : t('unpinned', { id: ev.message_id });
    case 'chat_title_changed':
      return t('titleChanged', { title: ev.title || '' });
    case 'member_changed':
      return t('membersCount', { n: ev.members_count ?? ev.members_count_known ?? '-' });
    case 'admin_changed':
      return `${ev.user_name || ev.user_id || ''} ${ev.kind === 'rank' ? t('rank', { rank: ev.rank || '' }) : t('adminChanged')}`;
    default:
      return '';
  }
}

export function tryPretty(value: unknown): string {
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function shortId(id?: string): string {
  if (!id) return '';
  return id.length > 18 ? `${id.slice(0, 8)}…${id.slice(-6)}` : id;
}
