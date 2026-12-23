import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { App as AntdApp } from 'antd';

type ToastType = 'info' | 'ok' | 'error' | 'warn';

interface ToastApi {
  push: (message: string, type?: ToastType) => void;
  info: (message: string) => void;
  ok: (message: string) => void;
  error: (message: string) => void;
  warn: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/** 基于 Ant Design 5 message 的全局提示，保留原有 useToast() 调用方式 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { message } = AntdApp.useApp();

  const push = useCallback(
    (text: string, type: ToastType = 'info') => {
      const duration = type === 'error' ? 6.5 : 3.8;
      if (type === 'ok') message.success({ content: text, duration });
      else if (type === 'error') message.error({ content: text, duration });
      else if (type === 'warn') message.warning({ content: text, duration });
      else message.info({ content: text, duration });
    },
    [message],
  );

  const api = useMemo<ToastApi>(
    () => ({
      push,
      info: (text) => push(text, 'info'),
      ok: (text) => push(text, 'ok'),
      error: (text) => push(text, 'error'),
      warn: (text) => push(text, 'warn'),
    }),
    [push],
  );

  return <ToastContext.Provider value={api}>{children}</ToastContext.Provider>;
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast 必须在 ToastProvider 内使用');
  return ctx;
}
