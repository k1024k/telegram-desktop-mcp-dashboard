import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Flex,
  Form,
  Input,
  Row,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { TableProps } from 'antd';
import { RefreshCw, RotateCcw, Save, Send, Trash2, Webhook } from 'lucide-react';
import { clearWebhookDeliveries, getWebhook, saveWebhookConfig, testWebhook } from '../api';
import { useConfirm } from '../components/Confirm';
import { useToast } from '../components/Toast';
import { Empty, Notice, StatCard } from '../components/ui';
import { useApp } from '../state/AppContext';
import type { WebhookConfigState, WebhookData, WebhookDelivery } from '../types';
import { fmtMs, fmtNum, fmtTime } from '../utils';

interface WebhookFormState {
  url: string;
  token: string;
  secret: string;
  events: string;
  clearToken: boolean;
  clearSecret: boolean;
}

function formFromConfig(cfg?: WebhookConfigState): WebhookFormState {
  return {
    url: cfg?.file_url || '',
    token: '',
    secret: '',
    events: (cfg?.file_events || []).join(', '),
    clearToken: false,
    clearSecret: false,
  };
}

function KindTag({ kind, label }: { kind: string; label: string }) {
  const color = kind === 'test' ? 'cyan' : kind === 'epoch_changed' ? 'purple' : 'blue';
  return (
    <Tag color={color} style={{ marginInlineEnd: 0 }}>
      {label}
    </Tag>
  );
}

