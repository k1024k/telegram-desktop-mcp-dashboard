import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Checkbox, Col, Collapse, Flex, Form, Input, Modal, Row, Tag, Typography } from 'antd';
import { Play, RefreshCw } from 'lucide-react';
import { saveConfig, startTelegram } from '../api';
import { useApp } from '../state/AppContext';
import { useToast } from './Toast';

interface Props {
  open: boolean;
  onClose: () => void;
}

const EMPTY_FORM = {
  control_url: '',
  token: '',
  clear_token: false,
  port_file: '',
  workdir: '',
  project_dir: '',
  sidecar_script: '',
  sidecar_python: '',
  telegram_exe: '',
  telegram_args: '',
};

export function SettingsModal({ open, onClose }: Props) {
  const { t } = useTranslation();
  const { config, health, afterSettingsSaved, reloadConfig } = useApp();
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [startError, setStartError] = useState('');

  useEffect(() => {
    if (!open || !config) return;
    setStartError('');
    setForm({
      control_url: config.control_url_configured || '',
      token: '',
      clear_token: false,
      port_file: config.port_file_configured || '',
      workdir: config.workdir_configured || '',
      project_dir: config.project_dir || '',
      sidecar_script: config.sidecar_script_configured || '',
      sidecar_python: config.sidecar_python_configured || '',
      telegram_exe: config.telegram_exe_configured || '',
      telegram_args: config.telegram_args_configured || '',
    });
  }, [open, config]);

  const update = (key: keyof typeof form, value: string | boolean) => setForm((prev) => ({ ...prev, [key]: value }));

  const sourceLabel =
    config?.token_source === 'env'
      ? t('settings.sourceEnv')
      : config?.token_source === 'config.json'
        ? t('settings.sourceConfig')
        : t('settings.sourceNone');

  const envList =
    config?.env && Object.values(config.env).some(Boolean)
      ? Object.entries(config.env)
          .filter(([, on]) => on)
          .map(([key]) => key)
          .join(', ')
      : t('settings.envNone');

  const online = Boolean(health?.ok);
  const busy = saving || starting || detecting;

  const buildPayload = (): Record<string, unknown> => {
    const payload: Record<string, unknown> = {
      control_url: form.control_url.trim(),
      port_file: form.port_file.trim(),
      workdir: form.workdir.trim(),
      project_dir: form.project_dir.trim(),
      sidecar_script: form.sidecar_script.trim(),
      sidecar_python: form.sidecar_python.trim(),
      telegram_exe: form.telegram_exe.trim(),
      telegram_args: form.telegram_args.trim(),
      clear_token: form.clear_token,
    };
    if (form.token.trim()) payload.token = form.token.trim();
    return payload;
  };

  const onSave = async (andStart = false) => {
    setStartError('');
    if (andStart) setStarting(true);
    else setSaving(true);
    try {
      const res = await saveConfig(buildPayload());
      if (!res.ok) {
        toast.error(t('settings.saveFailed', { error: res.error || '' }));
        return;
      }
      toast.ok(t('settings.saved'));
      await afterSettingsSaved();
      if (!andStart) {
        onClose();
        return;
      }
      const startRes = await startTelegram();
      if (!startRes.ok) {
        const msg = t('settings.telegramStartFailed', { error: startRes.error || '' });
        setStartError(msg);
        toast.error(msg);
        await afterSettingsSaved();
        return;
      }
      if (startRes.already_running) {
        toast.ok(t('settings.telegramAlreadyRunning'));
      } else if (startRes.healthy) {
        toast.ok(t('settings.telegramStarted'));
      } else {
        toast.warn(t('settings.telegramStartedPending', { pid: startRes.pid ?? '-' }));
      }
      await afterSettingsSaved();
      onClose();
    } finally {
      setSaving(false);
      setStarting(false);
    }
  };

  const onAutoDetect = async () => {
    setDetecting(true);
    try {
      const res = await saveConfig({ telegram_exe: '' });
      if (!res.ok) {
        toast.error(t('settings.saveFailed', { error: res.error || '' }));
        return;
      }
      await reloadConfig();
      setForm((prev) => ({ ...prev, telegram_exe: res.telegram_exe_configured || '' }));
      if (res.telegram_exe_exists && res.telegram_exe) {
        toast.ok(t('settings.telegramAutoDetected', { path: res.telegram_exe }));
      } else {
        toast.warn(t('settings.telegramAutoDetectFailed'));
      }
    } finally {
      setDetecting(false);
    }
  };

  const exeExtra: ReactNode = (
    <Flex vertical gap={2}>
      <span>{t('settings.telegramExeHint')}</span>
      <span>
        <Typography.Text type={config?.telegram_exe_exists ? 'success' : 'warning'} style={{ fontSize: 12 }}>
          {config?.telegram_exe_exists ? t('settings.telegramExeExists') : t('settings.telegramExeMissing')}
        </Typography.Text>
        {' · '}
        {config?.telegram_exe_discovered
          ? t('settings.telegramExeDiscovered', { path: config.telegram_exe_discovered })
          : t('settings.telegramExeNotFound')}
      </span>
    </Flex>
  );

  return (
    <Modal
      open={open}
      title={t('settings.title')}
      width={780}
      onCancel={() => {
        if (!busy) onClose();
      }}
      footer={
        <Flex justify="flex-end" gap={8}>
          <Button onClick={onClose} disabled={busy}>
            {t('settings.cancel')}
          </Button>
          <Button onClick={() => void onSave(false)} loading={saving} disabled={starting || detecting}>
            {t('settings.saveOnly')}
          </Button>
          <Button
            type="primary"
            icon={<Play size={14} />}
            onClick={() => void onSave(true)}
            loading={starting}
            disabled={saving || detecting}
          >
            {t('settings.saveAndStart')}
          </Button>
        </Flex>
      }
      styles={{ body: { paddingTop: 8 } }}
    >
      <Alert
        type="info"
        showIcon
        message={t('settings.configNote', { file: config?.config_file || 'config.json' })}
        style={{ marginBottom: 12 }}
      />
      {config?.config_warning && (
        <Alert
          type="warning"
          showIcon
          message={t('settings.configWarningTitle')}
          description={config.config_warning}
          style={{ marginBottom: 12 }}
        />
      )}
      {startError && <Alert type="error" showIcon message={startError} style={{ marginBottom: 12 }} />}

      <Flex align="center" justify="space-between" wrap gap={8} style={{ marginBottom: 10 }}>
        <Typography.Text strong style={{ fontSize: 14 }}>
          {t('settings.telegramSection')}
        </Typography.Text>
        <Flex align="center" gap={8} wrap>
          <Tag color={online ? 'green' : 'red'} style={{ marginInlineEnd: 0 }}>
            {online ? t('settings.telegramOnline') : t('settings.telegramOffline')}
          </Tag>
          <Typography.Text type="secondary" className="mono" style={{ fontSize: 12 }}>
            {config?.control_url || ''}
          </Typography.Text>
        </Flex>
      </Flex>
      <Alert
        type={online ? 'success' : 'warning'}
        showIcon
        message={online ? t('settings.telegramOnlineNote') : t('settings.telegramOfflineNote')}
        style={{ marginBottom: 14 }}
      />

      <Form layout="vertical" requiredMark={false} component={false}>
        <Form.Item label={t('settings.telegramExe')} extra={exeExtra} style={{ marginBottom: 14 }}>
          <Flex gap={8}>
            <Input
              value={form.telegram_exe}
              onChange={(event) => update('telegram_exe', event.target.value)}
              placeholder={t('settings.telegramExePlaceholder', {
                path: config?.telegram_exe || config?.telegram_exe_discovered || '—',
              })}
            />
            <Button icon={<RefreshCw size={13} />} loading={detecting} disabled={saving || starting} onClick={() => void onAutoDetect()}>
              {t('settings.telegramAutoDetect')}
            </Button>
          </Flex>
        </Form.Item>
        <Form.Item label={t('settings.telegramArgs')} extra={t('settings.telegramArgsHint')} style={{ marginBottom: 14 }}>
          <Input
            value={form.telegram_args}
            onChange={(event) => update('telegram_args', event.target.value)}
            placeholder={t('settings.telegramArgsPlaceholder', { args: config?.telegram_args || '—' })}
          />
        </Form.Item>
        <Form.Item
          label={t('settings.telegramWorkdir')}
          extra={t('settings.telegramWorkdirHint', { path: config?.telegram_workdir || config?.workdir || '—' })}
          style={{ marginBottom: 14 }}
        >
          <Input
            value={form.workdir}
            onChange={(event) => update('workdir', event.target.value)}
            placeholder={t('settings.telegramWorkdirPlaceholder', {
              path: config?.telegram_workdir || config?.workdir || '—',
            })}
          />
        </Form.Item>
        <Form.Item label={t('settings.telegramCommand')} extra={t('settings.telegramCommandNote')} style={{ marginBottom: 14 }}>
          <div
            style={{
              background: 'var(--panel-3)',
              border: '1px solid var(--line-soft)',
              borderRadius: 8,
              padding: '8px 10px',
            }}
          >
            <Typography.Text code copyable style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
              {config?.telegram_command || '—'}
            </Typography.Text>
          </div>
        </Form.Item>
      </Form>

      <Collapse
        ghost
        size="small"
        items={[
          {
            key: 'advanced',
            label: t('settings.advanced'),
            children: (
              <Form layout="vertical" requiredMark={false} component={false}>
                <Row gutter={16}>
                  <Col span={24}>
                    <Form.Item label={t('settings.controlUrl')} extra={t('settings.controlUrlHint')} style={{ marginBottom: 14 }}>
                      <Input
                        value={form.control_url}
                        onChange={(event) => update('control_url', event.target.value)}
                        placeholder={t('settings.controlUrlPlaceholder', { url: config?.control_url || '—' })}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item
                      label={t('settings.token')}
                      extra={t('settings.tokenSource', { source: sourceLabel })}
                      style={{ marginBottom: 14 }}
                    >
                      <Input.Password
                        autoComplete="new-password"
                        value={form.token}
                        onChange={(event) => update('token', event.target.value)}
                        placeholder={config?.token_set ? t('settings.tokenPlaceholderSet') : t('settings.tokenPlaceholderEmpty')}
                        disabled={form.clear_token}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item label={t('settings.tokenOps')} extra={t('settings.clearTokenHint')} style={{ marginBottom: 14 }}>
                      <Checkbox checked={form.clear_token} onChange={(event) => update('clear_token', event.target.checked)}>
                        {t('settings.clearToken')}
                      </Checkbox>
                    </Form.Item>
                  </Col>
                  <Col span={24}>
                    <Form.Item label={t('settings.portFile')} extra={t('settings.portFileHint')} style={{ marginBottom: 14 }}>
                      <Input
                        value={form.port_file}
                        onChange={(event) => update('port_file', event.target.value)}
                        placeholder={t('settings.portFilePlaceholder', { path: config?.port_file || '—' })}
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item label={t('settings.projectDir')} extra={t('settings.projectDirHint')} style={{ marginBottom: 14 }}>
                      <Input value={form.project_dir} onChange={(event) => update('project_dir', event.target.value)} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item
                      label={t('settings.sidecarScript')}
                      extra={config?.sidecar_script_exists ? t('settings.sidecarExists') : t('settings.sidecarMissing')}
                      style={{ marginBottom: 14 }}
                    >
                      <Input
                        value={form.sidecar_script}
                        onChange={(event) => update('sidecar_script', event.target.value)}
                        placeholder={t('settings.sidecarScriptPlaceholder', { path: config?.sidecar_script || '' })}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={24}>
                    <Form.Item
                      label={t('settings.sidecarPython')}
                      extra={
                        <>
                          {config?.sidecar_python_exists ? t('settings.sidecarPythonExists') : t('settings.sidecarPythonMissing')} ·{' '}
                          {t('settings.envOverrides', { list: envList })}
                        </>
                      }
                      style={{ marginBottom: 0 }}
                    >
                      <Input
                        value={form.sidecar_python}
                        onChange={(event) => update('sidecar_python', event.target.value)}
                        placeholder={t('settings.sidecarPythonPlaceholder', { path: config?.sidecar_python || '' })}
                      />
                    </Form.Item>
                  </Col>
                </Row>
              </Form>
            ),
          },
        ]}
      />
    </Modal>
  );
}
