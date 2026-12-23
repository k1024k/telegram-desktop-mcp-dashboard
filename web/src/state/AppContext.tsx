import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { control, getConfig, getHealth } from '../api';
import { useToast } from '../components/Toast';
import type { Account, Chat, HealthInfo, PublicConfig } from '../types';

interface AppContextValue {
  config: PublicConfig | null;
  reloadConfig: () => Promise<void>;
  accounts: Account[];
  activeIndex: number | null;
  reloadAccounts: () => Promise<void>;
  switchAccount: (index: number) => Promise<void>;
  health: HealthInfo | null;
  checkHealth: () => Promise<void>;
  reloadKey: number;
  bumpReload: () => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  pendingChat: PendingChat | null;
  openChat: (chat: PendingChat) => void;
  consumePendingChat: () => void;
  afterSettingsSaved: () => Promise<void>;
}

/** 跳转到会话页时携带的参数；message_id 用于定位到指定消息 */
export type PendingChat = Partial<Chat> & { message_id?: number };

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pendingChat, setPendingChat] = useState<PendingChat | null>(null);

  const bumpReload = useCallback(() => setReloadKey((key) => key + 1), []);

  const reloadConfig = useCallback(async () => {
    const cfg = await getConfig();
    setConfig(cfg);
  }, []);

  const reloadAccounts = useCallback(async () => {
    const res = await control<{ accounts?: Account[] }>('list_accounts', {}, 10);
    if (res.ok && Array.isArray(res.result?.accounts)) {
      const list = res.result!.accounts!;
      setAccounts(list);
      const active = list.find((item) => item.active);
      if (active) setActiveIndex(active.index);
    }
  }, []);

  const checkHealth = useCallback(async () => {
    const info = await getHealth();
    setHealth(info);
  }, []);

  const switchAccount = useCallback(
    async (index: number) => {
      if (index === activeIndex) return;
      const res = await control('switch_account', { account_index: index }, 15);
      if (!res.ok) {
        toast.error(t('common:toasts.switchFailed', { error: res.error || t('common:common.unknownError') }));
        await reloadAccounts();
        return;
      }
      toast.ok(
        res.result?.name
          ? t('common:toasts.switchedNamed', { index, name: res.result.name })
          : t('common:toasts.switched', { index }),
      );
      await reloadAccounts();
      bumpReload();
    },
    [activeIndex, bumpReload, reloadAccounts, t, toast],
  );

  const openChat = useCallback(
    (chat: PendingChat) => {
      setPendingChat(chat);
      navigate('/chats');
    },
    [navigate],
  );

  const consumePendingChat = useCallback(() => setPendingChat(null), []);

  const afterSettingsSaved = useCallback(async () => {
    await reloadConfig();
    await reloadAccounts();
    await checkHealth();
    bumpReload();
  }, [bumpReload, checkHealth, reloadAccounts, reloadConfig]);

  useEffect(() => {
    void reloadConfig();
    void reloadAccounts();
    void checkHealth();
    const timer = window.setInterval(() => {
      void checkHealth();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [checkHealth, reloadAccounts, reloadConfig]);

  const value = useMemo<AppContextValue>(
    () => ({
      config,
      reloadConfig,
      accounts,
      activeIndex,
      reloadAccounts,
      switchAccount,
      health,
      checkHealth,
      reloadKey,
      bumpReload,
      settingsOpen,
      setSettingsOpen,
      pendingChat,
      openChat,
      consumePendingChat,
      afterSettingsSaved,
    }),
    [
      config,
      reloadConfig,
      accounts,
      activeIndex,
      reloadAccounts,
      switchAccount,
      health,
      checkHealth,
      reloadKey,
      bumpReload,
      settingsOpen,
      pendingChat,
      openChat,
      consumePendingChat,
      afterSettingsSaved,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用');
  return ctx;
}
