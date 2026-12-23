// Fallback descriptions for parameters that have no description in the MCP inputSchema.

const byKey: Record<string, string> = {
  "limit": "Maximum number of results to return (default and range vary by tool; see the hints below).",
  "reply_to_id": "Message id to reply to; 0 means no reply.",
  "offset": "Pagination offset: skip the first N results.",
  "before_id": "Pagination cursor: only return messages older than this message id; 0 starts from the newest.",
  "offset_date": "Pagination cursor: only return entries older than this Unix timestamp (seconds); 0 means no limit.",
  "delay_ms": "Delay in milliseconds between requests (to avoid rate limits).",
  "stickers_per_set": "Maximum number of stickers to return per sticker set.",
  "limit_per_chat": "Maximum number of messages to process per chat.",
  "max_chats": "Maximum number of chats to process.",
  "offset_id": "Pagination cursor: start the next page after this message id; 0 starts from the beginning.",
  "offset_rate": "Pagination cursor: next_rate from the previous call.",
  "offset_topic": "Pagination cursor: topic offset from the previous call.",
  "limit_stories": "Maximum number of stories to return per source.",
  "slow_mode_seconds": "Slow mode interval in seconds; 0 disables it.",
  "ttl_period": "Auto-delete retention period in seconds; 0 disables it.",
  "reactions_limit": "Maximum number of allowed reactions; 0 means no limit.",
  "forward_messages": "Basic groups: number of recent messages shared with added members (0-100).",
  "until_date": "Restriction expiry as a Unix timestamp (seconds); 0 means forever.",
  "page_size": "Number of events to fetch per page (1-100).",
  "timeout_seconds": "Wait timeout in seconds.",
  "message_id": "Message id.",
  "index": "Index (0-based).",
  "day": "Birth day (1-31).",
  "month": "Birth month (1-12).",
  "year": "Birth year (optional).",
  "after": "Number of extra messages to return after the target message.",
  "before": "Number of extra messages to return before the target message.",
};

const byTool: Record<string, Record<string, string>> = {
  "send_sticker": {
    "index": "Sticker index inside the sticker set (0-based).",
  },
};

const mcpParams = { byKey, byTool };

export default mcpParams;
