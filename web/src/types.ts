// 与 Go 后端 / Telegram 控制通道 / sidecar 对应的类型定义

export interface Account {
  index: number;
  active: boolean;
  logged_in: boolean;
  user_id?: string;
  name?: string;
  username?: string;
}

export interface ChatLastMessage {
  date?: number;
  out?: boolean;
  from?: string;
  text?: string;
  has_media?: boolean;
}

export interface Chat {
  chat_id: string;
  type: string;
  title: string;
  username?: string;
  unread?: number;
  last_message?: ChatLastMessage;
}

export interface BotMenuCommand {
  command: string;
  description?: string;
  ephemeral?: boolean;
}

export interface BotMenuButtonInfo {
  chat_id?: string;
  title?: string;
  username?: string;
  type?: string;
  text?: string;
  url?: string;
  commands?: BotMenuCommand[];
  count?: number;
  refresh_error?: string;
}

export interface BotInfo {
  chat_id?: string;
  user_id?: string;
  title?: string;
  name?: string;
  username?: string;
  verified?: boolean;
  premium?: boolean;
  bot?: boolean;
  about?: string;
  description?: string;
  commands?: BotMenuCommand[];
  count?: number;
  menu_button?: { type?: string; text?: string; url?: string };
  privacy_policy_url?: string;
  has_preview_medias?: boolean;
  description_photo_id?: string;
  description_document_id?: string;
  lang_code?: string;
  bots_info_error?: string;
}

export interface MessageButton {
  text: string;
  type: string;
  data?: string;
  url?: string;
  button_id?: string;
  forward_text?: string;
}

export interface MessageReplyMarkup {
  inline?: boolean;
  rows: MessageButton[][];
}

export interface BotButtonAnswer {
  text?: string;
  url?: string;
  alert?: boolean;
  cache_time?: number;
}

export interface ClickBotButtonResult {
  clicked?: boolean;
  chat_id?: string;
  message_id?: number;
  row?: number;
  column?: number;
  with_password?: boolean;
  button?: { text?: string; type?: string; data?: string };
  answer?: BotButtonAnswer;
}

export interface ReplyThread {
  chat_id?: string;
  message_id?: number;
  channel_post?: boolean;
  discussion_chat_id?: string;
  discussion_root_id?: number;
  messages?: Message[];
  count?: number;
  total?: number;
  limit?: number;
}

export interface ChatSound {
  type?: string;
  title?: string;
  data?: string;
  id?: string | number;
}

export interface ChatNotifySettings {
  chat_id?: string;
  muted?: boolean;
  mute_until?: number;
  muted_forever?: boolean;
  show_previews?: boolean;
  silent?: boolean;
  sound?: ChatSound;
  stories_muted?: boolean;
  stories_hide_sender?: boolean;
  stories_sound?: ChatSound;
}

export interface Message {
  message_id: number;
  date: number;
  out: boolean;
  from_id?: string;
  from_name?: string;
  from_username?: string;
  is_service?: boolean;
  has_media?: boolean;
  text?: string;
  grouped_id?: string;
  reply_markup?: MessageReplyMarkup;
  // 本地存档补回的已删除消息
  archived?: boolean;
  deleted_at?: number;
  // search_global_messages 附加字段
  chat_id?: string;
  chat_title?: string;
  chat_type?: string;
  chat_username?: string;
}

export interface Reaction {
  emoji?: string;
  custom_emoji_id?: string;
  count: number;
  my?: boolean;
}

export interface DraftInfo {
  chat_id?: string;
  title?: string;
  has_draft?: boolean;
  draft?: {
    chat_id?: string;
    source?: string;
    text?: string;
    date?: number;
    reply_to_id?: number;
  };
}

export interface ChatMember {
  user_id: string;
  peer_id?: string;
  type: string;
  name?: string;
  username?: string;
  rank?: string;
  since?: number;
  by_id?: string;
  subscription_until_date?: number;
  admin_rights?: string[];
  restrictions?: string[];
  until_date?: number;
  admin?: boolean;
}

export interface InviteLink {
  link: string;
  admin_id?: string;
  date?: number;
  start_date?: number;
  expire_date?: number;
  usage_limit?: number;
  usage?: number;
  requested?: number;
  subscription_expired?: boolean;
  title?: string;
  request_needed?: boolean;
  permanent?: boolean;
  revoked?: boolean;
}

