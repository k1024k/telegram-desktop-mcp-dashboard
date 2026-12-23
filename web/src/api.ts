import i18n from './i18n';
import type {
  ArchiveData,
  AuditData,
  Catalog,
  ControlResult,
  HealthInfo,
  McpCallResult,
  OverviewData,
  PublicConfig,
  TelegramStartResult,
  WebhookData,
  WebhookDelivery,
  WebhookSavePayload,
} from './types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch (err) {
    return { ok: false, error: i18n.t('common:api.networkFailed', { error: String(err) }) } as unknown as T;
  }
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    return { ok: false, error: i18n.t('common:api.nonJson', { status: res.status }) } as unknown as T;
  }
}

export function apiGet<T>(path: string): Promise<T> {
  return request<T>(path);
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

/** 直接调用控制通道命令（POST /control 的代理） */
export function control<T = any>(command: string, args: Record<string, any> = {}, timeout?: number): Promise<ControlResult<T>> {
  return apiPost<ControlResult<T>>('/api/control', { command, args, timeout });
}

/** 通过 sidecar 调用 MCP 工具（支持组合工具、富文本解析、校验等完整能力） */
export function mcpCall<T = any>(name: string, args: Record<string, any> = {}, timeout?: number): Promise<McpCallResult<T>> {
  return apiPost<McpCallResult<T>>('/api/mcp/call', { name, arguments: args, timeout });
}

export interface McpUnwrapped<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

/** 统一解包 MCP 调用结果：成功时返回 structuredContent，失败时尽量给出可读错误文本 */
export function unwrapMcp<T = any>(res: McpCallResult<T> | null | undefined): McpUnwrapped<T> {
  if (!res || !res.ok || res.isError || res.structuredContent === undefined) {
    const structured: any = res?.structuredContent;
    const error =
      res?.error ||
      (typeof structured?.error === 'string' ? structured.error : '') ||
      res?.text ||
      i18n.t('common:common.unknownError');
    return { ok: false, error };
  }
  return { ok: true, data: res.structuredContent };
}

export function getConfig(): Promise<PublicConfig> {
  return apiGet<PublicConfig>('/api/config');
}

export function saveConfig(updates: Record<string, any>): Promise<PublicConfig> {
  return apiPost<PublicConfig>('/api/config', updates);
}

/** 用新进程启动 telegram-mcp 的 Telegram.exe（已在线时直接复用） */
export function startTelegram(): Promise<TelegramStartResult> {
  return apiPost<TelegramStartResult>('/api/telegram/start', {});
}

export function getHealth(): Promise<HealthInfo> {
  return apiGet<HealthInfo>('/api/health');
}

export function getOverview(): Promise<OverviewData> {
  return apiGet<OverviewData>('/api/overview');
}

export function getCatalog(refresh = false): Promise<Catalog> {
  return apiGet<Catalog>(`/api/tools${refresh ? '?refresh=1' : ''}`);
}

export function getAudit(params: { limit: number; command?: string; ok?: string; minutes?: number }): Promise<AuditData> {
  const search = new URLSearchParams();
  search.set('limit', String(params.limit));
  if (params.command) search.set('command', params.command);
  if (params.ok) search.set('ok', params.ok);
  if (params.minutes) search.set('minutes', String(params.minutes));
  return apiGet<AuditData>(`/api/audit?${search.toString()}`);
}

export function getArchive(params: {
  q?: string;
  chat?: string;
  accountIndex?: number | null;
  status?: string;
  limit?: number;
  offset?: number;
}): Promise<ArchiveData> {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.chat) search.set('chat', params.chat);
  if (params.accountIndex !== null && params.accountIndex !== undefined) search.set('account_index', String(params.accountIndex));
  if (params.status) search.set('status', params.status);
  search.set('limit', String(params.limit ?? 50));
  search.set('offset', String(params.offset ?? 0));
  return apiGet<ArchiveData>(`/api/archive?${search.toString()}`);
}

export function syncOfflineArchive(params?: {
  accountIndex?: number | null;
}): Promise<ControlResult<{ count?: number; scanned_chats?: number; matched_chats?: number }>> {
  return apiPost('/api/archive/sync', { account_index: params?.accountIndex ?? null });
}

/** 本地存档导出地址（浏览器直接下载 JSON 文件） */
export function archiveExportUrl(params: {
  q?: string;
  chat?: string;
  accountIndex?: number | null;
  status?: string;
}): string {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.chat) search.set('chat', params.chat);
  if (params.accountIndex !== null && params.accountIndex !== undefined) search.set('account_index', String(params.accountIndex));
  if (params.status) search.set('status', params.status);
  const query = search.toString();
  return `/api/archive/export${query ? `?${query}` : ''}`;
}

/** 审计日志 CSV 导出地址（沿用 /api/audit 的筛选参数） */
export function auditExportUrl(params: { command?: string; ok?: string; minutes?: number }): string {
  const search = new URLSearchParams();
  if (params.command) search.set('command', params.command);
  if (params.ok) search.set('ok', params.ok);
  if (params.minutes) search.set('minutes', String(params.minutes));
  const query = search.toString();
  return `/api/audit/export${query ? `?${query}` : ''}`;
}

/** 会话导出地址（format=md|json），浏览器直接下载附件 */
export function chatExportUrl(
  chat: string,
  format: 'md' | 'json',
  opts?: { accountIndex?: number | null; limit?: number },
): string {
  const search = new URLSearchParams();
  search.set('chat', chat);
  search.set('format', format);
  if (opts?.accountIndex !== null && opts?.accountIndex !== undefined) search.set('account_index', String(opts.accountIndex));
  if (opts?.limit) search.set('limit', String(opts.limit));
  return `/api/export/chat?${search.toString()}`;
}

