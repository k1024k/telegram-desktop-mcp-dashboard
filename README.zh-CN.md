# Telegram Desktop MCP 配套 Web 控制台

[English](README.md) | 简体中文

[telegram-desktop-mcp](https://github.com/k1024k/telegram-desktop-mcp) 的演示版 Web 控制台：把 Telegram Desktop 控制通道（`POST /control`）和 MCP sidecar（336 个工具）包装成一个本机浏览器管理面板，覆盖会话、账号、故事、搜索、事件、本地消息存档、审计、Webhook 与 MCP 工具台。

![控制台界面 - 账号页](docs/screenshot.png)

## 主要特性

- **技术栈**：Go + Gin 后端内嵌前端（`go:embed`，单文件运行）；React 18 + TypeScript + Vite + Ant Design 5，深色 / 浅色主题，中英文界面。
- **MCP 优先**：不做插件或扩展层，所有能力都来自控制通道或 MCP 工具；336 个工具、资源与提示词都可浏览和调用。
- **本地存档**：后台采集器持续保存消息快照（含已删除消息）到 `data/messages.jsonl`。
- **效率与自动化**：批量删除 / 转发 / 标记已读 / 群成员管理、Webhook 转发、一键启动 Telegram。
- **安全**：只监听 `127.0.0.1`，Token 只留在后端，写操作均需二次确认。

## 页面

| 页面 | 路由 | 功能 |
| ---- | ---- | ---- |
| 总览 | `#/overview` | 状态、24 小时消息趋势、事件分布、审计统计、活跃会话 |
| 会话 | `#/chats` | 消息收发与编辑删除、表情回应、媒体、机器人按钮、群组 / 频道管理 |
| 账号 | `#/accounts` | 切换账号，二维码 / 手机号 / Passkey / tdata 登录，授权 TTL |
| 定时消息 | `#/scheduled` | 查看、新建、编辑、立即发送、删除定时消息 |
| 故事 | `#/stories` | 故事来源、详情、浏览者、回应、置顶 / 归档 |
| 批量操作 | `#/bulk` | 批量消息、群成员管理、批量标记已读 |
| 搜索 | `#/search` | 全局消息、联系人、用户名 / 手机号 / 邀请链接解析、本地存档 |
| 事件 | `#/events` | 实时事件游标、监听全部账号、缓冲区回放、同步离线事件 |
| 本地存储 | `#/archive` | 已保存的消息快照、筛选、导出、清理 |
| 审计 | `#/audit` | `control_audit.jsonl` 统计、时间线、CSV 导出 |
| Webhook | `#/webhook` | 配置转发、发送测试事件、投递记录 |
| 工具 | `#/tools` | 浏览并调用全部 336 个 MCP 工具、资源与提示词 |
| 更多工具 | `#/extras` | 18 个常用任务（可读结果）+ 高级 / 危险工具 |
| 设置 | `#/settings` | 个人资料、隐私、安全（2FA / Passkey / 设备）、贴纸与表情、黑名单、文件夹 |

## 快速开始

依赖：Go 1.25+、Node.js 22+ 与 pnpm（仅重新构建需要），以及已开启控制通道的 telegram-desktop-mcp。

```powershell
# 1) 启动 Telegram Desktop 并开启控制通道（详见上游文档）
$env:TDESKTOP_MCP_PORT  = "8797"
$env:TDESKTOP_MCP_TOKEN = "change-me-to-a-long-random-string"
& "D:\telegram-desktop-mcp\tdesktop\out\Debug\Telegram.exe" -workdir D:\telegram-desktop-mcp\test-tdata-run10 -noupdate

# 2) 启动控制台（也可以在页面「设置」里点「保存并启动」直接启动 Telegram）
$env:TDESKTOP_MCP_TOKEN = "change-me-to-a-long-random-string"
.\tdesktop-mcp-dashboard.exe
```

打开 <http://127.0.0.1:8780/>。

构建与测试：

```powershell
.\build.ps1                      # pnpm build + go build
cd server; go test ./...         # Go 单元测试
node scripts\smoke.mjs           # 35 项冒烟检查（API + 无头 Chrome；--no-ui 只查 API）
```

开发模式：运行 `.\tdesktop-mcp-dashboard.exe --port 8780`，另开终端 `cd web; pnpm dev`（Vite 监听 5173，`/api` 代理到 8780）。

## 配置

`config.json`（或环境变量，环境变量优先）：`host`、`port`、`project_dir`、`control_url`、`token`、`port_file`、`workdir`、`sidecar_script`、`sidecar_python`、`telegram_exe`、`telegram_args`、`webhook_url`、`webhook_token`、`webhook_secret`、`webhook_events`，示例见 `config.example.json`。

常用环境变量：`TDESKTOP_MCP_TOKEN`、`TDESKTOP_CONTROL_URL`、`TDESKTOP_CONTROL_PORT_FILE`、`TDESKTOP_MCP_WEBHOOK_*`。

本地 Webhook 测试接收端：`python .\webhook_test_server.py --token receiver-token --secret signing-secret`。

## 目录结构

```
server/    Go + Gin 后端（控制通道代理、sidecar 桥接、本地存档、审计、Webhook、头像 / 媒体缓存、内嵌 web/）
web/       React + TypeScript + Ant Design 5 前端（Vite）
scripts/   smoke.mjs：零依赖 API + 无头 Chrome 冒烟脚本
```

## 说明

- `config.json` 可能保存 Token / Webhook 密钥，已 gitignore，请勿提交。
- 写操作会作用于真实 Telegram 数据，界面都会先二次确认。
- 上游工具文档：[public/MCP.md](https://github.com/k1024k/telegram-desktop-mcp/blob/main/public/MCP.md) · [public/MCP.en.md](https://github.com/k1024k/telegram-desktop-mcp/blob/main/public/MCP.en.md)。

## Telegram 频道

项目更新请关注：[https://t.me/telehubbbb](https://t.me/telehubbbb)