export interface JoinRequest {
  user_id: string;
  name?: string;
  username?: string;
  date?: number;
  requested?: boolean;
  via_filter_link?: boolean;
  about?: string;
  approved_by?: string;
}

export interface AdminLogEvent {
  event_id: number;
  date: number;
  user_id?: string;
  user_name?: string;
  user_username?: string;
  action?: { type?: string; [key: string]: any };
}

export interface BlockedUser {
  chat_id: string;
  user_id?: string;
  type?: string;
  title?: string;
  username?: string;
  date?: number;
}

export interface ChatFolder {
  folder_id: number;
  title?: string;
  icon_emoji?: string;
  color_index?: number;
  is_default?: boolean;
  chatlist?: boolean;
  has_my_links?: boolean;
  chosen_chats_only?: boolean;
  static_title?: boolean;
  rules?: string[];
  pinned_count?: number;
  always_count?: number;
  never_count?: number;
}

export interface ArchiveChatSummary {
  account_index: number;
  chat_id: string;
  chat_title?: string;
  chat_type?: string;
  chat_username?: string;
  count: number;
  deleted: number;
  kept: number;
  last_date: number;
}

export interface ControlResult<T = any> {
  ok: boolean;
  result?: T;
  error?: string;
  http_status?: number;
  duration_ms?: number;
}

export interface McpCallResult<T = any> {
  ok: boolean;
  name?: string;
  isError?: boolean;
  structuredContent?: T;
  text?: string;
  content?: any[];
  error?: string;
  elapsed_ms?: number;
}

export interface HealthInfo {
  ok: boolean;
  service?: string;
  version?: string;
  url?: string;
  latency_ms?: number;
  error?: string;
}

export interface PublicConfig {
  ok?: boolean;
  error?: string;
  version: string;
  control_url: string;
  control_url_configured: string;
  control_port: number;
  token_set: boolean;
  token_source: string;
  port_file: string;
  port_file_configured: string;
  workdir: string;
  workdir_configured: string;
  audit_file: string;
  audit_exists: boolean;
  project_dir: string;
  sidecar_script: string;
  sidecar_script_configured: string;
  sidecar_script_exists: boolean;
  sidecar_python: string;
  sidecar_python_configured: string;
  sidecar_python_exists: boolean;
  telegram_exe: string;
  telegram_exe_configured: string;
  telegram_exe_exists: boolean;
  telegram_exe_discovered: string;
  telegram_args: string;
  telegram_args_configured: string;
  telegram_workdir: string;
  telegram_command: string;
  config_warning: string;
  config_backup_file: string;
  host: string;
  port: number;
  config_file: string;
  config_file_exists: boolean;
  env: Record<string, boolean>;
}

export interface TelegramStartResult {
  ok: boolean;
  error?: string;
  launched?: boolean;
  already_running?: boolean;
  healthy?: boolean;
  pid?: number;
  exe?: string;
  args?: string[];
  workdir?: string;
  control_url?: string;
  waited_ms?: number;
  message?: string;
}

export interface ToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface JsonSchema {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  enum?: any[];
  default?: any;
  minimum?: number;
  maximum?: number;
  description?: string;
  items?: JsonSchema;
  additionalProperties?: any;
}

export interface ToolDef {
  name: string;
  description?: string;
  inputSchema?: JsonSchema;
  outputSchema?: any;
  annotations?: ToolAnnotations;
}

export interface ResourceDef {
  uri: string;
  name?: string;
  description?: string;
  mimeType?: string;
}

export interface ResourceTemplateDef {
  uriTemplate: string;
  name?: string;
  description?: string;
  mimeType?: string;
}

export interface PromptArgumentDef {
  name: string;
  description?: string;
  required?: boolean;
}

export interface PromptDef {
  name: string;
  description?: string;
  arguments?: PromptArgumentDef[];
}

export interface Catalog {
  ok: boolean;
  server: { name?: string; version?: string };
  protocol?: string;
  instructions?: string;
  tools: ToolDef[];
  resources: ResourceDef[];
  resource_templates: ResourceTemplateDef[];
  prompts: PromptDef[];
  fetched_at: number;
  error?: string;
}

