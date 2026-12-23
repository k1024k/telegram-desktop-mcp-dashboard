# Telegram Desktop MCP Web Dashboard

English | [简体中文](README.zh-CN.md)

Demo web dashboard for [telegram-desktop-mcp](https://github.com/k1024k/telegram-desktop-mcp). It wraps the Telegram Desktop control channel (`POST /control`) and the MCP sidecar (336 tools) into a local browser console covering chats, accounts, stories, search, events, local message archive, audit, webhook and an MCP tool workbench.

![Dashboard - Accounts page](docs/screenshot.png)

## Highlights

- **Stack**: Go + Gin backend with embedded frontend (`go:embed`, single binary); React 18 + TypeScript + Vite + Ant Design 5, dark / light themes, Chinese / English UI.
- **MCP-first**: no plugins or extension layer — every capability comes from the control channel or MCP tools; all 336 tools, resources and prompts can be browsed and called.
- **Local archive**: a background collector keeps message snapshots (including deleted messages) in `data/messages.jsonl`.
- **Efficiency**: bulk delete / forward / mark read / group member management, webhook forwarding, one-click Telegram launch.
- **Security**: listens on `127.0.0.1` only, token stays on the backend, write actions ask for confirmation.

## Pages

| Page | Route | What it does |
| ---- | ----- | ------------ |
| Overview | `#/overview` | Status, 24h message trend, event distribution, audit stats, active chats |
| Chats | `#/chats` | Messages, send / edit / delete, reactions, media, bot buttons, group / channel admin |
| Accounts | `#/accounts` | Switch accounts, QR / phone / passkey / tdata login, authorization TTL |
| Scheduled | `#/scheduled` | View, create, edit, send now and delete scheduled messages |
| Stories | `#/stories` | Story sources, details, viewers, reactions, pinning / archive |
| Bulk ops | `#/bulk` | Bulk messages, group members, mark read |
| Search | `#/search` | Global messages, contacts, username / phone / invite resolution, local archive |
| Events | `#/events` | Live event cursor, all-account listening, buffer replay, offline sync |
| Local store | `#/archive` | Saved message snapshots, filter, export, cleanup |
| Audit | `#/audit` | `control_audit.jsonl` stats, timeline, CSV export |
| Webhook | `#/webhook` | Configure forwarding, send test event, delivery history |
| Tools | `#/tools` | Browse and call all 336 MCP tools, resources and prompts |
| More tools | `#/extras` | 18 common tasks with readable results + advanced / risky tools |
| Settings | `#/settings` | Profile, privacy, security (2FA / passkeys / sessions), stickers, blacklist, folders |

## Quick start

Prerequisites: Go 1.25+, Node.js 22+ and pnpm (only for rebuilding), and a running telegram-desktop-mcp with the control channel enabled.

```powershell
# 1) Start Telegram Desktop with the control channel (see upstream docs)
$env:TDESKTOP_MCP_PORT  = "8797"
$env:TDESKTOP_MCP_TOKEN = "change-me-to-a-long-random-string"
& "D:\telegram-desktop-mcp\tdesktop\out\Debug\Telegram.exe" -workdir D:\telegram-desktop-mcp\test-tdata-run10 -noupdate

# 2) Run the dashboard (or use "Save & launch" in Settings to start Telegram for you)
$env:TDESKTOP_MCP_TOKEN = "change-me-to-a-long-random-string"
.\tdesktop-mcp-dashboard.exe
```

Open <http://127.0.0.1:8780/>.

Build and test:

```powershell
.\build.ps1                      # pnpm build + go build
cd server; go test ./...         # Go unit tests
node scripts\smoke.mjs           # 35 smoke checks (API + headless Chrome; --no-ui for API only)
```

Dev mode: run `.\tdesktop-mcp-dashboard.exe --port 8780` and `cd web; pnpm dev` (Vite on 5173, proxies `/api` to 8780).

## Configuration

`config.json` (or environment variables, which take precedence): `host`, `port`, `project_dir`, `control_url`, `token`, `port_file`, `workdir`, `sidecar_script`, `sidecar_python`, `telegram_exe`, `telegram_args`, `webhook_url`, `webhook_token`, `webhook_secret`, `webhook_events`. See `config.example.json`.

Common environment variables: `TDESKTOP_MCP_TOKEN`, `TDESKTOP_CONTROL_URL`, `TDESKTOP_CONTROL_PORT_FILE`, `TDESKTOP_MCP_WEBHOOK_*`.

Local webhook test receiver: `python .\webhook_test_server.py --token receiver-token --secret signing-secret`.

## Project layout

```
server/    Go + Gin backend (control proxy, sidecar bridge, archive, audit, webhook, avatar / media cache, embedded web/)
web/       React + TypeScript + Ant Design 5 frontend (Vite)
scripts/   smoke.mjs — zero-dependency API + headless Chrome smoke test
```

## Notes

- `config.json` may hold the token / webhook secret and is gitignored; never commit it.
- Write operations act on real Telegram data and always ask for confirmation.
- Upstream tool docs: [public/MCP.en.md](https://github.com/k1024k/telegram-desktop-mcp/blob/main/public/MCP.en.md) · [public/MCP.md](https://github.com/k1024k/telegram-desktop-mcp/blob/main/public/MCP.md).

## Telegram channel

Follow project updates at [https://t.me/telehubbbb](https://t.me/telehubbbb).