export function getWebhook(limit = 50): Promise<WebhookData> {
  return apiGet<WebhookData>(`/api/webhook?limit=${limit}`);
}

export function saveWebhookConfig(payload: WebhookSavePayload): Promise<WebhookData> {
  return apiPost('/api/webhook/config', payload);
}

export function testWebhook(text?: string): Promise<{ ok: boolean; delivery?: WebhookDelivery; error?: string }> {
  return apiPost('/api/webhook/test', { text: text ?? '' });
}

export function clearWebhookDeliveries(): Promise<{ ok: boolean; error?: string }> {
  return apiPost('/api/webhook/clear', {});
}

export function getArchiveChats(): Promise<{ ok: boolean; chats?: import('./types').ArchiveChatSummary[]; total?: number; error?: string }> {
  return apiGet('/api/archive/chats');
}

export function deleteArchiveChat(params: {
  chat: string;
  accountIndex?: number | null;
}): Promise<{ ok: boolean; removed?: number; remaining?: number; error?: string }> {
  return apiPost('/api/archive/delete', {
    chat: params.chat,
    account_index: params.accountIndex ?? null,
  });
}

export function readResource(uri: string): Promise<{ ok: boolean; uri?: string; result?: any; error?: string }> {
  return apiGet(`/api/mcp/resource?uri=${encodeURIComponent(uri)}`);
}

export function getPrompt(name: string, args: Record<string, any>): Promise<{ ok: boolean; name?: string; result?: any; error?: string }> {
  return apiPost('/api/mcp/prompt', { name, arguments: args });
}

/** 会话头像地址：后端本地缓存 + 控制通道动态拉取，失败时前端回退到首字母占位 */
export function avatarUrl(
  chatId: string,
  opts?: { accountIndex?: number | null; version?: string | number; refresh?: boolean },
): string {
  const search = new URLSearchParams();
  search.set('chat_id', chatId);
  if (opts?.accountIndex !== null && opts?.accountIndex !== undefined) search.set('account_index', String(opts.accountIndex));
  if (opts?.version !== undefined && opts?.version !== '') search.set('v', String(opts.version));
  if (opts?.refresh) search.set('refresh', '1');
  return `/api/avatar?${search.toString()}`;
}

/** 用户头像相册照片地址：后端经控制通道 download_user_photo 下载并缓存到本地 avatars/photos/ */
export function userPhotoUrl(
  photoId: string,
  opts?: { accountIndex?: number | null; user?: string; refresh?: boolean },
): string {
  const search = new URLSearchParams();
  search.set('photo_id', photoId);
  if (opts?.accountIndex !== null && opts?.accountIndex !== undefined) search.set('account_index', String(opts.accountIndex));
  if (opts?.user) search.set('user', opts.user);
  if (opts?.refresh) search.set('refresh', '1');
  return `/api/user-photo?${search.toString()}`;
}

/** 会话媒体缩略图地址：后端经控制通道 download_media 下载并缓存到本地 avatars/media/ */
export function mediaThumbUrl(
  chat: string,
  messageId: number,
  opts?: { accountIndex?: number | null; refresh?: boolean },
): string {
  const search = new URLSearchParams();
  search.set('chat', chat);
  search.set('message_id', String(messageId));
  if (opts?.accountIndex !== null && opts?.accountIndex !== undefined) search.set('account_index', String(opts.accountIndex));
  if (opts?.refresh) search.set('refresh', '1');
  return `/api/media-thumb?${search.toString()}`;
}

/** 会话媒体文件地址：download=1 时以附件形式让浏览器保存 */
export function mediaFileUrl(
  chat: string,
  messageId: number,
  opts?: { accountIndex?: number | null; refresh?: boolean; download?: boolean },
): string {
  const search = new URLSearchParams();
  search.set('chat', chat);
  search.set('message_id', String(messageId));
  if (opts?.accountIndex !== null && opts?.accountIndex !== undefined) search.set('account_index', String(opts.accountIndex));
  if (opts?.refresh) search.set('refresh', '1');
  if (opts?.download) search.set('download', '1');
  return `/api/media-file?${search.toString()}`;
}

/** 故事媒体地址：后端经控制通道 download_story_media 下载并缓存到本地 avatars/stories/ */
export function storyMediaUrl(
  chat: string,
  storyId: number,
  opts?: { accountIndex?: number | null; refresh?: boolean; download?: boolean },
): string {
  const search = new URLSearchParams();
  search.set('chat', chat);
  search.set('story_id', String(storyId));
  if (opts?.accountIndex !== null && opts?.accountIndex !== undefined) search.set('account_index', String(opts.accountIndex));
  if (opts?.refresh) search.set('refresh', '1');
  if (opts?.download) search.set('download', '1');
  return `/api/story-media?${search.toString()}`;
}

/** 贴纸 / Emoji 预览地址：后端经控制通道 download_sticker 下载并缓存到本地 avatars/stickers/ */
export function stickerMediaUrl(
  documentId: string,
  opts?: { accountIndex?: number | null; thumb?: boolean; refresh?: boolean; download?: boolean },
): string {
  const search = new URLSearchParams();
  search.set('document_id', documentId);
  if (opts?.thumb) search.set('thumb', '1');
  if (opts?.accountIndex !== null && opts?.accountIndex !== undefined) search.set('account_index', String(opts.accountIndex));
  if (opts?.refresh) search.set('refresh', '1');
  if (opts?.download) search.set('download', '1');
  return `/api/sticker-media?${search.toString()}`;
}