export interface EventItem {
  event_id: number;
  type: string;
  epoch?: string;
  account_index?: number;
  chat_id?: string;
  chat_type?: string;
  chat_title?: string;
  chat_username?: string;
  out?: boolean;
  message?: Message;
  message_id?: number;
  reactions?: { emoji?: string; custom_emoji_id?: string; count: number; my?: boolean }[];
  read_till?: number;
  poll?: { question?: string; total_voters?: number; closed?: boolean; [k: string]: any };
  has_pinned?: boolean;
  title?: string;
  username?: string;
  members_count?: number;
  members_count_known?: boolean;
  user_id?: string;
  user_name?: string;
  rank?: string;
  kind?: string;
  [key: string]: any;
}

export interface EventCursor {
  head_event_id: number;
  oldest_event_id?: number;
  epoch?: string;
  buffered_count?: number;
  dropped_count?: number;
}

export interface AuditEntry {
  ts: number;
  command: string;
  ok: boolean;
  duration_ms: number;
}

export interface AuditSummary {
  total: number;
  ok: number;
  fail: number;
  success_rate: number;
  avg_ms: number;
  p50_ms: number;
  p95_ms: number;
  max_ms: number;
}

export interface AuditTopCommand {
  command: string;
  count: number;
  ok: number;
  fail: number;
  avg_ms: number;
  max_ms: number;
  ok_rate: number;
}

export interface AuditTimelineBucket {
  t: number;
  total: number;
  fail: number;
}

export interface AuditData {
  ok: boolean;
  path: string;
  exists: boolean;
  file_size: number;
  total_lines: number;
  matched: number;
  summary: AuditSummary;
  top_commands: AuditTopCommand[];
  timeline: AuditTimelineBucket[];
  recent: AuditEntry[];
  generated_at: number;
  error?: string;
}

export interface ArchivedMessage {
  account_index: number;
  chat_id: string;
  chat_title?: string;
  chat_type?: string;
  chat_username?: string;
  message_id: number;
  date: number;
  out: boolean;
  from_id?: string;
  from_name?: string;
  from_username?: string;
  is_service?: boolean;
  has_media?: boolean;
  text?: string;
  grouped_id?: string;
  deleted: boolean;
  deleted_at?: number;
  updated_at: number;
  source?: string;
  event_id?: number;
}

export interface ArchiveCollectorStatus {
  running: boolean;
  connected: boolean;
  since_id: number;
  epoch?: string;
  last_event_id?: number;
  last_event_at?: number;
  last_poll_at?: number;
  last_error?: string;
  events_processed: number;
  messages_applied: number;
  dropped_count: number;
  data_dir?: string;
}

export interface ArchiveData {
  ok: boolean;
  error?: string;
  messages: ArchivedMessage[];
  matched: number;
  total: number;
  deleted: number;
  kept: number;
  size_bytes: number;
  path: string;
  limit: number;
  offset: number;
  collector: ArchiveCollectorStatus;
  generated_at: number;
}

export interface OverviewData {
  ok: boolean;
  generated_at: number;
  health: HealthInfo;
  status: ControlResult<{
    app?: string;
    version?: string;
    passcode_locked?: boolean;
    started?: boolean;
    accounts_count?: number;
    active_account_index?: number;
    active_account?: { user_id?: string; name?: string; username?: string };
  }>;
  accounts: ControlResult<{ started?: boolean; accounts?: Account[] }>;
  unread: McpCallResult<{ chats?: Chat[]; total?: number; has_more?: boolean }>;
  cursor: ControlResult<EventCursor>;
  events: ControlResult<{ events?: EventItem[]; count?: number }> | null;
  audit: AuditData;
  archive?: OverviewArchiveStats | null;
}

export interface PrivacyUserRef {
  user_id?: string;
  name?: string;
  username?: string;
}

export type PrivacyOption = 'everyone' | 'contacts' | 'close_friends' | 'nobody';

export interface PrivacyRule {
  option: PrivacyOption;
  allow_users?: PrivacyUserRef[];
  exclude_users?: PrivacyUserRef[];
  allow_premiums?: boolean;
  allow_miniapps?: boolean;
  exclude_miniapps?: boolean;
}

