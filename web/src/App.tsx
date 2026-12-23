import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { App as AntdApp, ConfigProvider, theme, type ThemeConfig } from 'antd';
import { useTranslation } from 'react-i18next';
import { ConfirmProvider } from './components/Confirm';
import { Layout } from './components/Layout';
import { ToastProvider } from './components/Toast';
import { antdLocale } from './i18n';
import { AccountsPage } from './pages/AccountsPage';
import { ArchivePage } from './pages/ArchivePage';
import { AuditPage } from './pages/AuditPage';
import { BulkPage } from './pages/BulkPage';
import { ChatsPage } from './pages/ChatsPage';
import { EventsPage } from './pages/EventsPage';
import { ExtrasPage } from './pages/ExtrasPage';
import { OverviewPage } from './pages/OverviewPage';
import { ScheduledPage } from './pages/ScheduledPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { StoriesPage } from './pages/StoriesPage';
import { ToolsPage } from './pages/ToolsPage';
import { WebhookPage } from './pages/WebhookPage';
import { AppProvider } from './state/AppContext';
import { ThemeProvider, useTheme } from './state/ThemeContext';

const FONT_FAMILY = '"Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

const DARK_THEME: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: '#2ea6ff',
    colorInfo: '#2ea6ff',
    colorSuccess: '#3ddc97',
    colorWarning: '#f5b544',
    colorError: '#ff6b6b',
    colorBgBase: '#0d131a',
    colorBgLayout: '#0d131a',
    colorBgContainer: '#16202b',
    colorBgElevated: '#1b2836',
    colorBorder: '#263648',
    colorBorderSecondary: '#1e2c3b',
    colorText: '#e8eff7',
    colorTextSecondary: '#c3d1e0',
    borderRadius: 8,
    fontFamily: FONT_FAMILY,
  },
  components: {
    Layout: {
      bodyBg: '#0d131a',
      headerBg: 'rgba(13, 19, 26, 0.85)',
      siderBg: '#111922',
      headerHeight: 58,
      headerPadding: '0 20px',
    },
    Menu: {
      itemBg: 'transparent',
      subMenuItemBg: 'transparent',
      itemColor: '#c3d1e0',
      itemHoverBg: '#16202b',
      itemHoverColor: '#e8eff7',
      itemSelectedBg: 'rgba(46, 166, 255, 0.14)',
      itemSelectedColor: '#2ea6ff',
      itemHeight: 40,
      itemBorderRadius: 9,
      itemMarginInline: 0,
      iconSize: 18,
      activeBarBorderWidth: 0,
    },
    Drawer: { colorBgElevated: '#111922' },
    Table: {
      headerBg: '#111922',
      rowHoverBg: 'rgba(46, 166, 255, 0.06)',
      borderColor: '#1e2c3b',
      headerSplitColor: '#1e2c3b',
      headerColor: '#8ba0b6',
      cellPaddingBlockSM: 8,
      cellPaddingInlineSM: 12,
    },
    Modal: { contentBg: '#16202b', headerBg: '#16202b', footerBg: 'transparent' },
    Tabs: {
      itemColor: '#8ba0b6',
      itemSelectedColor: '#2ea6ff',
      itemHoverColor: '#e8eff7',
      inkBarColor: '#2ea6ff',
    },
    Segmented: {
      itemSelectedBg: 'rgba(46, 166, 255, 0.14)',
      itemSelectedColor: '#2ea6ff',
      trackBg: '#111922',
    },
    Descriptions: { labelBg: '#111922' },
    Card: { colorBgContainer: '#16202b' },
    Statistic: { contentFontSize: 24 },
  },
};

