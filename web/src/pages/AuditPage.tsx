import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  AutoComplete,
  Button,
  Card,
  Checkbox,
  Col,
  Flex,
  Form,
  Progress,
  Row,
  Select,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { TableProps } from 'antd';
import { Download, RefreshCw, Search } from 'lucide-react';
import { auditExportUrl, getAudit } from '../api';
import { useToast } from '../components/Toast';
import { Empty, Notice, StatCard } from '../components/ui';
import { useApp } from '../state/AppContext';
import type { AuditData, AuditEntry, AuditTopCommand } from '../types';
import { fetchAndSave, fmtBytes, fmtMs, fmtNum, fmtPct, fmtShort, fmtTime } from '../utils';

const RANGE_VALUES = [
  { value: '15', key: 'm15' },
  { value: '60', key: 'h1' },
  { value: '360', key: 'h6' },
  { value: '1440', key: 'h24' },
  { value: '', key: 'all' },
];

const OK_VALUES = [
  { value: '', key: 'all' },
  { value: '1', key: 'ok' },
  { value: '0', key: 'fail' },
];

const LIMIT_VALUES = [100, 200, 500, 1000];

export function AuditPage() {
  const { t } = useTranslation(['audit', 'common']);
  const { reloadKey } = useApp();
  const toast = useToast();
  const [limit, setLimit] = useState(200);
  const [minutes, setMinutes] = useState('15');
  const [okFilter, setOkFilter] = useState('');
  const [commandInput, setCommandInput] = useState('');
  const [appliedCommand, setAppliedCommand] = useState('');
  const [auto, setAuto] = useState(true);
  const [data, setData] = useState<AuditData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const res = await fetchAndSave(
        auditExportUrl({ command: appliedCommand, ok: okFilter, minutes: minutes ? Number(minutes) : 0 }),
        'tdmcp-audit.csv',
      );
      if (res.ok) toast.ok(t('exportStarted'));
      else toast.error(t('exportFailed', { error: res.error || t('common:common.unknownError') }));
    } finally {
      setExporting(false);
    }
  };

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const res = await getAudit({
        limit,
        command: appliedCommand,
        ok: okFilter,
        minutes: minutes ? Number(minutes) : 0,
      });
      if (!silent) setLoading(false);
      if (res.error || res.ok === false) {
        setError(res.error || t('loadFailed'));
        return;
      }
      setError('');
      setData(res);
    },
    [limit, appliedCommand, okFilter, minutes, t],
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

  const applyCommand = (value?: string) => {
    const next = value !== undefined ? value : commandInput;
    setCommandInput(next);
    setAppliedCommand(next.trim());
  };

  const timeline = data?.timeline || [];
  const maxTotal = useMemo(() => Math.max(1, ...timeline.map((bucket) => bucket.total)), [timeline]);
  const summary = data?.summary;
  const commandOptions = useMemo(() => (data?.top_commands || []).map((item) => ({ value: item.command })), [data]);

  const rangeOptions = RANGE_VALUES.map((item) => ({ value: item.value, label: t(`ranges.${item.key}`) }));
  const okOptions = OK_VALUES.map((item) => ({ value: item.value, label: t(`okOptions.${item.key}`) }));
  const limitOptions = LIMIT_VALUES.map((value) => ({ value, label: String(value) }));

  const commandColumns: TableProps<AuditTopCommand>['columns'] = [
    {
      title: t('columns.command'),
      dataIndex: 'command',
      key: 'command',
      render: (value: string) => <span className="mono">{value}</span>,
    },
    {
      title: t('columns.count'),
      dataIndex: 'count',
      key: 'count',
      align: 'right',
      render: (value: number) => fmtNum(value),
    },
    {
      title: t('columns.successRate'),
      dataIndex: 'ok_rate',
      key: 'ok_rate',
      render: (rate: number) => (
        <Flex align="center" gap={6} style={{ flexWrap: 'nowrap' }}>
          <Progress
            percent={Math.round(rate * 100)}
            size="small"
            showInfo={false}
            strokeColor={rate >= 0.99 ? 'var(--ok)' : rate >= 0.9 ? 'var(--warn)' : 'var(--danger)'}
            trailColor="var(--panel-3)"
            style={{ width: 54, margin: 0 }}
          />
          <span style={{ fontSize: 12 }}>{fmtPct(rate)}</span>
        </Flex>
      ),
    },
    {
      title: t('columns.avg'),
      dataIndex: 'avg_ms',
      key: 'avg_ms',
      align: 'right',
      render: (value: number) => fmtMs(value),
    },
    {
      title: t('columns.max'),
      dataIndex: 'max_ms',
      key: 'max_ms',
      align: 'right',
      render: (value: number) => fmtMs(value),
    },
  ];

  const recentColumns: TableProps<AuditEntry>['columns'] = [
    {
      title: t('columns.time'),
      dataIndex: 'ts',
      key: 'ts',
      width: 170,
      render: (ts: number) => (
        <span className="mono nowrap" style={{ fontSize: 12 }}>
          {fmtTime(ts)}
        </span>
      ),
    },
    {
      title: t('columns.command'),
      dataIndex: 'command',
      key: 'command',
      render: (value: string) => <span className="mono">{value}</span>,
    },
    {
      title: t('columns.status'),
      dataIndex: 'ok',
      key: 'ok',
      width: 80,
      render: (ok: boolean) => (
        <Tag color={ok ? 'green' : 'red'} style={{ marginInlineEnd: 0 }}>
          {ok ? t('common:common.ok') : t('common:common.fail')}
        </Tag>
      ),
    },
    {
      title: t('columns.duration'),
      dataIndex: 'duration_ms',
      key: 'duration_ms',
      align: 'right',
      width: 90,
      render: (value: number) => fmtMs(value),
    },
  ];

  return (
    <Flex vertical gap={14}>
      <Card>
        <Form layout="vertical" requiredMark={false} component={false}>
          <Row gutter={[12, 12]} align="bottom">
            <Col flex="1 1 240px">
              <Form.Item label={t('filter.commandLabel')} style={{ marginBottom: 0 }}>
                <AutoComplete
                  options={commandOptions}
                  value={commandInput}
                  onChange={(value) => setCommandInput(value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') applyCommand();
                  }}
                  placeholder={t('filter.commandPlaceholder')}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            </Col>
            <Col flex="0 0 110px">
              <Form.Item label={t('filter.statusLabel')} style={{ marginBottom: 0 }}>
                <Select value={okFilter} onChange={setOkFilter} options={okOptions} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col flex="0 0 150px">
              <Form.Item label={t('filter.rangeLabel')} style={{ marginBottom: 0 }}>
                <Select value={minutes} onChange={setMinutes} options={rangeOptions} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col flex="0 0 100px">
              <Form.Item label={t('filter.limitLabel')} style={{ marginBottom: 0 }}>
                <Select value={limit} onChange={(value) => setLimit(Number(value))} options={limitOptions} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col>
              <Button type="primary" icon={<Search size={14} />} loading={loading} onClick={() => applyCommand()}>
                {t('query')}
              </Button>
            </Col>
            <Col>
              <Button icon={<RefreshCw size={14} />} disabled={loading} onClick={() => void load()}>
                {t('refresh')}
              </Button>
            </Col>
            <Col>
              <Button icon={<Download size={14} />} loading={exporting} onClick={() => void exportCsv()}>
                {exporting ? t('exporting') : t('exportCsv')}
              </Button>
            </Col>
            <Col>
              <Checkbox checked={auto} onChange={(event) => setAuto(event.target.checked)} style={{ paddingBottom: 6 }}>
                {t('autoRefresh')}
              </Checkbox>
            </Col>
          </Row>
        </Form>
        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12.5, marginTop: 12 }}>
          {t('logFile')}
          <span className="mono">{data?.path || '—'}</span>
          {data?.exists
            ? t('fileInfo', { size: fmtBytes(data.file_size), lines: fmtNum(data.total_lines) })
            : t('fileMissing')}
          {data ? t('updatedAt', { time: fmtShort(data.generated_at) }) : ''}
        </Typography.Text>
        {data && !data.exists && (
          <div style={{ marginTop: 8 }}>
            <Notice tone="warn">{t('missingNotice')}</Notice>
          </div>
        )}
      </Card>

      {error && <Notice tone="bad">{error}</Notice>}

      {data?.exists && summary && (
        <>
          <Row gutter={[12, 12]}>
            <Col flex="1 1 180px">
              <StatCard
                label={t('stats.requests')}
                value={fmtNum(summary.total)}
                sub={t('stats.matched', { n: fmtNum(data.matched) })}
              />
            </Col>
            <Col flex="1 1 180px">
              <StatCard
                label={t('stats.successRate')}
                value={fmtPct(summary.success_rate)}
                sub={t('stats.okFail', { ok: fmtNum(summary.ok), fail: fmtNum(summary.fail) })}
                tone={summary.fail > 0 ? 'warn' : 'ok'}
              />
            </Col>
            <Col flex="1 1 180px">
              <StatCard
                label={t('stats.avg')}
                value={fmtMs(summary.avg_ms)}
                sub={`P50 ${fmtMs(summary.p50_ms)}`}
              />
            </Col>
            <Col flex="1 1 180px">
              <StatCard
                label={t('stats.p95')}
                value={fmtMs(summary.p95_ms)}
                sub={t('stats.max', { value: fmtMs(summary.max_ms) })}
              />
            </Col>
            <Col flex="1 1 180px">
              <StatCard
                label={t('stats.fail')}
                value={fmtNum(summary.fail)}
                sub={t('stats.failSub')}
                tone={summary.fail > 0 ? 'bad' : undefined}
              />
            </Col>
          </Row>

          <Card
            title={
              <span>
                {t('timelineTitle')}{' '}
                <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
                  {t('timelineSub')}
                </Typography.Text>
              </span>
            }
          >
            <Flex className="timeline" align="flex-end" gap={2}>
              {timeline.map((bucket) => {
                const totalHeight = bucket.total === 0 ? 0 : Math.max(3, (bucket.total / maxTotal) * 100);
                const failHeight = bucket.total === 0 ? 0 : (bucket.fail / bucket.total) * totalHeight;
                return (
                  <Tooltip
                    key={bucket.t}
                    title={
                      t('timelineTooltip', { time: fmtShort(bucket.t), total: bucket.total }) +
                      (bucket.fail ? t('timelineTooltipFail', { fail: bucket.fail }) : '')
                    }
                  >
                    <div className="tl-col">
                      {bucket.total > 0 && (
                        <>
                          {bucket.fail > 0 && <div className="tl-bar fail" style={{ height: `${failHeight}%` }} />}
                          <div className="tl-bar" style={{ height: `${totalHeight - failHeight}%` }} />
                        </>
                      )}
                    </div>
                  </Tooltip>
                );
              })}
            </Flex>
            <Flex justify="space-between" className="timeline-axis">
              <span>{t('axis.m60')}</span>
              <span>{t('axis.m45')}</span>
              <span>{t('axis.m30')}</span>
              <span>{t('axis.m15')}</span>
              <span>{t('axis.now')}</span>
            </Flex>
          </Card>

          <Row gutter={[14, 14]}>
            <Col xs={24} lg={12}>
              <Card
                title={
                  <span>
                    {t('topTitle')}{' '}
                    <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
                      {t('topSub')}
                    </Typography.Text>
                  </span>
                }
              >
                <Table<AuditTopCommand>
                  size="small"
                  pagination={false}
                  rowKey="command"
                  dataSource={data.top_commands}
                  columns={commandColumns}
                  scroll={{ x: 'max-content' }}
                  onRow={(record) => ({
                    onClick: () => applyCommand(record.command),
                    style: { cursor: 'pointer' },
                  })}
                  locale={{ emptyText: <Empty title={t('topEmpty')} /> }}
                />
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card
                title={
                  <span>
                    {t('recentTitle')}{' '}
                    <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
                      {t('recentSub', { recent: data.recent.length, matched: fmtNum(data.matched) })}
                    </Typography.Text>
                  </span>
                }
              >
                <Table<AuditEntry>
                  size="small"
                  pagination={false}
                  scroll={{ y: 440 }}
                  rowKey={(entry, index) => `${entry.ts}-${entry.command}-${index}`}
                  dataSource={data.recent}
                  columns={recentColumns}
                  rowClassName={(entry) => (entry.ok ? '' : 'row-fail')}
                  locale={{ emptyText: <Empty title={t('recentEmpty')} /> }}
                />
              </Card>
            </Col>
          </Row>
        </>
      )}
    </Flex>
  );
}