export interface SelfProfile {
  user_id?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  username?: string;
  phone?: string;
  about?: string;
  birthday?: { day: number; month: number; year?: number };
  is_self?: boolean;
  is_contact?: boolean;
  bot?: boolean;
  verified?: boolean;
  premium?: boolean;
  online?: boolean;
  online_till?: number;
  status?: string;
  updated?: boolean;
  cleared?: boolean;
  not_modified?: boolean;
}

export interface UserPhoto {
  photo_id: string;
  date?: number;
  dc_id?: number;
  sizes?: { type?: string; width?: number; height?: number; size?: number }[];
}

// ---- 登录与账号管理 ----

export interface LoginUser {
  user_id?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  username?: string;
}

export interface LoginSuccess {
  status: 'success';
  method?: string;
  user_id?: string;
  user_name?: string;
  user_username?: string;
  user?: LoginUser;
  duplicate?: boolean;
  account_index?: number;
}

export interface QrLoginPending {
  status: 'pending';
  account_index?: number;
  token?: string;
  qr_link?: string;
  expires_at?: number;
  expires_in?: number;
}

export interface LoginPasswordNeeded {
  status: 'password_needed';
  method?: string;
  account_index?: number;
  has_password?: boolean;
  hint?: string;
  password_state_error?: string;
}

export interface PasskeyLoginOptions {
  status: 'options_ready' | 'waiting_for_authenticator';
  method?: string;
  account_index?: number;
  challenge?: string;
  rp_id?: string;
  timeout?: number;
  user_verification?: string;
  allow_credentials?: { id?: string; type?: string }[];
}

export interface PhoneLoginCodeSent {
  status: 'code_sent';
  method?: string;
  account_index?: number;
  phone?: string;
  code_type?: string;
  code_length?: number;
  next_type?: string;
  timeout?: number;
  email_pattern?: string;
  fragment_url?: string;
}

export interface TdataImportResult {
  tdata_path?: string;
  data_name?: string;
  accounts_found?: number;
  imported?: {
    source_index?: number;
    account_index?: number;
    user_id?: string;
    main_dc_id?: number;
    keys?: number;
    environment?: string;
    verified?: boolean;
    verification?: any;
  }[];
  skipped?: { source_index?: number; reason?: string; existing_account_index?: number; user_id?: string }[];
  failed?: { source_index?: number; error?: string }[];
  imported_count?: number;
}

export interface PasskeyItem {
  id: string;
  name?: string;
  date?: number;
  software_emoji_id?: string;
  last_usage_date?: number;
}

export interface ActiveSession {
  hash: string;
  current?: boolean;
  device_model?: string;
  platform?: string;
  system_version?: string;
  api_id?: number;
  app_name?: string;
  app_version?: string;
  date_created?: number;
  date_active?: number;
  ip?: string;
  country?: string;
  region?: string;
  official_app?: boolean;
  password_pending?: boolean;
  calls_disabled?: boolean;
}

export interface PasswordState {
  has_password?: boolean;
  hint?: string;
  has_recovery?: boolean;
  has_secure_values?: boolean;
  login_email_pattern?: string;
  unconfirmed_pattern?: string;
  pending_reset_date?: number;
  outdated_client?: boolean;
}

// ---- 故事（Stories） ----

export interface StoryBrief {
  story_id: number;
  date?: number;
  expires?: number;
  video_stream?: boolean;
}

export interface StorySource {
  chat_id: string;
  type?: string;
  title?: string;
  username?: string;
  last_date?: number;
  count?: number;
  unread_count?: number;
  premium?: boolean;
  has_video_stream?: boolean;
  hidden?: boolean;
  read_till?: number;
  stories?: StoryBrief[];
  stories_count?: number;
}

export interface StoryMedia {
  type?: string;
  photo_id?: string;
  document_id?: string;
  file_name?: string;
  size?: number;
  mime?: string;
  width?: number;
  height?: number;
  duration_ms?: number;
}

export interface StoryInfo {
  chat_id: string;
  story_id: number;
  peer_type?: string;
  title?: string;
  username?: string;
  date?: number;
  expires?: number;
  expired?: boolean;
  mine?: boolean;
  out?: boolean;
  in_profile?: boolean;
  pinned_to_top?: boolean;
  forbids_forward?: boolean;
  edited?: boolean;
  privacy?: string;
  caption?: string;
  views?: number;
  forwards?: number;
  reactions?: number;
  repost?: {
    modified?: boolean;
    source_chat_id?: string;
    source_title?: string;
    source_name?: string;
    source_story_id?: number;
  };
  album_ids?: number[];
  media?: StoryMedia;
}