const LIGHT_THEME: ThemeConfig = {
  algorithm: theme.defaultAlgorithm,
  token: {
    colorPrimary: '#1677ff',
    colorInfo: '#1677ff',
    colorSuccess: '#16a34a',
    colorWarning: '#d97706',
    colorError: '#dc2626',
    colorBgBase: '#ffffff',
    colorBgLayout: '#f4f6fa',
    colorBgContainer: '#ffffff',
    colorBgElevated: '#ffffff',
    colorBorder: '#d9e1ec',
    colorBorderSecondary: '#e8edf3',
    colorText: '#1a2433',
    colorTextSecondary: '#4a5a6e',
    borderRadius: 8,
    fontFamily: FONT_FAMILY,
  },
  components: {
    Layout: {
      bodyBg: '#f4f6fa',
      headerBg: 'rgba(255, 255, 255, 0.88)',
      siderBg: '#ffffff',
      headerHeight: 58,
      headerPadding: '0 20px',
    },
    Menu: {
      itemBg: 'transparent',
      subMenuItemBg: 'transparent',
      itemColor: '#4a5a6e',
      itemHoverBg: '#eef4fb',
      itemHoverColor: '#1a2433',
      itemSelectedBg: 'rgba(22, 119, 255, 0.10)',
      itemSelectedColor: '#1677ff',
      itemHeight: 40,
      itemBorderRadius: 9,
      itemMarginInline: 0,
      iconSize: 18,
      activeBarBorderWidth: 0,
    },
    Drawer: { colorBgElevated: '#ffffff' },
    Table: {
      headerBg: '#f5f7fa',
      rowHoverBg: 'rgba(22, 119, 255, 0.05)',
      borderColor: '#e8edf3',
      headerSplitColor: '#e8edf3',
      headerColor: '#4a5a6e',
      cellPaddingBlockSM: 8,
      cellPaddingInlineSM: 12,
    },
    Modal: { contentBg: '#ffffff', headerBg: '#ffffff', footerBg: 'transparent' },
    Tabs: {
      itemColor: '#4a5a6e',
      itemSelectedColor: '#1677ff',
      itemHoverColor: '#1a2433',
      inkBarColor: '#1677ff',
    },
    Segmented: {
      itemSelectedBg: '#ffffff',
      itemSelectedColor: '#1677ff',
      trackBg: '#eef1f5',
    },
    Descriptions: { labelBg: '#f5f7fa' },
    Card: { colorBgContainer: '#ffffff' },
    Statistic: { contentFontSize: 24 },
  },
};

function AppShell() {
  const { i18n } = useTranslation();
  const { theme: themeMode } = useTheme();
  const locale = i18n.language;
  return (
    <ConfigProvider
      locale={antdLocale(locale)}
      button={{ autoInsertSpace: false }}
      theme={themeMode === 'dark' ? DARK_THEME : LIGHT_THEME}
    >
      <AntdApp>
        <ToastProvider>
          <ConfirmProvider>
            <AppProvider>
              <Routes>
                <Route element={<Layout />}>
                  <Route path="/" element={<Navigate to="/overview" replace />} />
                  <Route path="/overview" element={<OverviewPage />} />
                  <Route path="/chats" element={<ChatsPage />} />
                  <Route path="/accounts" element={<AccountsPage />} />
                  <Route path="/scheduled" element={<ScheduledPage />} />
                  <Route path="/stories" element={<StoriesPage />} />
                  <Route path="/bulk" element={<BulkPage />} />
                  <Route path="/search" element={<SearchPage />} />
                  <Route path="/events" element={<EventsPage />} />
                  <Route path="/archive" element={<ArchivePage />} />
                  <Route path="/audit" element={<AuditPage />} />
                  <Route path="/webhook" element={<WebhookPage />} />
                  <Route path="/tools" element={<ToolsPage />} />
                  <Route path="/extras" element={<ExtrasPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="*" element={<Navigate to="/overview" replace />} />
                </Route>
              </Routes>
            </AppProvider>
          </ConfirmProvider>
        </ToastProvider>
      </AntdApp>
    </ConfigProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <HashRouter>
        <AppShell />
      </HashRouter>
    </ThemeProvider>
  );
}
