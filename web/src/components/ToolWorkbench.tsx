import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Collapse,
  Flex,
  Form,
  Input,
  InputNumber,
  List,
  Row,
  Select,
  Space,
  Tag,
  Typography,
} from 'antd';
import type { TFunction } from 'i18next';
import { Play, Search, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { mcpCall } from '../api';
import { paramDescription, toolDescription } from '../i18n/mcpContent';
import type { JsonSchema, McpCallResult, ToolDef } from '../types';
import { useApp } from '../state/AppContext';
import { fmtMs, formatAccount, tryPretty } from '../utils';
import { useConfirm } from './Confirm';
import { useToast } from './Toast';
import { CopyButton, Empty, ToolBadges } from './ui';

interface Props {
  tools: ToolDef[];
  activeIndex: number | null;
  /** 来自深链 / 快捷命令面板的预选工具名 */
  presetTool?: string | null;
  /** 每次导航都会变化的 nonce（location.key），用于重复选中同一工具 */
  presetNonce?: string;
}

const LONG_TEXT_KEYS = new Set([
  'text',
  'query',
  'about',
  'caption',
  'description',
  'message',
  'title',
  'first_name',
  'last_name',
  'solution',
  'question',
  'comment',
  'bio',
]);

function schemaType(schema: JsonSchema): string {
  if (Array.isArray(schema.type)) {
    return schema.type.includes('string') ? 'string' : schema.type[0] || 'string';
  }
  if (schema.type) return schema.type;
  if (schema.enum) return 'string';
  if (schema.properties) return 'object';
  if (schema.items) return 'array';
  return 'string';
}

function schemaTypeLabel(schema: JsonSchema): string {
  if (Array.isArray(schema.type)) return schema.type.join(' | ');
  return schemaType(schema);
}

function sampleValue(schema: JsonSchema, key: string, activeIndex: number | null): any {
  if (key === 'account_index' && activeIndex !== null) return activeIndex;
  if (schema.default !== undefined && schema.default !== null) return schema.default;
  if (schema.enum && schema.enum.length > 0) return schema.enum[0];
  const type = schemaType(schema);
  if (type === 'integer' || type === 'number') return schema.minimum ?? 0;
  if (type === 'boolean') return false;
  if (type === 'array') return [];
  if (type === 'object') return {};
  return '';
}

function buildRawTemplate(tool: ToolDef, activeIndex: number | null): Record<string, any> {
  const tpl: Record<string, any> = {};
  const schema = tool.inputSchema;
  const props = schema?.properties || {};
  const required = schema?.required || [];
  for (const [key, propSchema] of Object.entries(props)) {
    const hasDefault = propSchema.default !== undefined && propSchema.default !== null;
    const autoAccount = key === 'account_index' && activeIndex !== null;
    if (!required.includes(key) && !hasDefault && !autoAccount) continue;
    tpl[key] = sampleValue(propSchema, key, activeIndex);
  }
  return tpl;
}

function buildArgs(
  tool: ToolDef,
  values: Record<string, string>,
  rawMode: boolean,
  rawJson: string,
  activeIndex: number | null,
  t: TFunction,
): Record<string, any> {
  let args: Record<string, any> = {};
  if (rawMode) {
    let parsed: any;
    try {
      parsed = JSON.parse(rawJson.trim() || '{}');
    } catch (error) {
      throw new Error(t('workbench.parseFailed', { error: String(error) }));
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(t('workbench.mustBeObject'));
    }
    args = parsed;
  } else {
    const props = tool.inputSchema?.properties || {};
    for (const [key, schema] of Object.entries(props)) {
      const raw = values[key];
      if (raw === undefined) continue;
      const trimmed = raw.trim();
      if (trimmed === '' || trimmed === 'default') continue;
      const type = schemaType(schema);
      if (type === 'boolean') {
        args[key] = trimmed === 'true';
      } else if (type === 'integer' || type === 'number') {
        const num = Number(trimmed);
        if (Number.isNaN(num)) throw new Error(t('workbench.needNumber', { key }));
        args[key] = num;
      } else if (type === 'array' || type === 'object') {
        try {
          args[key] = JSON.parse(trimmed);
        } catch (error) {
          throw new Error(t('workbench.needJson', { key, error: String(error) }));
        }
      } else {
        const types = Array.isArray(schema.type) ? schema.type : [schema.type];
        if (
          !types.includes('string') &&
          (types.includes('integer') || types.includes('number')) &&
          !Number.isNaN(Number(trimmed))
        ) {
          args[key] = Number(trimmed);
        } else {
          args[key] = raw;
        }
      }
    }
  }
  const required = tool.inputSchema?.required || [];
  if (
    activeIndex !== null &&
    tool.inputSchema?.properties?.account_index &&
    !required.includes('account_index') &&
    !('account_index' in args)
  ) {
    args.account_index = activeIndex;
  }
  return args;
}

function initialValues(tool: ToolDef): Record<string, string> {
  const init: Record<string, string> = {};
  const props = tool.inputSchema?.properties || {};
  for (const [key, schema] of Object.entries(props)) {
    const type = schemaType(schema);
    const def = schema.default;
    if (def === undefined || def === null) {
      init[key] = type === 'boolean' ? 'default' : '';
    } else if (type === 'boolean') {
      init[key] = def ? 'true' : 'false';
    } else if (type === 'array' || type === 'object') {
      init[key] = JSON.stringify(def);
    } else {
      init[key] = String(def);
    }
  }
  return init;
}

export function ToolWorkbench({ tools, activeIndex, presetTool, presetNonce }: Props) {
  const { t } = useTranslation(['tools', 'common']);
  const { accounts } = useApp();
  const toast = useToast();
  const confirm = useConfirm();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'readonly' | 'write' | 'destructive'>('all');
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [rawMode, setRawMode] = useState(false);
  const [rawJson, setRawJson] = useState('{}');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ res: McpCallResult; args: Record<string, any> } | null>(null);

  const filterOptions = useMemo(
    () => [
      { value: 'all', label: t('filters.all') },
      { value: 'readonly', label: t('filters.readonly') },
      { value: 'write', label: t('filters.write') },
      { value: 'destructive', label: t('filters.destructive') },
    ],
    [t],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tools.filter((tool) => {
      const ann = tool.annotations || {};
      if (filter === 'readonly' && !ann.readOnlyHint) return false;
      if (filter === 'write' && ann.readOnlyHint) return false;
      if (filter === 'destructive' && !ann.destructiveHint) return false;
      if (!q) return true;
      return tool.name.toLowerCase().includes(q) || (tool.description || '').toLowerCase().includes(q);
    });
  }, [tools, query, filter]);

  const selected = useMemo(() => tools.find((tool) => tool.name === selectedName) || null, [tools, selectedName]);

  const selectTool = (tool: ToolDef) => {
    setSelectedName(tool.name);
    setResult(null);
    setRawMode(false);
    setRawJson('{}');
    setValues(initialValues(tool));
  };

  const lastPresetRef = useRef<string | null>(null);
  useEffect(() => {
    if (!presetTool) return;
    const key = `${presetTool}|${presetNonce || ''}`;
    if (lastPresetRef.current === key) return;
    const tool = tools.find((item) => item.name === presetTool);
    if (!tool) return;
    lastPresetRef.current = key;
    setQuery('');
    setFilter('all');
    selectTool(tool);
    // selectTool 每次渲染都会重新创建，这里只关心预选工具或导航 nonce 的变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetTool, presetNonce, tools]);

  const toggleRawMode = (checked: boolean) => {
    if (checked && selected) {
      let fromForm: Record<string, any> = {};
      try {
        fromForm = buildArgs(selected, values, false, '{}', activeIndex, t);
      } catch {
        fromForm = {};
      }
      const meaningful = Object.keys(fromForm).filter((key) => key !== 'account_index');
      const tpl = buildRawTemplate(selected, activeIndex);
      if (meaningful.length === 0 && Object.keys(tpl).length > 0) {
        setRawJson(JSON.stringify(tpl, null, 2));
      } else {
        setRawJson(JSON.stringify(fromForm, null, 2));
      }
    }
    setRawMode(checked);
  };

  const fillRawTemplate = () => {
    if (!selected) return;
    setRawJson(JSON.stringify(buildRawTemplate(selected, activeIndex), null, 2));
    toast.ok(t('workbench.templateFilled'));
  };

  const run = async () => {
    if (!selected || running) return;
    let args: Record<string, any>;
    try {
      args = buildArgs(selected, values, rawMode, rawJson, activeIndex, t);
    } catch (error) {
      toast.error((error as Error).message);
      return;
    }
    const ann = selected.annotations || {};
    if (!ann.readOnlyHint) {
      const targetIndex = typeof args.account_index === 'number' ? args.account_index : activeIndex;
      const ok = await confirm({
        title: t('workbench.confirmTitle', {
          kind: ann.destructiveHint ? t('workbench.confirmKindDestructive') : t('workbench.confirmKindWrite'),
          name: selected.name,
        }),
        message: t('workbench.confirmMessage', {
          account: formatAccount(accounts, targetIndex),
          args: JSON.stringify(args, null, 2).slice(0, 700),
        }),
        confirmText: t('workbench.confirmOk'),
        danger: Boolean(ann.destructiveHint),
      });
      if (!ok) return;
    }
    setRunning(true);
    setResult(null);
    const res = await mcpCall(selected.name, args, 90);
    setRunning(false);
    setResult({ res, args });
    if (res.ok) {
      toast.ok(t('workbench.runOk', { name: selected.name, elapsed: fmtMs(res.elapsed_ms) }));
    } else {
      toast.error(
        t('workbench.runFail', {
          name: selected.name,
          error: res.error || t('common:common.unknownError'),
        }),
      );
    }
  };

  const props = selected?.inputSchema?.properties || {};
  const required = selected?.inputSchema?.required || [];
  const propEntries = Object.entries(props);

  const formatDefault = (value: any): string =>
    typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value);

  const paramConstraints = (schema: JsonSchema): string[] => {
    const parts: string[] = [];
    if (schema.default !== undefined && schema.default !== null) {
      parts.push(t('workbench.defaultValue', { value: formatDefault(schema.default) }));
    }
    if (schema.minimum !== undefined && schema.maximum !== undefined) {
      parts.push(t('workbench.range', { min: schema.minimum, max: schema.maximum }));
    } else if (schema.minimum !== undefined) {
      parts.push(t('workbench.minValue', { min: schema.minimum }));
    } else if (schema.maximum !== undefined) {
      parts.push(t('workbench.maxValue', { max: schema.maximum }));
    }
    if (schema.enum && schema.enum.length > 0) {
      parts.push(t('workbench.enumValues', { list: schema.enum.map((value) => String(value)).join(' / ') }));
    }
    return parts;
  };

  const resultText = result
    ? result.res.structuredContent !== undefined && result.res.structuredContent !== null
      ? tryPretty(result.res.structuredContent)
      : result.res.text || result.res.error || ''
    : '';

  return (
    <div className="tools-layout">
      <Card
        className="tool-list-pane"
        styles={{ body: { padding: 0, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } }}
      >
        <div className="tool-list-head">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('workbench.searchPlaceholder', { n: tools.length })}
            prefix={<Search size={14} />}
            allowClear
          />
          <Flex align="center" gap={8} justify="space-between">
            <Select
              value={filter}
              onChange={(value) => setFilter(value as typeof filter)}
              options={filterOptions}
              style={{ flex: 1 }}
            />
            <Typography.Text type="secondary" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
              {t('workbench.count', { n: filtered.length })}
            </Typography.Text>
          </Flex>
        </div>
        <div className="tool-list">
          {filtered.length === 0 && <Empty title={t('workbench.empty')} />}
          <List
            split={false}
            dataSource={filtered}
            renderItem={(tool) => {
              const ann = tool.annotations || {};
              return (
                <List.Item
                  className={`tool-row${selectedName === tool.name ? ' active' : ''}`}
                  onClick={() => selectTool(tool)}
                >
                  <div className="tool-row-name">{tool.name}</div>
                  <div className="tool-row-desc">{toolDescription(tool) || t('common:common.noDescription')}</div>
                  <Flex gap={4} wrap>
                    {ann.readOnlyHint ? (
                      <Tag color="green" style={{ marginInlineEnd: 0 }}>
                        {t('common:badges.readOnly')}
                      </Tag>
                    ) : (
                      <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                        {t('common:badges.write')}
                      </Tag>
                    )}
                    {ann.destructiveHint && (
                      <Tag color="red" style={{ marginInlineEnd: 0 }}>
                        {t('common:badges.destructive')}
                      </Tag>
                    )}
                  </Flex>
                </List.Item>
              );
            }}
          />
        </div>
      </Card>

      <Card
        className="tool-detail-pane"
        styles={{ body: { padding: 0, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } }}
      >
        {!selected ? (
          <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
            <Empty title={t('workbench.selectTitle')} hint={t('workbench.selectHint')} />
          </div>
        ) : (
          <div className="tool-detail">
            <Flex align="center" wrap gap={8}>
              <Typography.Title level={4} className="mono" style={{ margin: 0, wordBreak: 'break-all' }}>
                {selected.name}
              </Typography.Title>
              <ToolBadges annotations={selected.annotations} />
              <span className="spacer" />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {t('workbench.currentAccount', { account: formatAccount(accounts, activeIndex) })}
              </Typography.Text>
            </Flex>
            <Typography.Paragraph type="secondary" style={{ fontSize: 13.5, margin: '8px 0 14px', whiteSpace: 'pre-wrap' }}>
              {toolDescription(selected) || t('common:common.noDescription')}
            </Typography.Paragraph>

            <Flex justify="space-between" align="center" wrap gap={8}>
              <Typography.Text strong style={{ fontSize: 13.5 }}>
                {t('workbench.params')}
                {propEntries.length > 0 && (
                  <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12, marginLeft: 8 }}>
                    {t('workbench.fieldCount', { n: propEntries.length })}
                  </Typography.Text>
                )}
              </Typography.Text>
              <Checkbox checked={rawMode} onChange={(event) => toggleRawMode(event.target.checked)}>
                {t('workbench.useRawJson')}
              </Checkbox>
            </Flex>

            {rawMode ? (
              <div style={{ marginTop: 8 }}>
                <Flex justify="space-between" align="center" wrap gap={8}>
                  <Typography.Text type="secondary" style={{ fontSize: 12, flex: 1, minWidth: 200 }}>
                    {t('workbench.rawHint')}
                  </Typography.Text>
                  <Button size="small" icon={<Sparkles size={13} />} onClick={fillRawTemplate}>
                    {t('workbench.fillTemplate')}
                  </Button>
                </Flex>
                <Input.TextArea
                  rows={8}
                  className="mono"
                  style={{ marginTop: 6 }}
                  value={rawJson}
                  onChange={(event) => setRawJson(event.target.value)}
                  spellCheck={false}
                />
                {propEntries.length > 0 ? (
                  <div className="param-docs">
                    <Typography.Text strong style={{ fontSize: 12.5 }}>
                      {t('workbench.paramDocs')}
                    </Typography.Text>
                    <div className="param-doc-list">
                      {propEntries.map(([key, schema]) => {
                        const description = paramDescription(selected.name, key, schema);
                        const constraints = paramConstraints(schema);
                        const isRequired = required.includes(key);
                        return (
                          <div key={key} className="param-doc">
                            <Flex align="center" wrap gap={6}>
                              <span className="mono param-doc-name">{key}</span>
                              <span className="dim param-doc-type">{schemaTypeLabel(schema)}</span>
                              <Tag
                                color={isRequired ? 'red' : 'default'}
                                style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '16px', padding: '0 5px' }}
                              >
                                {isRequired ? t('workbench.required') : t('workbench.optional')}
                              </Tag>
                              {constraints.length > 0 && (
                                <span className="dim param-doc-meta">{constraints.join(' · ')}</span>
                              )}
                            </Flex>
                            <div className="param-doc-desc">{description || t('common:common.noDescription')}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 6 }}>
                    {t('workbench.noParams')}
                  </Typography.Text>
                )}
              </div>
            ) : propEntries.length === 0 ? (
              <Typography.Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 8 }}>
                {t('workbench.noParams')}
              </Typography.Text>
            ) : (
              <Form layout="vertical" style={{ marginTop: 8 }}>
                <Row gutter={[12, 0]}>
                  {propEntries.map(([key, schema]) => {
                    const type = schemaType(schema);
                    const label = schemaTypeLabel(schema);
                    const isRequired = required.includes(key);
                    const value = values[key] ?? '';
                    const hint = paramDescription(selected.name, key, schema);
                    const metaParts = [
                      isRequired ? t('workbench.required') : t('workbench.optional'),
                      ...paramConstraints(schema),
                    ];
                    const longText =
                      type === 'string' &&
                      !schema.enum &&
                      (LONG_TEXT_KEYS.has(key) || hint.length > 110 || /text|message|content/i.test(key));
                    const full = longText || type === 'array' || type === 'object';
                    const setValue = (next: string) => setValues((prev) => ({ ...prev, [key]: next }));
                    const placeholder = schema.default !== undefined ? String(schema.default) : '';
                    return (
                      <Col key={key} xs={24} md={full ? 24 : 12}>
                        <Form.Item
                          label={
                            <span>
                              <span className="mono">{key}</span>
                              <span className="dim" style={{ marginLeft: 6, fontSize: 11.5 }}>
                                {label}
                              </span>
                            </span>
                          }
                          required={isRequired}
                          extra={
                            <span>
                              {hint && <span>{hint}</span>}
                              <span className="param-meta">{metaParts.join(' · ')}</span>
                            </span>
                          }
                          style={{ marginBottom: 12 }}
                        >
                          {schema.enum && type !== 'array' ? (
                            <Select
                              value={value}
                              onChange={(next) => setValue(next)}
                              style={{ width: '100%' }}
                              options={[
                                { value: '', label: t('common:common.defaultOption') },
                                ...schema.enum.map((option) => ({ value: String(option), label: String(option) })),
                              ]}
                            />
                          ) : type === 'boolean' ? (
                            <Select
                              value={value || 'default'}
                              onChange={(next) => setValue(next)}
                              style={{ width: '100%' }}
                              options={[
                                { value: 'default', label: t('common:common.defaultOption') },
                                { value: 'true', label: 'true' },
                                { value: 'false', label: 'false' },
                              ]}
                            />
                          ) : type === 'integer' || type === 'number' ? (
                            <InputNumber
                              value={value === '' ? null : Number(value)}
                              onChange={(next) => setValue(next === null || next === undefined ? '' : String(next))}
                              step={type === 'number' ? 0.01 : 1}
                              placeholder={placeholder}
                              style={{ width: '100%' }}
                            />
                          ) : type === 'array' || type === 'object' ? (
                            <Input.TextArea
                              rows={2}
                              className="mono"
                              value={value}
                              onChange={(event) => setValue(event.target.value)}
                              placeholder={
                                type === 'array'
                                  ? t('workbench.arrayPlaceholder')
                                  : t('workbench.objectPlaceholder')
                              }
                              spellCheck={false}
                            />
                          ) : longText ? (
                            <Input.TextArea
                              autoSize={{ minRows: 3, maxRows: 10 }}
                              value={value}
                              onChange={(event) => setValue(event.target.value)}
                              placeholder={placeholder}
                            />
                          ) : (
                            <Input
                              value={value}
                              onChange={(event) => setValue(event.target.value)}
                              placeholder={placeholder}
                            />
                          )}
                        </Form.Item>
                      </Col>
                    );
                  })}
                </Row>
              </Form>
            )}

            <Flex align="center" wrap gap={12} style={{ marginTop: 16 }}>
              <Button type="primary" icon={<Play size={14} />} loading={running} onClick={() => void run()}>
                {selected.annotations?.readOnlyHint ? t('workbench.runReadonly') : t('workbench.runWrite')}
              </Button>
              {selected.annotations?.readOnlyHint === false && (
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('workbench.writeHint')}
                </Typography.Text>
              )}
            </Flex>

            {result && (
              <Card
                size="small"
                className="result-panel"
                style={{ marginTop: 14 }}
                title={
                  <Space wrap size={8}>
                    <Tag color={result.res.ok ? 'green' : 'red'} style={{ marginInlineEnd: 0 }}>
                      {result.res.ok ? t('workbench.resultOk') : t('workbench.resultFail')}
                    </Tag>
                    <Typography.Text type="secondary">
                      {t('workbench.elapsed', { elapsed: fmtMs(result.res.elapsed_ms) })}
                    </Typography.Text>
                    {result.res.name && <span className="mono muted">{result.res.name}</span>}
                  </Space>
                }
                extra={<CopyButton text={resultText} />}
              >
                {result.res.ok ? (
                  <pre className="code" style={{ margin: 0 }}>
                    {resultText || t('common:common.emptyResult')}
                  </pre>
                ) : (
                  <Alert
                    type="error"
                    showIcon
                    message={result.res.error || result.res.text || t('workbench.runFailedDefault')}
                  />
                )}
                <Collapse
                  ghost
                  size="small"
                  style={{ marginTop: 8 }}
                  items={[
                    {
                      key: 'args',
                      label: (
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {t('workbench.viewArgs')}
                        </Typography.Text>
                      ),
                      children: <pre className="code">{JSON.stringify(result.args, null, 2)}</pre>,
                    },
                  ]}
                />
              </Card>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