export function WebhookPage() {
  const { t } = useTranslation(['webhook', 'common']);
  const { reloadKey } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState<WebhookData | null>(null);
  const [loading, setLoading] = useState(true);
  const [auto, setAuto] = useState(true);
  const [testText, setTestText] = useState('');
  const [testing, setTesting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [form, setForm] = useState<WebhookFormState>(() => formFromConfig());
  const [saving, setSaving] = useState(false);
  const formReady = useRef(false);

  const config = data?.config;
  const daemon = data?.daemon;
  const deliveries = data?.deliveries || [];

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const res = await getWebhook(100);
      if (!silent) setLoading(false);
      if (res.error || res.ok === false) {
        if (!silent) toast.error(t('loadFailed'));
        return;
      }
      setData(res);
      if (!formReady.current && res.config) {
        formReady.current = true;
        setForm(formFromConfig(res.config));
      }
    },
    [t, toast],
  );

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  useEffect(() => {
    if (!auto) return;
    const timer = window.setInterval(() => {
      void load(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [auto, load]);

  const saveConfig = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await saveWebhookConfig({
        url: form.url.trim(),
        token: form.token.trim(),
        secret: form.secret.trim(),
        events: form.events.trim(),
        clear_token: form.clearToken,
        clear_secret: form.clearSecret,
      });
      if (res.ok && res.config) {
        toast.ok(t('configSaved'));
        formReady.current = true;
        setData(res);
        setForm(formFromConfig(res.config));
      } else {
        toast.error(t('configSaveFailed', { error: res.error || t('common:common.unknownError') }));
      }
    } finally {
      setSaving(false);
    }
  };

  const resetForm = () => {
    setForm(formFromConfig(config));
  };

  const sendTest = async () => {
    if (testing) return;
    setTesting(true);
    try {
      const res = await testWebhook(testText);
      if (res.ok) {
        toast.ok(
          t('testOk', {
            status: res.delivery?.status_code ?? 200,
            ms: fmtMs(res.delivery?.duration_ms),
          }),
        );
      } else {
        toast.error(t('testFailed', { error: res.error || t('common:common.unknownError') }));
      }
      await load(true);
    } finally {
      setTesting(false);
    }
  };

  const clearRecords = async () => {
    const ok = await confirm({
      title: t('clearTitle'),
      message: t('clearConfirm'),
      confirmText: t('clear'),
      danger: true,
    });
    if (!ok) return;
    setClearing(true);
    try {
      const res = await clearWebhookDeliveries();
      if (res.ok) {
        toast.ok(t('cleared'));
        await load(true);
      } else {
        toast.error(t('clearFailed', { error: res.error || t('common:common.unknownError') }));
      }
    } finally {
      setClearing(false);
    }
  };

  const kindLabel = (kind: string) => {
    const key = `kinds.${kind}`;
    return t(key, { defaultValue: kind });
  };

  const overriddenFields = config
    ? (['url', 'token', 'secret', 'events'] as const)
        .filter((key) => config.env_override?.[key])
        .map((key) => t(`fields.${key}`))
    : [];

  const sourceTag = (key: string) => {
    const source = config?.source?.[key];
    if (source === 'env') {
      return (
        <Tag color="orange" style={{ marginInlineEnd: 0 }}>
          {t('source.env')}
        </Tag>
      );
    }
    if (source === 'config.json') {
      return (
        <Tag color="blue" style={{ marginInlineEnd: 0 }}>
          {t('source.config')}
        </Tag>
      );
    }
    return null;
  };

  const columns: TableProps<WebhookDelivery>['columns'] = [
    {
      title: t('columns.time'),
      dataIndex: 'ts',
      key: 'ts',
      width: 165,
      render: (ts: number) => (
        <span className="mono nowrap" style={{ fontSize: 12 }}>
          {fmtTime(ts)}
        </span>
      ),
    },
    {
      title: t('columns.kind'),
      dataIndex: 'kind',
      key: 'kind',
      width: 110,
      render: (kind: string) => <KindTag kind={kind} label={kindLabel(kind)} />,
    },
    {
      title: t('columns.status'),
      dataIndex: 'ok',
      key: 'ok',
      width: 80,
      render: (ok: boolean) => (
        <Tag color={ok ? 'green' : 'red'} style={{ marginInlineEnd: 0 }}>
          {ok ? t('okTag') : t('failTag')}
        </Tag>
      ),
    },
    {
      title: t('columns.http'),
      dataIndex: 'status_code',
      key: 'status_code',
      width: 70,
      align: 'right',
      render: (code?: number) => (code ? <span className="mono">{code}</span> : '—'),
    },
    {
      title: t('columns.attempts'),
      dataIndex: 'attempts',
      key: 'attempts',
      width: 80,
      align: 'right',
      render: (n: number) => fmtNum(n),
    },
    {
      title: t('columns.events'),
      key: 'events',
      width: 130,
      render: (_: unknown, row) =>
        row.event_count ? (
          <span>
            {fmtNum(row.event_count)}
            {row.filtered_out ? (
              <Typography.Text type="secondary" style={{ fontSize: 11.5, marginLeft: 4 }}>
                {t('filteredOut', { n: row.filtered_out })}
              </Typography.Text>
            ) : null}
          </span>
        ) : (
          '—'
        ),
    },
    {
      title: t('columns.types'),
      dataIndex: 'event_types',
      key: 'event_types',
      render: (types?: string[]) =>
        types && types.length ? (
          <Flex wrap gap={4}>
            {types.map((type) => (
              <Tag key={type} style={{ marginInlineEnd: 0 }}>
                {type}
              </Tag>
            ))}
          </Flex>
        ) : (
          '—'
        ),
    },
    {
      title: t('columns.duration'),
      dataIndex: 'duration_ms',
      key: 'duration_ms',
      width: 90,
      align: 'right',
      render: (ms: number) => fmtMs(ms),
    },
    {
      title: t('columns.nextEventId'),
      dataIndex: 'next_event_id',
      key: 'next_event_id',
      width: 100,
      align: 'right',
      render: (id?: number) => (id ? <span className="mono">{id}</span> : '—'),
    },
    {
      title: t('columns.error'),
      dataIndex: 'error',
      key: 'error',
      render: (error?: string) =>
        error ? (
          <Tooltip title={error}>
            <Typography.Text type="danger" style={{ fontSize: 12 }} ellipsis>
              {error}
            </Typography.Text>
          </Tooltip>
        ) : (
          '—'
        ),
    },
  ];

  const envRow = (key: string, label: string, hint: string, isSet: boolean, value: ReactNode) => (
    <Descriptions.Item label={label}>
      <Flex vertical gap={4}>
        <Flex align="center" wrap gap={8}>
          <Tag color={isSet ? 'green' : 'default'} style={{ marginInlineEnd: 0 }}>
            {isSet ? t('set') : t('unset')}
          </Tag>
          {isSet && sourceTag(key)}
          {value}
        </Flex>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {hint}
        </Typography.Text>
      </Flex>
    </Descriptions.Item>
  );

  return (
    <Flex vertical gap={14}>
      <Card>
        <Flex justify="space-between" align="flex-start" wrap gap={12}>
          <Flex align="center" gap={12}>
            <span className="palette-item-icon" style={{ width: 40, height: 40 }}>
              <Webhook size={20} />
            </span>
            <div>
              <Flex align="center" wrap gap={8}>
                <Typography.Text strong style={{ fontSize: 16 }}>
                  {t('title')}
                </Typography.Text>
                {config && (
                  <Tag color={config.enabled ? 'green' : 'default'} style={{ marginInlineEnd: 0 }}>
                    {config.enabled ? t('enabledTag') : t('disabledTag')}
                  </Tag>
                )}
              </Flex>
              <Typography.Text type="secondary" style={{ fontSize: 12.5, display: 'block', marginTop: 3 }}>
                {t('subtitle')}
              </Typography.Text>
            </div>
          </Flex>
          <Flex align="center" wrap gap={10}>
            <Flex align="center" gap={6}>
              <Switch size="small" checked={auto} onChange={setAuto} />
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {t('autoRefresh')}
              </Typography.Text>
            </Flex>
            <Button size="small" icon={<RefreshCw size={14} />} loading={loading} onClick={() => void load()}>
              {t('refresh')}
            </Button>
          </Flex>
        </Flex>
      </Card>

      {config && !config.enabled && <Notice tone="warn">{t('testNotConfigured')}</Notice>}

      <Card
        title={t('configTitle')}
        extra={
          <Button size="small" icon={<RotateCcw size={13} />} disabled={!config || saving} onClick={resetForm}>
            {t('form.reset')}
          </Button>
        }
      >
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 12 }}>
          {t('configNote')}
        </Typography.Paragraph>
        {overriddenFields.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <Alert
              type="warning"
              showIcon
              message={t('envOverrideTitle')}
              description={t('envOverrideDesc', { fields: overriddenFields.join(' / ') })}
            />
          </div>
        )}
        <Form layout="vertical" disabled={!config} onFinish={() => void saveConfig()}>
          <Row gutter={[16, 0]}>
            <Col xs={24} lg={12}>
              <Form.Item label={t('form.urlLabel')} extra={t('form.urlExtra')}>
                <Input
                  value={form.url}
                  onChange={(event) => setForm({ ...form, url: event.target.value })}
                  placeholder={t('form.urlPlaceholder')}
                  allowClear
                  aria-label={t('form.urlLabel')}
                />
              </Form.Item>
            </Col>
            <Col xs={24} lg={12}>
              <Form.Item label={t('form.eventsLabel')} extra={t('form.eventsExtra')}>
                <Input
                  value={form.events}
                  onChange={(event) => setForm({ ...form, events: event.target.value })}
                  placeholder={t('form.eventsPlaceholder')}
                  allowClear
                  aria-label={t('form.eventsLabel')}
                />
              </Form.Item>
            </Col>
            <Col xs={24} lg={12}>
              <Form.Item label={t('form.tokenLabel')} extra={t('form.tokenExtra')}>
                <Flex vertical gap={6}>
                  <Input.Password
                    value={form.token}
                    onChange={(event) =>
                      setForm({ ...form, token: event.target.value, clearToken: event.target.value ? false : form.clearToken })
                    }
                    placeholder={config?.file_token_set ? t('form.tokenKeep') : t('form.tokenPlaceholder')}
                    autoComplete="new-password"
                    disabled={form.clearToken}
                    aria-label={t('form.tokenLabel')}
                  />
                  {config?.file_token_set && (
                    <Checkbox
                      checked={form.clearToken}
                      onChange={(event) =>
                        setForm({ ...form, clearToken: event.target.checked, token: event.target.checked ? '' : form.token })
                      }
                    >
                      {t('form.clearToken')}
                    </Checkbox>
                  )}
                </Flex>
              </Form.Item>
            </Col>
            <Col xs={24} lg={12}>
              <Form.Item label={t('form.secretLabel')} extra={t('form.secretExtra')}>
                <Flex vertical gap={6}>
                  <Input.Password
                    value={form.secret}
                    onChange={(event) =>
                      setForm({ ...form, secret: event.target.value, clearSecret: event.target.value ? false : form.clearSecret })
                    }
                    placeholder={config?.file_secret_set ? t('form.secretKeep') : t('form.secretPlaceholder')}
                    autoComplete="new-password"
                    disabled={form.clearSecret}
                    aria-label={t('form.secretLabel')}
                  />
                  {config?.file_secret_set && (
                    <Checkbox
                      checked={form.clearSecret}
                      onChange={(event) =>
                        setForm({ ...form, clearSecret: event.target.checked, secret: event.target.checked ? '' : form.secret })
                      }
                    >
                      {t('form.clearSecret')}
                    </Checkbox>
                  )}
                </Flex>
              </Form.Item>
            </Col>
          </Row>
          <Flex gap={8}>
            <Button type="primary" htmlType="submit" icon={<Save size={14} />} loading={saving} disabled={!config}>
              {saving ? t('form.saving') : t('form.save')}
            </Button>
          </Flex>
        </Form>
      </Card>

      <Row gutter={[14, 14]}>
        <Col xs={24} lg={12}>
          <Card title={t('envTitle')} extra={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{t('envNote')}</Typography.Text>}>
            {config ? (
              <Descriptions column={1} size="small" bordered>
                {envRow(
                  'url',
                  t('env.url'),
                  t('envHints.url'),
                  config.url_set,
                  config.url ? <span className="mono" style={{ wordBreak: 'break-all' }}>{config.url}</span> : null,
                )}
                {envRow('token', t('env.token'), t('envHints.token'), config.token_set, null)}
                {envRow('secret', t('env.secret'), t('envHints.secret'), config.secret_set, null)}
                {envRow(
                  'events',
                  t('env.events'),
                  t('envHints.events'),
                  config.events.length > 0,
                  config.events.length > 0 ? (
                    <Flex wrap gap={4}>
                      {config.events.map((ev) => (
                        <Tag key={ev} style={{ marginInlineEnd: 0 }}>
                          {ev}
                        </Tag>
                      ))}
                    </Flex>
                  ) : (
                    <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                      {t('allEvents')}
                    </Typography.Text>
                  ),
                )}
              </Descriptions>
            ) : (
              <Empty title={t('loadFailed')} />
            )}
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title={t('daemonTitle')}>
            {daemon && config ? (
              <>
                <Row gutter={[10, 10]} style={{ marginBottom: 12 }}>
                  <Col span={8}>
                    <StatCard label={t('daemon.delivered')} value={fmtNum(daemon.delivered)} tone="ok" />
                  </Col>
                  <Col span={8}>
                    <StatCard
                      label={t('daemon.failed')}
                      value={fmtNum(daemon.failed)}
                      tone={daemon.failed > 0 ? 'bad' : undefined}
                    />
                  </Col>
                  <Col span={8}>
                    <StatCard label={t('daemon.eventsForwarded')} value={fmtNum(daemon.events_forwarded)} tone="accent" />
                  </Col>
                </Row>
                <Descriptions column={2} size="small" bordered>
                  <Descriptions.Item label={t('daemon.running')}>
                    <Tag color={daemon.running ? 'green' : 'default'} style={{ marginInlineEnd: 0 }}>
                      {daemon.running ? t('runningYes') : t('runningNo')}
                    </Tag>
                  </Descriptions.Item>
                  <Descriptions.Item label={t('daemon.connected')}>
                    <Tag color={daemon.connected ? 'green' : 'default'} style={{ marginInlineEnd: 0 }}>
                      {daemon.connected ? t('connectedYes') : t('connectedNo')}
                    </Tag>
                  </Descriptions.Item>
                  <Descriptions.Item label={t('daemon.cursor')}>
                    <span className="mono">{fmtNum(daemon.cursor)}</span>
                  </Descriptions.Item>
                  <Descriptions.Item label={t('daemon.epoch')}>
                    <span className="mono" style={{ fontSize: 12 }}>
                      {daemon.epoch || t('never')}
                    </span>
                  </Descriptions.Item>
                  <Descriptions.Item label={t('daemon.startedAt')}>
                    {daemon.started_at ? fmtTime(daemon.started_at) : t('never')}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('daemon.lastPollAt')}>
                    {daemon.last_poll_at ? fmtTime(daemon.last_poll_at) : t('never')}
                  </Descriptions.Item>
                  <Descriptions.Item label={t('daemon.lastDeliveryAt')} span={2}>
                    {daemon.last_delivery_at ? fmtTime(daemon.last_delivery_at) : t('never')}
                  </Descriptions.Item>
                </Descriptions>
                {daemon.last_error && (
                  <div style={{ marginTop: 10 }}>
                    <Alert
                      type="warning"
                      showIcon
                      message={t('daemon.lastError')}
                      description={<span style={{ wordBreak: 'break-word' }}>{daemon.last_error}</span>}
                    />
                  </div>
                )}
              </>
            ) : (
              <Empty title={t('loadFailed')} />
            )}
          </Card>
        </Col>
      </Row>

      <Card title={t('testTitle')}>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 12 }}>
          {t('testHint')}
        </Typography.Paragraph>
        <Flex wrap gap={10} align="center">
          <Input
            value={testText}
            onChange={(event) => setTestText(event.target.value)}
            placeholder={t('testTextPlaceholder')}
            maxLength={500}
            style={{ maxWidth: 420 }}
            disabled={!config?.enabled}
            aria-label={t('testTextLabel')}
          />
          <Button
            type="primary"
            icon={<Send size={14} />}
            loading={testing}
            disabled={!config?.enabled}
            onClick={() => void sendTest()}
          >
            {testing ? t('testing') : t('testSend')}
          </Button>
        </Flex>
      </Card>

      <Card
        title={
          <span>
            {t('deliveriesTitle')}{' '}
            <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
              {t('deliveriesTotal', { n: data?.deliveries_total ?? 0 })}
            </Typography.Text>
          </span>
        }
        extra={
          <Button
            size="small"
            danger
            icon={<Trash2 size={13} />}
            loading={clearing}
            disabled={deliveries.length === 0}
            onClick={() => void clearRecords()}
          >
            {t('clear')}
          </Button>
        }
      >
        {deliveries.length === 0 ? (
          <Empty title={t('deliveriesEmpty')} hint={t('deliveriesEmptyHint')} />
        ) : (
          <Table<WebhookDelivery>
            size="small"
            pagination={false}
            rowKey="id"
            dataSource={deliveries}
            columns={columns}
            scroll={{ x: 'max-content' }}
            rowClassName={(row) => (row.ok ? '' : 'row-fail')}
          />
        )}
        {data?.file && (
          <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 8 }}>
            {t('file', { file: data.file })}
          </Typography.Text>
        )}
      </Card>
    </Flex>
  );
}