export interface StoryViewItem {
  kind?: string;
  peer_id?: string;
  type?: string;
  name?: string;
  username?: string;
  date?: number;
  blocked?: boolean;
  blocked_my_stories_from?: boolean;
  emoji?: string;
  custom_emoji_id?: string;
}

export interface StoryViewsResult {
  chat_id?: string;
  story_id?: number;
  views_count?: number;
  forwards_count?: number;
  reactions_count?: number;
  total?: number;
  views?: StoryViewItem[];
  count?: number;
  next_offset?: number;
}

export interface StoryReactionsResult {
  chat_id?: string;
  story_id?: number;
  reactions?: StoryViewItem[];
  count?: number;
  total?: number;
  next_offset?: number;
}

// ---- 总览数据看板 ----

export interface OverviewTrendBucket {
  t: number;
  total: number;
  out: number;
  in: number;
}

export interface OverviewEventTypeCount {
  type: string;
  count: number;
}

export interface OverviewTopChat {
  chat_id: string;
  chat_title?: string;
  chat_type?: string;
  count: number;
  deleted: number;
}

export interface OverviewArchiveStats {
  total: number;
  deleted: number;
  kept: number;
  size_bytes: number;
  path: string;
  trend: OverviewTrendBucket[];
  event_types: OverviewEventTypeCount[];
  top_chats: OverviewTopChat[];
  collector: ArchiveCollectorStatus;
}

// ---- Webhook 面板 ----

export interface WebhookConfigState {
  url: string;
  url_set: boolean;
  token_set: boolean;
  secret_set: boolean;
  events: string[];
  enabled: boolean;
  env: Record<string, boolean>;
  source: Record<string, string>;
  env_override: Record<string, boolean>;
  file_url: string;
  file_token_set: boolean;
  file_secret_set: boolean;
  file_events: string[];
}

export interface WebhookSavePayload {
  url: string;
  token?: string;
  secret?: string;
  events: string;
  clear_token?: boolean;
  clear_secret?: boolean;
}

export interface WebhookDaemonStatus {
  running: boolean;
  connected: boolean;
  cursor: number;
  epoch?: string;
  started_at?: number;
  last_poll_at?: number;
  last_delivery_at?: number;
  last_error?: string;
  delivered: number;
  failed: number;
  events_forwarded: number;
}

export interface WebhookDelivery {
  id: number;
  ts: number;
  kind: string;
  ok: boolean;
  status_code?: number;
  attempts: number;
  duration_ms: number;
  event_count?: number;
  event_types?: string[];
  filtered_out?: number;
  next_event_id?: number;
  error?: string;
}

export interface WebhookData {
  ok: boolean;
  error?: string;
  config: WebhookConfigState;
  daemon: WebhookDaemonStatus;
  deliveries: WebhookDelivery[];
  deliveries_total: number;
  file?: string;
  generated_at: number;
}

// ---- 批量操作 ----

export interface BulkMemberResultItem {
  user: string;
  user_id?: string | null;
  name?: string | null;
  username?: string | null;
  ok: boolean;
  error?: string;
  dry_run?: boolean;
  [key: string]: any;
}

export interface BulkSummary {
  chat?: string;
  dry_run?: boolean;
  selected?: number;
  processed?: number;
  succeeded?: number;
  failed?: number;
  results?: BulkMemberResultItem[];
  skipped?: any[];
  paused?: boolean;
  flood_wait_seconds?: number;
  remaining?: string[];
  restrictions?: string[];
  until_date?: number;
  [key: string]: any;
}

export interface BulkDeleteMessagesResult {
  chat?: string;
  requested?: number;
  deleted?: number[];
  deleted_count?: number;
  failed?: { message_id: number; error?: string }[];
  failed_count?: number;
  revoked?: boolean;
  [key: string]: any;
}

export interface BulkForwardResult {
  source_message_ids?: number[];
  message_ids?: number[];
  forwarded_message_ids?: number[];
  count?: number;
  queued?: boolean;
  [key: string]: any;
}
