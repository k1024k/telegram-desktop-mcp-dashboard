import { useState, type ReactNode } from 'react';
import { Alert, Button, Card, Col, Flex, Input, List, Row, Tag, Typography } from 'antd';
import { BookOpen, Play } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { readResource } from '../api';
import { resourceDescription, templateDescription } from '../i18n/mcpContent';
import type { ResourceDef, ResourceTemplateDef } from '../types';
import { tryPretty } from '../utils';
import { CopyButton, Empty } from './ui';

interface Props {
  resources: ResourceDef[];
  templates: ResourceTemplateDef[];
  activeIndex: number | null;
}

interface ReadResult {
  uri: string;
  ok: boolean;
  payload: any;
}

function SubText({ children }: { children: ReactNode }) {
  return (
    <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5 }}>
      {children}
    </Typography.Text>
  );
}

export function ResourceBrowser({ resources, templates, activeIndex }: Props) {
  const { t, i18n } = useTranslation(['tools', 'common']);
  const [uriInput, setUriInput] = useState('telegram://accounts');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ReadResult | null>(null);

  const read = async (uri?: string) => {
    const target = (uri ?? uriInput).trim();
    if (!target) return;
    setUriInput(target);
    setLoading(true);
    const res = await readResource(target);
    setLoading(false);
    setResult({ uri: target, ok: res.ok !== false && !res.error, payload: res });
  };

  const fillTemplate = (template: string) => {
    const filled = template
      .replace('{account_index}', String(activeIndex ?? 0))
      .replace('{since_id}', '0');
    setUriInput(filled);
  };

  const contents: any[] = Array.isArray(result?.payload?.result?.contents) ? result!.payload.result.contents : [];
  const rawText = result ? tryPretty(result.payload) : '';
  const sep = i18n.language.startsWith('zh') ? '、' : ', ';

  return (
    <Flex vertical gap={14}>
      <Card
        title={
          <span>
            {t('resources.title')} <SubText>resources/read</SubText>
          </span>
        }
      >
        <Flex gap={8} wrap>
          <Input
            value={uriInput}
            onChange={(event) => setUriInput(event.target.value)}
            onPressEnter={() => void read()}
            placeholder={t('resources.placeholder')}
            className="mono"
            style={{ flex: 1, minWidth: 240 }}
          />
          <Button type="primary" icon={<BookOpen size={14} />} loading={loading} onClick={() => void read()}>
            {t('resources.read')}
          </Button>
        </Flex>
        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 8 }}>
          {t('resources.staticHint')}
          {templates.length === 0 ? t('resources.templatesEmpty') : templates.map((item) => item.uriTemplate).join(sep)}
        </Typography.Text>
      </Card>

      <Row gutter={[14, 14]}>
        <Col xs={24} lg={12}>
          <Card
            title={
              <span>
                {t('resources.staticTitle')} <SubText>{t('resources.count', { n: resources.length })}</SubText>
              </span>
            }
          >
            {resources.length === 0 ? (
              <Empty title={t('resources.noStatic')} />
            ) : (
              <List
                split={false}
                dataSource={resources}
                renderItem={(item) => (
                  <List.Item className="resource-row">
                    <Flex justify="space-between" align="flex-start" gap={10} style={{ width: '100%' }}>
                      <div style={{ minWidth: 0 }}>
                        <div className="resource-uri">{item.uri}</div>
                        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12.5, marginTop: 3 }}>
                          {item.name ? `${item.name} · ` : ''}
                          {resourceDescription(item) || t('common:common.noDescription')}
                        </Typography.Text>
                      </div>
                      <Button size="small" icon={<Play size={12} />} disabled={loading} onClick={() => void read(item.uri)}>
                        {t('resources.readBtn')}
                      </Button>
                    </Flex>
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
                {t('resources.templatesTitle')} <SubText>{t('resources.count', { n: templates.length })}</SubText>
              </span>
            }
          >
            {templates.length === 0 ? (
              <Empty title={t('resources.noTemplates')} />
            ) : (
              <List
                split={false}
                dataSource={templates}
                renderItem={(item) => (
                  <List.Item className="resource-row">
                    <Flex justify="space-between" align="flex-start" gap={10} style={{ width: '100%' }}>
                      <div style={{ minWidth: 0 }}>
                        <div className="resource-uri">{item.uriTemplate}</div>
                        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12.5, marginTop: 3 }}>
                          {item.name ? `${item.name} · ` : ''}
                          {templateDescription(item) || t('common:common.noDescription')}
                        </Typography.Text>
                      </div>
                      <Button size="small" onClick={() => fillTemplate(item.uriTemplate)}>
                        {t('resources.fillUri')}
                      </Button>
                    </Flex>
                  </List.Item>
                )}
              />
            )}
          </Card>
        </Col>
      </Row>

      {result && (
        <Card
          title={
            <Flex align="center" wrap gap={8}>
              <Tag color={result.ok ? 'green' : 'red'} style={{ marginInlineEnd: 0 }}>
                {result.ok ? t('resources.ok') : t('resources.fail')}
              </Tag>
              <span className="mono">{result.uri}</span>
            </Flex>
          }
          extra={<CopyButton text={rawText} />}
        >
          {!result.ok ? (
            <Alert type="error" showIcon message={result.payload?.error || t('resources.fail')} />
          ) : contents.length > 0 ? (
            contents.map((content, index) => {
              const text = typeof content?.text === 'string' ? content.text : '';
              const pretty = String(content?.mimeType || '').includes('json') ? tryPretty(text) : text;
              return (
                <div key={`${content?.uri || index}`} style={{ marginBottom: 10 }}>
                  <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 4 }}>
                    {content?.uri || result.uri} {content?.mimeType ? `· ${content.mimeType}` : ''}
                  </Typography.Text>
                  <pre className="code">{pretty}</pre>
                </div>
              );
            })
          ) : (
            <pre className="code">{rawText}</pre>
          )}
        </Card>
      )}
    </Flex>
  );
}
