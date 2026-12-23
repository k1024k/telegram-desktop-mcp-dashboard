import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Drawer, Grid, Layout as AntdLayout, Menu, Segmented, Select, Tooltip, Typography } from 'antd';
import { GlobalOutlined } from '@ant-design/icons';
import { Menu as MenuIcon, Moon, RefreshCw, Search, Send, Settings, Sun } from 'lucide-react';
import { SUPPORTED_LOCALES } from '../i18n';
import { NAV_ITEMS } from '../nav';
import { useApp } from '../state/AppContext';
import { useTheme, type ThemeMode } from '../state/ThemeContext';
import { ChatAvatar } from './ChatAvatar';
import { CommandPalette } from './CommandPalette';
import { SettingsModal } from './SettingsModal';

export function Layout() {
  const { t, i18n } = useTranslation();
  const {
    config,
    health,
    checkHealth,
    accounts,
    activeIndex,
    switchAccount,
    bumpReload,
    settingsOpen,
    setSettingsOpen,
  } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const screens = Grid.useBreakpoint();
  const isMobile = screens.lg === false;
  const { theme: themeMode, toggleTheme, setTheme } = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const currentNav = NAV_ITEMS.find((item) => item.to === location.pathname);
  const title = t(`nav.${currentNav?.key || 'overview'}`);
  const healthOk = health?.ok === true;
  const healthStatus = health ? (healthOk ? 'success' : 'error') : 'default';

  const onSwitchAccount = async (value: string) => {
    if (value === '') return;
    const index = Number(value);
    if (Number.isNaN(index)) return;
    setSwitching(true);
    try {
      await switchAccount(index);
    } finally {
      setSwitching(false);
    }
  };

  const menuItems = NAV_ITEMS.map((item) => {
    const Icon = item.icon;
    return {
      key: item.to,
      icon: <Icon size={18} />,
      label: t(`nav.${item.key}`),
    };
  });

  const accountOptions = accounts.map((account) => ({
    value: String(account.index),
    label: `#${account.index} · ${account.name || account.user_id || t('common:common.notLoggedIn')}${account.active ? ' *' : ''}`,
    disabled: !account.logged_in,
    account,
  }));

  const sidebarContent = (
    <div className="sidebar-inner">
      <div className="brand">
        <div className="brand-logo">
          <Send size={19} />
        </div>
        <div>
          <div className="brand-title">{t('appName')}</div>
          <div className="brand-sub">{t('appSub')}</div>
        </div>
      </div>
      <Menu
        mode="inline"
        className="side-nav"
        items={menuItems}
        selectedKeys={[location.pathname]}
        onClick={({ key }) => navigate(key)}
        inlineIndent={12}
      />
      <div className="side-foot">
        <div className="side-foot-row side-theme-row">
          <span>{t('topbar.theme')}</span>
          <Segmented
            size="small"
            value={themeMode}
            onChange={(value) => setTheme(value as ThemeMode)}
            options={[
              { value: 'dark', icon: <Moon size={12} />, label: t('topbar.themeDark') },
              { value: 'light', icon: <Sun size={12} />, label: t('topbar.themeLight') },
            ]}
          />
        </div>
        <div className="side-foot-row">
          <Badge status={healthStatus} />
          <span>{t('topbar.controlChannel')}</span>
        </div>
        <div className="side-foot-sub">{config?.control_url || '—'}</div>
      </div>
    </div>
  );

  return (
    <AntdLayout className="app-shell" hasSider={!isMobile}>
      {!isMobile && (
        <AntdLayout.Sider width={218} className="app-sider">
          {sidebarContent}
        </AntdLayout.Sider>
      )}
      {isMobile && (
        <Drawer
          placement="left"
          width={232}
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          closable={false}
          styles={{ body: { padding: 0, background: 'var(--sider)' } }}
        >
          {sidebarContent}
        </Drawer>
      )}

      <AntdLayout className="app-main">
        <AntdLayout.Header className="app-header">
          {isMobile && (
            <Button
              type="text"
              icon={<MenuIcon size={20} />}
              onClick={() => setSidebarOpen(true)}
              title={t('topbar.menu')}
              aria-label={t('topbar.menu')}
            />
          )}
          <Typography.Title level={5} className="app-header-title" ellipsis>
            {title}
          </Typography.Title>
          <div className="top-right">
            <Tooltip title={`${t('topbar.palette')} (Ctrl+K)`}>
              <Button
                size="small"
                type="text"
                className="palette-trigger"
                icon={<Search size={15} />}
                onClick={() => setPaletteOpen(true)}
                aria-label={t('topbar.palette')}
              >
                <span className="palette-trigger-text">{t('topbar.palette')}</span>
                <span className="palette-kbd palette-trigger-kbd">Ctrl K</span>
              </Button>
            </Tooltip>
            <Select
              size="small"
              className="lang-select"
              value={i18n.language}
              onChange={(value) => void i18n.changeLanguage(value)}
              options={SUPPORTED_LOCALES}
              suffixIcon={<GlobalOutlined />}
              popupMatchSelectWidth={false}
              aria-label={t('topbar.language')}
            />
            <Tooltip
              title={
                health
                  ? t('topbar.healthTitle', { url: health.url || '' }) + (health.error ? ` · ${health.error}` : '')
                  : ''
              }
            >
              <Button
                size="small"
                shape="round"
                className={`health-pill${health ? (healthOk ? ' ok' : ' bad') : ''}`}
                icon={<Badge status={healthStatus} />}
                onClick={() => void checkHealth()}
              >
                <span className="health-text">
                  {health
                    ? healthOk
                      ? `${t('topbar.online')} · v${health.version || '?'}`
                      : t('topbar.offline')
                    : t('topbar.checking')}
                </span>
              </Button>
            </Tooltip>
            <div className="acct-select" title={t('topbar.account')}>
              <Typography.Text type="secondary" className="acct-label">
                {t('topbar.account')}
              </Typography.Text>
              <Select
                showSearch
                optionFilterProp="label"
                className="acct-select-input"
                value={activeIndex === null ? undefined : String(activeIndex)}
                placeholder="—"
                loading={switching}
                disabled={accounts.length === 0}
                onChange={(value) => void onSwitchAccount(value)}
                options={accountOptions}
                popupMatchSelectWidth={false}
                labelRender={(props) => {
                  const account = accounts.find((item) => String(item.index) === String(props.value));
                  if (!account) return props.label;
                  return (
                    <span className="acct-option">
                      <ChatAvatar
                        chatId={account.user_id}
                        title={account.name}
                        accountIndex={account.index}
                        size={26}
                      />
                      <span className="acct-option-text">{props.label}</span>
                    </span>
                  );
                }}
                optionRender={(option) => {
                  const account = option.data.account;
                  if (!account) return option.data.label;
                  return (
                    <span className="acct-option">
                      <ChatAvatar
                        chatId={account.user_id}
                        title={account.name}
                        accountIndex={account.index}
                        size={26}
                      />
                      <span className="acct-option-text">{option.data.label}</span>
                    </span>
                  );
                }}
                aria-label={t('topbar.account')}
              />
            </div>
            <Tooltip title={themeMode === 'dark' ? t('topbar.themeToLight') : t('topbar.themeToDark')}>
              <Button
                type="text"
                className="theme-toggle"
                icon={themeMode === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
                onClick={toggleTheme}
                title={themeMode === 'dark' ? t('topbar.themeToLight') : t('topbar.themeToDark')}
                aria-label={themeMode === 'dark' ? t('topbar.themeToLight') : t('topbar.themeToDark')}
              />
            </Tooltip>
            <Tooltip title={t('topbar.settings')}>
              <Button
                type="text"
                icon={<Settings size={17} />}
                onClick={() => setSettingsOpen(true)}
                title={t('topbar.settings')}
                aria-label={t('topbar.settings')}
              />
            </Tooltip>
            <Tooltip title={t('topbar.refresh')}>
              <Button
                type="text"
                icon={<RefreshCw size={17} />}
                onClick={bumpReload}
                title={t('topbar.refresh')}
                aria-label={t('topbar.refresh')}
              />
            </Tooltip>
          </div>
        </AntdLayout.Header>
        <AntdLayout.Content className="app-content">
          <Outlet />
        </AntdLayout.Content>
      </AntdLayout>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </AntdLayout>
  );
}
