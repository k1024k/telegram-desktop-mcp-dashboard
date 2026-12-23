import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { App as AntdApp } from 'antd';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

/** 基于 Ant Design 5 modal.confirm 的确认框，保留原有 useConfirm() Promise API */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { modal } = AntdApp.useApp();

  const confirm = useCallback<ConfirmFn>(
    (opts) =>
      new Promise<boolean>((resolve) => {
        modal.confirm({
          title: opts.title,
          content: opts.message ? (
            <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{opts.message}</div>
          ) : undefined,
          okText: opts.confirmText || t('common:common.confirm'),
          cancelText: opts.cancelText || t('common:common.cancel'),
          okButtonProps: opts.danger ? { danger: true } : undefined,
          centered: true,
          maskClosable: false,
          onOk: () => resolve(true),
          onCancel: () => resolve(false),
        });
      }),
    [modal, t],
  );

  return <ConfirmContext.Provider value={confirm}>{children}</ConfirmContext.Provider>;
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm 必须在 ConfirmProvider 内使用');
  return ctx;
}
