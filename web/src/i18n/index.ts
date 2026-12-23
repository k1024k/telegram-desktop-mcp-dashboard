import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import zhCN from 'antd/locale/zh_CN';
import enUS from 'antd/locale/en_US';
import zhCommon from './locales/zh-CN/common';
import enCommon from './locales/en-US/common';
import zhChats from './locales/zh-CN/chats';
import enChats from './locales/en-US/chats';
import zhOverview from './locales/zh-CN/overview';
import enOverview from './locales/en-US/overview';
import zhSearch from './locales/zh-CN/search';
import enSearch from './locales/en-US/search';
import zhEvents from './locales/zh-CN/events';
import enEvents from './locales/en-US/events';
import zhArchive from './locales/zh-CN/archive';
import enArchive from './locales/en-US/archive';
import zhAudit from './locales/zh-CN/audit';
import enAudit from './locales/en-US/audit';
import zhTools from './locales/zh-CN/tools';
import enTools from './locales/en-US/tools';
import zhSettings from './locales/zh-CN/settings';
import enSettings from './locales/en-US/settings';
import zhAccounts from './locales/zh-CN/accounts';
import enAccounts from './locales/en-US/accounts';
import zhScheduled from './locales/zh-CN/scheduled';
import enScheduled from './locales/en-US/scheduled';
import zhStories from './locales/zh-CN/stories';
import zhPalette from './locales/zh-CN/palette';
import zhBulk from './locales/zh-CN/bulk';
import zhWebhook from './locales/zh-CN/webhook';
import enStories from './locales/en-US/stories';
import enPalette from './locales/en-US/palette';
import enBulk from './locales/en-US/bulk';
import enWebhook from './locales/en-US/webhook';
import zhExtras from './locales/zh-CN/extras';
import enExtras from './locales/en-US/extras';

export type LocaleCode = 'zh-CN' | 'en-US';

export const SUPPORTED_LOCALES: { value: LocaleCode; label: string }[] = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en-US', label: 'English' },
];

export const LOCALE_STORAGE_KEY = 'tdmcp.locale';

export function getInitialLocale(): LocaleCode {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'zh-CN' || saved === 'en-US') return saved;
  } catch {
    /* ignore */
  }
  const nav = (typeof navigator !== 'undefined' ? navigator.language : 'zh-CN') || 'zh-CN';
  return nav.toLowerCase().startsWith('en') ? 'en-US' : 'zh-CN';
}

export function antdLocale(locale: string) {
  return locale === 'en-US' ? enUS : zhCN;
}

const initial = getInitialLocale();
if (typeof document !== 'undefined') {
  document.documentElement.lang = initial;
}

void i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': {
      common: zhCommon,
      chats: zhChats,
      overview: zhOverview,
      search: zhSearch,
      events: zhEvents,
      archive: zhArchive,
      audit: zhAudit,
      tools: zhTools,
      settings: zhSettings,
      accounts: zhAccounts,
      scheduled: zhScheduled,
      stories: zhStories,
      palette: zhPalette,
      bulk: zhBulk,
      webhook: zhWebhook,
      extras: zhExtras,
    },
    'en-US': {
      common: enCommon,
      chats: enChats,
      overview: enOverview,
      search: enSearch,
      events: enEvents,
      archive: enArchive,
      audit: enAudit,
      tools: enTools,
      settings: enSettings,
      accounts: enAccounts,
      scheduled: enScheduled,
      stories: enStories,
      palette: enPalette,
      bulk: enBulk,
      webhook: enWebhook,
      extras: enExtras,
    },
  },
  lng: initial,
  fallbackLng: 'zh-CN',
  ns: ['common', 'chats', 'overview', 'search', 'events', 'archive', 'audit', 'tools', 'settings', 'accounts', 'scheduled', 'stories', 'palette', 'bulk', 'webhook', 'extras'],
  defaultNS: 'common',
  interpolation: { escapeValue: false },
  returnNull: false,
  initAsync: false,
});

i18n.on('languageChanged', (lng) => {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, lng);
  } catch {
    /* ignore */
  }
  if (typeof document !== 'undefined') document.documentElement.lang = lng;
});

export default i18n;
