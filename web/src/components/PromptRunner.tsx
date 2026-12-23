import { useState, type ReactNode } from 'react';
import { Alert, Button, Card, Col, Collapse, Flex, Form, Input, List, Row, Tag, Typography } from 'antd';
import { Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getPrompt } from '../api';
import { promptArgDescription, promptDescription } from '../i18n/mcpContent';
import type { PromptDef } from '../types';
import { tryPretty } from '../utils';
import { CopyButton, Empty } from './ui';

interface Props {
  prompts: PromptDef[];
}

const NUMERIC_ARGS = new Set(['account_index', 'limit', 'message_id', 'since_id']);

function SubText({ children }: { children: ReactNode }) {
  return (
    <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
      {children}
    </Typography.Text>
  );
}

export function PromptRunner({ prompts }: Props) {
  const { t, i18n } = useTranslation(['tools', 'common']);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ name: string; res: any } | null>(null);

  const selected = prompts.find((item) => item.name === selectedName) || null;
  const sep = i18n.language.startsWith('zh') ? '、' : ', ';

  const selectPrompt = (prompt: PromptDef) => {
    setSelectedName(prompt.name);
    setResult(null);
    const init: Record<string, string> = {};
    (prompt.arguments || []).forEach((arg) => {
      init[arg.name] = '';
    });
    setValues(init);
  };

  const run = async () => {
    if (!selected || loading) return;
    const args: Record<string, any> = {};
    for (const [key, value] of Object.entries(values)) {
      const trimmed = value.trim();
      if (trimmed === '') continue;
      if (NUMERIC_ARGS.has(key) && /^-?\d+$/.test(trimmed)) args[key] = Number(trimmed);
      else args[key] = trimmed;
    }
    setLoading(true);
    const res = await getPrompt(selected.name, args);
    setLoading(false);
    setResult({ name: selected.name, res });
  };

  const messages: any[] = Array.isArray(result?.res?.result?.messages) ? result!.res.result.messages : [];
  const rawText = result ? tryPretty(result.res) : '';

  return (
    <Flex vertical gap={14}>
      <Row gutter={[14, 14]}>
        <Col xs={24} lg={12}>
          <Card
            title={
              <span>
                {t('prompts.title')} <SubText>{t('prompts.count', { n: prompts.length })}</SubText>
              </span>
            }
          >
            {prompts.length === 0 ? (
              <Empty title={t('prompts.empty')} />
            ) : (
              <List
                split={false}
                dataSource={prompts}
                renderItem={(prompt) => (
                  <List.Item
                    className={`prompt-row${selectedName === prompt.name ? ' active' : ''}`}
                    onClick={() => selectPrompt(prompt)}
                  >
                    <div style={{ width: '100%' }}>
                      <Flex justify="space-between" align="center" gap={8}>
                        <strong className="mono">{prompt.name}</strong>
                        {selectedName === prompt.name && (
                          <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                            {t('prompts.selected')}
                          </Tag>
                        )}
                      </Flex>
                      <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12.5, marginTop: 3 }}>
                        {promptDescription(prompt) || t('common:common.noDescription')}
                      </Typography.Text>
                      {prompt.arguments && prompt.arguments.length > 0 && (
                        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 5 }}>
                          {t('prompts.args', {
                            list: prompt.arguments.map((arg) => `${arg.name}${arg.required ? '*' : ''}`).join(sep),
                          })}
                        </Typography.Text>
                      )}
                    </div>
                  </List.Item>
                )}
              />
            )}
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card
            title={
              <span>
                {t('prompts.renderTitle')} <SubText>prompts/get</SubText>
              </span>
            }
          >
            {!selected ? (
              <Empty title={t('prompts.selectTitle')} hint={t('prompts.selectHint')} />
            ) : (
              <>
                <div className="mono" style={{ fontWeight: 650, marginBottom: 6 }}>
                  {selected.name}
                </div>
                <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12.5, marginBottom: 12 }}>
                  {promptDescription(selected)}
                </Typography.Text>
                {(selected.arguments || []).length === 0 ? (
                  <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                    {t('prompts.noArgs')}
                  </Typography.Text>
                ) : (
                  <Form layout="vertical" style={{ marginTop: 4 }}>
                    {(selected.arguments || []).map((arg) => (
                      <Form.Item
                        key={arg.name}
                        label={<span className="mono">{arg.name}</span>}
                        required={arg.required}
                        extra={promptArgDescription(selected.name, arg.name, arg.description) || undefined}
                        style={{ marginBottom: 12 }}
                      >
                        <Input
                          value={values[arg.name] ?? ''}
                          onChange={(event) => setValues((prev) => ({ ...prev, [arg.name]: event.target.value }))}
                          placeholder={promptArgDescription(selected.name, arg.name, arg.description)}
                        />
                      </Form.Item>
                    ))}
                  </Form>
                )}
                <Flex gap={8} style={{ marginTop: 16 }}>
                  <Button type="primary" icon={<Play size={14} />} loading={loading} onClick={() => void run()}>
                    {t('prompts.generate')}
                  </Button>
                </Flex>
              </>
            )}
          </Card>
        </Col>
      </Row>

      {result && (
        <Card
          title={
            <span>
              {t('prompts.resultTitle')}{' '}
              <SubText>
                <span className="mono">{result.name}</span>
              </SubText>
            </span>
          }
          extra={<CopyButton text={rawText} />}
        >
          {result.res?.ok === false || result.res?.error ? (
            <Alert type="error" showIcon message={result.res?.error || t('prompts.renderFailed')} />
          ) : messages.length > 0 ? (
            <>
              {messages.map((message, index) => (
                <Card
                  key={index}
                  size="small"
                  style={{ marginBottom: 10 }}
                  title={
                    <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                      {message.role || 'message'}
                    </Tag>
                  }
                >
                  <div className="result-text">
                    {typeof message.content?.text === 'string' ? message.content.text : JSON.stringify(message.content, null, 2)}
                  </div>
                </Card>
              ))}
              <Collapse
                ghost
                size="small"
                style={{ marginTop: 4 }}
                items={[
                  {
                    key: 'raw',
                    label: (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        {t('common:common.rawJson')}
                      </Typography.Text>
                    ),
                    children: <pre className="code">{rawText}</pre>,
                  },
                ]}
              />
            </>
          ) : (
            <pre className="code">{rawText}</pre>
          )}
        </Card>
      )}
    </Flex>
  );
}
