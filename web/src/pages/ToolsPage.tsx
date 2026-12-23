import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Flex, Space, Tabs, Tag, Typography } from 'antd';
import { BookOpen, FileText, RefreshCw, Wrench } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getCatalog } from '../api';
import { PromptRunner } from '../components/PromptRunner';
import { ResourceBrowser } from '../components/ResourceBrowser';
import { useToast } from '../components/Toast';
import { ToolWorkbench } from '../components/ToolWorkbench';
import { LoadingBox } from '../components/ui';
import { useApp } from '../state/AppContext';
import type { Catalog } from '../types';

type TabKey = 'tools' | 'resources' | 'prompts';

export function ToolsPage() {
  const { t } = useTranslation(['tools', 'common']);
  const { activeIndex, reloadKey } = useApp();
  const toast = useToast();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const toolParam = searchParams.get('tool') || '';
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<TabKey>('tools');

  useEffect(() => {
    if (toolParam) setTab('tools');
  }, [toolParam, location.key]);

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setRefreshing(true);
      else setLoading(true);
      const res = await getCatalog(refresh);
      if (refresh) setRefreshing(false);
      else setLoading(false);
      if (res.ok === false || res.error) {
        setError(res.error || t('page.loadFailed'));
        return;
      }
      setError('');
      setCatalog(res);
      if (refresh) toast.ok(t('page.refreshed', { n: res.tools?.length ?? 0 }));
    },
    [toast, t],
  );

  useEffect(() => {
    void load(false);
  }, [load, reloadKey]);

  if (loading && !catalog) return <LoadingBox text={t('page.loading')} />;
  if (error && !catalog) {
    return (
      <Flex vertical gap={14}>
        <Alert type="error" showIcon message={t('page.loadFailedWith', { error })} />
        <div>
          <Button icon={<RefreshCw size={14} />} onClick={() => void load(false)}>
            {t('page.retry')}
          </Button>
        </div>
      </Flex>
    );
  }
  if (!catalog) return null;

  const tabLabel = (icon: ReactNode, text: string) => (
    <span>
      {icon}
      {text}
    </span>
  );

  return (
    <Flex vertical gap={14}>
      <Card>
        <Flex justify="space-between" align="center" wrap gap={10}>
          <Flex align="center" wrap gap={10}>
            <Tag color="blue" style={{ marginInlineEnd: 0 }}>
              {catalog.server?.name || 'telegram-mcp'}
            </Tag>
            <Typography.Text type="secondary">v{catalog.server?.version || '?'}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t('page.protocol', { protocol: catalog.protocol || '—' })}
            </Typography.Text>
          </Flex>
          <Space wrap size={6}>
            <Tag style={{ marginInlineEnd: 0 }}>{t('page.tagTools', { n: catalog.tools.length })}</Tag>
            <Tag style={{ marginInlineEnd: 0 }}>{t('page.tagResources', { n: catalog.resources.length })}</Tag>
            <Tag style={{ marginInlineEnd: 0 }}>{t('page.tagTemplates', { n: catalog.resource_templates.length })}</Tag>
            <Tag style={{ marginInlineEnd: 0 }}>{t('page.tagPrompts', { n: catalog.prompts.length })}</Tag>
            <Button size="small" icon={<RefreshCw size={14} />} loading={refreshing} onClick={() => void load(true)}>
              {t('page.refreshCatalog')}
            </Button>
          </Space>
        </Flex>
        {error && (
          <div style={{ marginTop: 8 }}>
            <Alert type="error" showIcon message={error} />
          </div>
        )}
      </Card>

      <Tabs
        activeKey={tab}
        onChange={(key) => setTab(key as TabKey)}
        items={[
          {
            key: 'tools',
            label: tabLabel(
              <Wrench size={15} style={{ verticalAlign: -2, marginRight: 6 }} />,
              t('page.tabTools', { n: catalog.tools.length }),
            ),
            children:
              tab === 'tools' ? (
                <ToolWorkbench
                  tools={catalog.tools}
                  activeIndex={activeIndex}
                  presetTool={toolParam || null}
                  presetNonce={location.key}
                />
              ) : null,
          },
          {
            key: 'resources',
            label: tabLabel(
              <BookOpen size={15} style={{ verticalAlign: -2, marginRight: 6 }} />,
              t('page.tabResources', { n: catalog.resources.length + catalog.resource_templates.length }),
            ),
            children:
              tab === 'resources' ? (
                <ResourceBrowser resources={catalog.resources} templates={catalog.resource_templates} activeIndex={activeIndex} />
              ) : null,
          },
          {
            key: 'prompts',
            label: tabLabel(
              <FileText size={15} style={{ verticalAlign: -2, marginRight: 6 }} />,
              t('page.tabPrompts', { n: catalog.prompts.length }),
            ),
            children: tab === 'prompts' ? <PromptRunner prompts={catalog.prompts} /> : null,
          },
        ]}
      />
    </Flex>
  );
}
