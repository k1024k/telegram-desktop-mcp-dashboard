import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Flex,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Tag,
  Typography,
} from 'antd';
import { ChevronDown, ChevronUp, Play, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { mcpCall } from '../api';
import { paramDescription, toolDescription } from '../i18n/mcpContent';
import type { Chat, JsonSchema, McpCallResult, ToolDef } from '../types';
import { useApp } from '../state/AppContext';
import { fmtMs, formatAccount, tryPretty } from '../utils';
import { ChatPicker } from './ChatPicker';
import { useConfirm } from './Confirm';
import { useToast } from './Toast';
import { CopyButton, ToolBadges } from './ui';

export interface FieldOverride {
  label?: string;
  help?: string;
  placeholder?: string;
  options?: { value: string; label: string }[];
}

interface Props {
  tool: ToolDef;
  title: string;
  /** 卡片说明；不传时使用工具目录/中文工具描述 */
  hint?: string;
  chats?: Chat[];
  /** 不在卡片里显示、由外部上下文或固定值提供的参数 */
  hiddenKeys?: string[];
  /** 只显示这些参数（其余参数视为隐藏，仍可通过 preset 注入） */
  onlyKeys?: string[];
  /** 参数展示顺序（未列出的参数排在后面） */
  order?: string[];
  /** 参数级标签/说明/占位符/选项覆盖 */
  labels?: Record<string, FieldOverride>;
  /** 布尔参数用「是 / 否」代替 true / false */
  humanizeBoolean?: boolean;
  /** 外部上下文参数（如 chat / message_id）；值为 undefined / null / '' 时不会提交 */
  preset?: Record<string, any>;
  disabled?: boolean;
  disabledHint?: string;
  /** 把成功结果整理成可读摘要；返回 null / undefined 时回退到原始 JSON */
  renderResult?: (data: any) => ReactNode;
  /** 有摘要时默认折叠原始 JSON，可展开查看 */
  rawCollapsed?: boolean;
  /** 按当前表单值决定字段是否显示/提交（返回 false 时隐藏且不提交该字段） */
  visibleWhen?: Record<string, (values: Record<string, string>) => boolean>;
  /** 表单顶部的动态提示（例如参数互斥说明） */
  notice?: (values: Record<string, string>) => ReactNode;
  /** 在指定字段下方插入辅助控件（例如投票消息选择器） */
  fieldExtra?: Record<string, (values: Record<string, string>, setValue: (key: string, value: string) => void) => ReactNode>;
  onSuccess?: (data: any) => void;
}

const LONG_TEXT_KEYS = new Set([
  'text',
  'query',
  'about',
  'caption',
  'description',
  'message',
  'title',
  'question',
  'solution',
  'comment',
  'bio',
  'address',
  'name',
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

function isScalarArray(schema: JsonSchema): boolean {
  if (schemaType(schema) !== 'array' || !schema.items) return false;
  const itemType = schemaType(schema.items);
  return itemType === 'string' || itemType === 'integer' || itemType === 'number';
}

function isNumericArray(schema: JsonSchema): boolean {
  if (!schema.items) return false;
  const itemType = schemaType(schema.items);
  return itemType === 'integer' || itemType === 'number';
}

function formatDefault(value: any): string {
  return typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value);
}

function initialValues(tool: ToolDef, hidden: Set<string>): Record<string, string> {
  const init: Record<string, string> = {};
  const props = tool.inputSchema?.properties || {};
  for (const [key, schema] of Object.entries(props)) {
    if (hidden.has(key) || key === 'account_index') continue;
    const type = schemaType(schema);
    const def = schema.default;
    if (def === undefined || def === null) {
      init[key] = type === 'boolean' ? 'default' : '';
    } else if (type === 'boolean') {
      init[key] = def ? 'true' : 'false';
    } else if (isScalarArray(schema) && Array.isArray(def)) {
      init[key] = def.map((item) => String(item)).join('\n');
    } else if (type === 'array' || type === 'object') {
      init[key] = JSON.stringify(def, null, 2);
    } else {
      init[key] = String(def);
    }
  }
  return init;
}

function buildArgs(
  tool: ToolDef,
  values: Record<string, string>,
  hidden: Set<string>,
  preset: Record<string, any> | undefined,
  activeIndex: number | null,
): { args: Record<string, any>; missing: string[] } {
  const args: Record<string, any> = {};
  const props = tool.inputSchema?.properties || {};
  const required = tool.inputSchema?.required || [];
  const missing: string[] = [];
  for (const [key, schema] of Object.entries(props)) {
    if (hidden.has(key) || key === 'account_index') continue;
    const raw = values[key];
    const type = schemaType(schema);
    const trimmed = (raw ?? '').trim();
    const presetValue = preset?.[key];
    const hasPreset = presetValue !== undefined && presetValue !== null && presetValue !== '';
    if (hasPreset) continue;
    if (trimmed === '' || trimmed === 'default') {
      if (required.includes(key)) missing.push(key);
      continue;
    }
    if (type === 'boolean') {
      args[key] = trimmed === 'true';
    } else if (type === 'integer' || type === 'number') {
      const num = Number(trimmed);
      if (Number.isNaN(num)) throw new Error(`invalid number: ${key}`);
      args[key] = num;
    } else if (isScalarArray(schema)) {
      const items = trimmed
        .split(/\r?\n/)
        .map((item) => item.trim())
        .filter(Boolean);
      if (items.length === 0) {
        if (required.includes(key)) missing.push(key);
        continue;
      }
      if (isNumericArray(schema)) {
        const nums = items.map((item) => Number(item));
        if (nums.some((num) => Number.isNaN(num))) throw new Error(`invalid number list: ${key}`);
        args[key] = nums;
      } else {
        args[key] = items;
      }
    } else if (type === 'array' || type === 'object') {
      try {
        args[key] = JSON.parse(trimmed);
      } catch (error) {
        throw new Error(`invalid JSON: ${key} (${String(error)})`);
      }
    } else {
      args[key] = trimmed;
    }
  }
  if (preset) {
    for (const [key, value] of Object.entries(preset)) {
      if (value === undefined || value === null || value === '') continue;
      if (!(key in props)) continue;
      args[key] = value;
    }
  }
  const presetRequiredMissing = required.filter(
    (key) => !(key in args) && (hidden.has(key) || (preset && key in preset)),
  );
  missing.push(...presetRequiredMissing);
  if (
    activeIndex !== null &&
    tool.inputSchema?.properties?.account_index &&
    !required.includes('account_index') &&
    !('account_index' in args)
  ) {
    args.account_index = activeIndex;
  }
  return { args, missing: Array.from(new Set(missing)) };
}

export function ToolCard({
  tool,
  title,
  hint,
  chats = [],
  hiddenKeys,
  onlyKeys,
  order,
  labels,
  humanizeBoolean = false,
  preset,
  disabled = false,
  disabledHint,
  renderResult,
  rawCollapsed = false,
  visibleWhen,
  notice,
  fieldExtra,
  onSuccess,
}: Props) {
  const { t } = useTranslation(['extras', 'common']);
  const { activeIndex, accounts } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const hiddenKeySig = (hiddenKeys || []).join(',');
  const onlyKeySig = (onlyKeys || []).join(',');
  const props = useMemo(() => tool.inputSchema?.properties || {}, [tool]);
  const required = tool.inputSchema?.required || [];
  const hidden = useMemo(() => {
    const base = new Set([...(hiddenKeySig ? hiddenKeySig.split(',') : []), 'account_index']);
    if (onlyKeySig) {
      const keep = new Set(onlyKeySig.split(','));
      for (const key of Object.keys(props)) {
        if (!keep.has(key)) base.add(key);
      }
    }
    return base;
  }, [hiddenKeySig, onlyKeySig, props]);
  const visibleEntries = useMemo(() => {
    const entries = Object.entries(props).filter(([key]) => !hidden.has(key));
    if (!order || order.length === 0) return entries;
    const rank = new Map(order.map((key, index) => [key, index]));
    return entries.sort((a, b) => (rank.get(a[0]) ?? 999) - (rank.get(b[0]) ?? 999));
  }, [props, hidden, order]);
  const [values, setValues] = useState<Record<string, string>>(() => initialValues(tool, hidden));
  const dynamicHidden = useMemo(() => {
    if (!visibleWhen) return hidden;
    const next = new Set(hidden);
    for (const [key, predicate] of Object.entries(visibleWhen)) {
      if (!predicate(values)) next.add(key);
    }
    return next;
  }, [hidden, visibleWhen, values]);
  const shownEntries = useMemo(
    () => visibleEntries.filter(([key]) => !dynamicHidden.has(key)),
    [visibleEntries, dynamicHidden],
  );
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ res: McpCallResult; args: Record<string, any> } | null>(null);
  const [showRaw, setShowRaw] = useState(false);

  useEffect(() => {
    setValues(initialValues(tool, hidden));
    setResult(null);
    setShowRaw(false);
  }, [tool, hidden]);

  const readOnly = Boolean(tool.annotations?.readOnlyHint);
  const destructive = Boolean(tool.annotations?.destructiveHint);
  const description = hint || toolDescription(tool) || '';

  const setValue = (key: string, next: string) => setValues((prev) => ({ ...prev, [key]: next }));

  const reset = () => {
    setValues(initialValues(tool, hidden));
    setResult(null);
    setShowRaw(false);
  };

  const run = async () => {
    if (disabled || running) return;
    let args: Record<string, any>;
    let missing: string[];
    try {
      const built = buildArgs(tool, values, dynamicHidden, preset, activeIndex);
      args = built.args;
      missing = built.missing;
    } catch (error) {
      toast.warn(t('card.invalidArgs', { error: (error as Error).message }));
      return;
    }
    if (missing.length > 0) {
      toast.warn(t('card.requiredMissing', { fields: missing.join(', ') }));
      return;
    }
    if (!readOnly) {
      const targetIndex = typeof args.account_index === 'number' ? args.account_index : activeIndex;
      const ok = await confirm({
        title: t('card.confirmTitle', {
          kind: destructive ? t('card.kindDestructive') : t('card.kindWrite'),
          name: tool.name,
        }),
        message: t('card.confirmMessage', {
          account: formatAccount(accounts, targetIndex),
          name: tool.name,
          args: JSON.stringify(args, null, 2).slice(0, 700),
        }),
        confirmText: t('card.confirmOk'),
        danger: destructive,
      });
      if (!ok) return;
    }
    setRunning(true);
    setResult(null);
    setShowRaw(false);
    const res = await mcpCall(tool.name, args, 90);
    setRunning(false);
    setResult({ res, args });
    if (res.ok && !res.isError) {
      toast.ok(t('card.done', { name: tool.name, elapsed: fmtMs(res.elapsed_ms) }));
      onSuccess?.(res.structuredContent);
    } else {
      toast.error(t('card.failed', { name: tool.name, error: res.error || res.text || t('common:common.unknownError') }));
    }
  };

  const resultText = result
    ? result.res.structuredContent !== undefined && result.res.structuredContent !== null
      ? tryPretty(result.res.structuredContent)
      : result.res.text || result.res.error || ''
    : '';
  const resultOk = Boolean(result && result.res.ok && !result.res.isError);
  let summary: ReactNode = null;
  if (resultOk && result && renderResult && result.res.structuredContent !== undefined && result.res.structuredContent !== null) {
    try {
      summary = renderResult(result.res.structuredContent);
    } catch {
      summary = null;
    }
  }
  const hasSummary = summary !== null && summary !== undefined && summary !== false;
  const rawVisible = resultOk && (!hasSummary || !rawCollapsed || showRaw);
  const noticeNode = notice ? notice(values) : null;

  return (
    <Card
      size="small"
      className="tool-card"
      title={
        <Flex align="center" wrap gap={8}>
          <span style={{ fontWeight: 600 }}>{title}</span>
          <span className="mono" style={{ fontSize: 12, fontWeight: 400, color: 'var(--muted, #8ba0b6)' }}>
            {tool.name}
          </span>
        </Flex>
      }
      extra={<ToolBadges annotations={tool.annotations} />}
    >
      {description && (
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 10 }}>
          {description}
        </Typography.Paragraph>
      )}
      {disabled && disabledHint && (
        <Alert type="info" showIcon message={disabledHint} style={{ marginBottom: 10 }} />
      )}
      {noticeNode && <div style={{ marginBottom: 10 }}>{noticeNode}</div>}
      {shownEntries.length === 0 ? (
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          {t('card.noParams')}
        </Typography.Text>
      ) : (
        <Form layout="vertical" style={{ marginBottom: 4 }}>
          <Row gutter={[12, 0]}>
            {shownEntries.map(([key, schema]) => {
              const fieldCfg = labels?.[key];
              const type = schemaType(schema);
              const isRequired = required.includes(key);
              const value = values[key] ?? '';
              const fieldHint = fieldCfg?.help || paramDescription(tool.name, key, schema);
              const constraints: string[] = [];
              if (!fieldCfg) {
                if (schema.default !== undefined && schema.default !== null) {
                  constraints.push(t('card.defaultValue', { value: formatDefault(schema.default) }));
                }
                if (schema.minimum !== undefined && schema.maximum !== undefined) {
                  constraints.push(t('card.range', { min: schema.minimum, max: schema.maximum }));
                } else if (schema.minimum !== undefined) {
                  constraints.push(t('card.minValue', { min: schema.minimum }));
                } else if (schema.maximum !== undefined) {
                  constraints.push(t('card.maxValue', { max: schema.maximum }));
                }
                if (schema.enum && schema.enum.length > 0) {
                  constraints.push(t('card.enumValues', { list: schema.enum.map((item) => String(item)).join(' / ') }));
                }
              }
              const longText =
                type === 'string' &&
                !schema.enum &&
                !fieldCfg?.options &&
                (LONG_TEXT_KEYS.has(key) || fieldHint.length > 110 || /text|message|caption|about/i.test(key));
              const scalarList = isScalarArray(schema);
              const jsonLike = !scalarList && (type === 'array' || type === 'object');
              const full = longText || scalarList || jsonLike;
              const placeholder =
                fieldCfg?.placeholder ||
                (schema.default !== undefined && schema.default !== null ? formatDefault(schema.default) : '');
              let control;
              if (fieldCfg?.options && fieldCfg.options.length > 0) {
                control = isRequired ? (
                  <Select
                    value={value || undefined}
                    onChange={(next) => setValue(key, next)}
                    style={{ width: '100%' }}
                    placeholder={t('card.selectPlaceholder')}
                    options={fieldCfg.options}
                  />
                ) : (
                  <Select
                    value={value}
                    onChange={(next) => setValue(key, next)}
                    style={{ width: '100%' }}
                    options={[{ value: '', label: t('common:common.defaultOption') }, ...fieldCfg.options]}
                  />
                );
              } else if (schema.enum && type !== 'array' && !isRequired) {
                control = (
                  <Select
                    value={value}
                    onChange={(next) => setValue(key, next)}
                    style={{ width: '100%' }}
                    options={[
                      { value: '', label: t('common:common.defaultOption') },
                      ...schema.enum.map((option) => ({ value: String(option), label: String(option) })),
                    ]}
                  />
                );
              } else if (schema.enum && type !== 'array') {
                control = (
                  <Select
                    value={value || undefined}
                    onChange={(next) => setValue(key, next)}
                    style={{ width: '100%' }}
                    placeholder={t('card.selectPlaceholder')}
                    options={schema.enum.map((option) => ({ value: String(option), label: String(option) }))}
                  />
                );
              } else if (type === 'boolean') {
                control = (
                  <Select
                    value={value || 'default'}
                    onChange={(next) => setValue(key, next)}
                    style={{ width: '100%' }}
                    options={[
                      { value: 'default', label: t('common:common.defaultOption') },
                      { value: 'true', label: humanizeBoolean ? t('card.boolTrue') : 'true' },
                      { value: 'false', label: humanizeBoolean ? t('card.boolFalse') : 'false' },
                    ]}
                  />
                );
              } else if (type === 'integer' || type === 'number') {
                control = (
                  <InputNumber
                    value={value === '' ? null : Number(value)}
                    onChange={(next) => setValue(key, next === null || next === undefined ? '' : String(next))}
                    min={schema.minimum}
                    max={schema.maximum}
                    step={type === 'number' ? 0.01 : 1}
                    placeholder={placeholder}
                    style={{ width: '100%' }}
                  />
                );
              } else if (scalarList) {
                control = (
                  <Input.TextArea
                    rows={Math.min(4, Math.max(2, (schema.items?.type === 'string' ? 3 : 2)))}
                    value={value}
                    onChange={(event) => setValue(key, event.target.value)}
                    placeholder={t('card.listPlaceholder')}
                  />
                );
              } else if (jsonLike) {
                control = (
                  <Input.TextArea
                    rows={2}
                    className="mono"
                    value={value}
                    onChange={(event) => setValue(key, event.target.value)}
                    placeholder={type === 'array' ? t('card.arrayPlaceholder') : t('card.objectPlaceholder')}
                    spellCheck={false}
                  />
                );
              } else if (key === 'chat') {
                control = (
                  <ChatPicker
                    value={value}
                    onChange={(next) => setValue(key, next)}
                    chats={chats}
                    placeholder={placeholder || t('card.chatPlaceholder')}
                  />
                );
              } else if (longText) {
                control = (
                  <Input.TextArea
                    autoSize={{ minRows: 2, maxRows: 8 }}
                    value={value}
                    onChange={(event) => setValue(key, event.target.value)}
                    placeholder={placeholder}
                  />
                );
              } else {
                control = (
                  <Input
                    value={value}
                    onChange={(event) => setValue(key, event.target.value)}
                    placeholder={placeholder}
                  />
                );
              }
              return (
                <Col key={key} xs={24} md={full ? 24 : 12}>
                  <Form.Item
                    label={
                      <span>
                        {fieldCfg?.label ? (
                          <>
                            <span>{fieldCfg.label}</span>
                            <span
                              className="mono"
                              style={{ fontSize: 11, fontWeight: 400, color: 'var(--dim)', marginLeft: 5 }}
                            >
                              {key}
                            </span>
                          </>
                        ) : (
                          <span className="mono">{key}</span>
                        )}
                        {isRequired && <span style={{ color: 'var(--danger, #ff6b6b)', marginLeft: 4 }}>*</span>}
                      </span>
                    }
                    extra={
                      fieldHint || constraints.length > 0 ? (
                        <span>
                          {fieldHint}
                          {constraints.length > 0 && (
                            <span className="param-meta" style={{ marginLeft: 6 }}>
                              {constraints.join(' · ')}
                            </span>
                          )}
                        </span>
                      ) : undefined
                    }
                    style={{ marginBottom: 12 }}
                  >
                    {control}
                    {fieldExtra?.[key] && (
                      <div style={{ marginTop: 6 }}>{fieldExtra[key](values, setValue)}</div>
                    )}
                  </Form.Item>
                </Col>
              );
            })}
          </Row>
        </Form>
      )}
      <Flex align="center" wrap gap={10}>
        <Button
          type="primary"
          danger={destructive}
          icon={<Play size={14} />}
          loading={running}
          disabled={disabled}
          onClick={() => void run()}
        >
          {readOnly ? t('card.runReadonly') : t('card.runWrite')}
        </Button>
        <Button size="small" type="text" icon={<RotateCcw size={13} />} onClick={reset} disabled={running}>
          {t('card.reset')}
        </Button>
        {!readOnly && (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('card.writeHint')}
          </Typography.Text>
        )}
      </Flex>
      {result && (
        <div style={{ marginTop: 10 }}>
          <Flex align="center" wrap gap={8} style={{ marginBottom: 6 }}>
            <Tag color={resultOk ? 'green' : 'red'} style={{ marginInlineEnd: 0 }}>
              {resultOk ? t('card.resultOk') : t('card.resultFail')}
            </Tag>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('card.elapsed', { elapsed: fmtMs(result.res.elapsed_ms) })}
            </Typography.Text>
            <span style={{ flex: 1 }} />
            {resultOk && hasSummary && rawCollapsed && (
              <Button
                size="small"
                type="text"
                icon={showRaw ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                onClick={() => setShowRaw((prev) => !prev)}
              >
                {showRaw ? t('card.hideRaw') : t('card.showRaw')}
              </Button>
            )}
            <CopyButton text={resultText} />
          </Flex>
          {resultOk ? (
            <>
              {hasSummary && <div className="scenario-summary">{summary}</div>}
              {rawVisible && (
                <pre
                  className="code"
                  style={{ margin: hasSummary ? '8px 0 0' : 0, maxHeight: 280, overflow: 'auto' }}
                >
                  {resultText || t('common:common.emptyResult')}
                </pre>
              )}
            </>
          ) : (
            <Alert
              type="error"
              showIcon
              message={result.res.error || result.res.text || t('card.resultFail')}
            />
          )}
        </div>
      )}
    </Card>
  );
}
