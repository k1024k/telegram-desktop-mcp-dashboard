import i18n from './index';
import zhTools from './locales/zh-CN/mcpTools';
import zhParams from './locales/zh-CN/mcpParams';
import enParams from './locales/en-US/mcpParams';
import type { JsonSchema, PromptDef, ResourceDef, ResourceTemplateDef, ToolDef } from '../types';

function isZh(): boolean {
  return (i18n.language || 'zh-CN').toLowerCase().startsWith('zh');
}

export function toolDescription(tool: Pick<ToolDef, 'name' | 'description'>): string {
  if (isZh()) {
    const zh = zhTools.toolDesc[tool.name];
    if (zh) return zh;
  }
  return tool.description || '';
}

export function resourceDescription(item: ResourceDef): string {
  if (isZh()) {
    const zh = zhTools.resourceDesc[item.uri];
    if (zh) return zh;
  }
  return item.description || '';
}

export function templateDescription(item: ResourceTemplateDef): string {
  if (isZh()) {
    const zh = zhTools.templateDesc[item.uriTemplate];
    if (zh) return zh;
  }
  return item.description || '';
}

export function promptDescription(prompt: PromptDef): string {
  if (isZh()) {
    const zh = zhTools.promptDesc[prompt.name];
    if (zh) return zh;
  }
  return prompt.description || '';
}

export function promptArgDescription(promptName: string, argName: string, fallback?: string): string {
  if (isZh()) {
    const zh = zhTools.promptArgDesc[promptName]?.[argName];
    if (zh) return zh;
  }
  return fallback || '';
}

export function paramDescription(toolName: string, key: string, schema: JsonSchema): string {
  const text = (schema.description || '').trim();
  if (isZh()) {
    if (text && zhParams.byDescription[text]) return zhParams.byDescription[text];
    const byTool = zhParams.byTool[toolName]?.[key];
    if (byTool) return byTool;
    if (zhParams.byKey[key]) return zhParams.byKey[key];
    return text;
  }
  if (text) return text;
  return enParams.byTool[toolName]?.[key] || enParams.byKey[key] || '';
}
