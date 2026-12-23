import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, App as AntdApp, Button, Card, Empty as AntdEmpty, Spin, Statistic, Tag } from 'antd';
import { Check, Copy } from 'lucide-react';
import type { ToolAnnotations } from '../types';

export function Spinner({ large = false }: { large?: boolean }) {
  return <Spin size={large ? 'default' : 'small'} />;
}

export function LoadingBox({ text }: { text?: string }) {
  const { t } = useTranslation();
  return (
    <div className="loading-box">
      <Spin />
      <span>{text ?? t('common:common.loading')}</span>
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <AntdEmpty
      className="empty-box"
      image={AntdEmpty.PRESENTED_IMAGE_SIMPLE}
      description={
        <div className="empty-desc">
          <strong>{title}</strong>
          {hint && <span>{hint}</span>}
        </div>
      }
    />
  );
}

const TONE_COLOR: Record<string, string> = {
  ok: 'var(--ok)',
  bad: 'var(--danger)',
  accent: 'var(--accent)',
  warn: 'var(--warn)',
};

export function StatCard({
  label,
  value,
  sub,
  tone,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'ok' | 'bad' | 'accent' | 'warn';
}) {
  const primitive = typeof value === 'string' || typeof value === 'number';
  return (
    <Card size="small" className="stat-card">
      {primitive ? (
        <Statistic
          title={label}
          value={value}
          formatter={(v) => <span>{v}</span>}
          valueStyle={tone ? { color: TONE_COLOR[tone] } : undefined}
        />
      ) : (
        <div className="stat">
          <div className="stat-label">{label}</div>
          <div className="stat-value" style={tone ? { color: TONE_COLOR[tone] } : undefined}>
            {value}
          </div>
        </div>
      )}
      {sub !== undefined && <div className="stat-sub">{sub}</div>}
    </Card>
  );
}

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const [done, setDone] = useState(false);
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    setDone(true);
    message.success(t('common:common.copiedToast'));
    window.setTimeout(() => setDone(false), 1500);
  };
  return (
    <Button
      size="small"
      type="text"
      icon={done ? <Check size={13} /> : <Copy size={13} />}
      onClick={onCopy}
      title={t('common:common.copyTitle')}
    >
      {done ? t('common:common.copied') : label ?? t('common:common.copy')}
    </Button>
  );
}

export function JsonBlock({ value, maxHeight }: { value: unknown; maxHeight?: number }) {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return (
    <pre className="code" style={maxHeight ? { maxHeight } : undefined}>
      {text}
    </pre>
  );
}

export function ToolBadges({ annotations }: { annotations?: ToolAnnotations }) {
  const { t } = useTranslation();
  if (!annotations) return null;
  return (
    <>
      {annotations.readOnlyHint ? (
        <Tag color="green">{t('common:badges.readOnly')}</Tag>
      ) : (
        <Tag color="blue">{t('common:badges.write')}</Tag>
      )}
      {annotations.destructiveHint && <Tag color="red">{t('common:badges.destructive')}</Tag>}
      {annotations.idempotentHint && <Tag>{t('common:badges.idempotent')}</Tag>}
      {annotations.openWorldHint === false && <Tag>{t('common:badges.localOnly')}</Tag>}
    </>
  );
}

export function Notice({ tone, children }: { tone?: 'warn' | 'bad'; children: ReactNode }) {
  return (
    <Alert
      className="notice-alert"
      type={tone === 'bad' ? 'error' : tone === 'warn' ? 'warning' : 'info'}
      showIcon
      message={children}
    />
  );
}
