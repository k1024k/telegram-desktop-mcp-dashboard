package main

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

const (
	chatExportDefaultLimit = 200
	chatExportMaxLimit     = 2000
	chatExportPageSize     = 100
	chatExportMaxPages     = 25
)

type exportChatMessage struct {
	MessageID    int64  `json:"message_id"`
	Date         int64  `json:"date"`
	Out          bool   `json:"out"`
	FromID       string `json:"from_id,omitempty"`
	FromName     string `json:"from_name,omitempty"`
	FromUsername string `json:"from_username,omitempty"`
	HasMedia     bool   `json:"has_media,omitempty"`
	IsService    bool   `json:"is_service,omitempty"`
	Text         string `json:"text,omitempty"`
	GroupedID    string `json:"grouped_id,omitempty"`
}

type exportChatPayload struct {
	OK         bool                `json:"ok"`
	ExportedAt int64               `json:"exported_at"`
	Chat       map[string]any      `json:"chat"`
	Count      int                 `json:"count"`
	Limit      int                 `json:"limit"`
	Messages   []exportChatMessage `json:"messages"`
}

func safeFileToken(value string) string {
	var b strings.Builder
	for _, r := range value {
		switch {
		case r >= '0' && r <= '9', r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r == '_', r == '-':
			b.WriteRune(r)
		default:
			b.WriteByte('_')
		}
	}
	out := strings.Trim(b.String(), "_")
	if out == "" {
		return "chat"
	}
	if len(out) > 48 {
		out = out[:48]
	}
	return out
}

func localTimeText(ts int64) string {
	if ts <= 0 {
		return "-"
	}
	return time.Unix(ts, 0).Format("2006-01-02 15:04:05")
}

func markdownMessageSender(msg exportChatMessage) string {
	if msg.Out {
		return "我"
	}
	name := msg.FromName
	if msg.FromUsername != "" {
		if name != "" {
			name += " (@" + msg.FromUsername + ")"
		} else {
			name = "@" + msg.FromUsername
		}
	}
	if name == "" {
		name = msg.FromID
	}
	if name == "" {
		name = "未知"
	}
	return name
}

func buildChatMarkdown(chat map[string]any, messages []exportChatMessage, exportedAt int64, limit int) string {
	var b strings.Builder
	title := fmt.Sprint(chat["title"])
	if title == "" || title == "<nil>" {
		title = fmt.Sprint(chat["chat_id"])
	}
	b.WriteString("# 会话导出：" + title + "\n\n")
	b.WriteString("- 会话 ID：" + fmt.Sprint(chat["chat_id"]) + "\n")
	if v := fmt.Sprint(chat["type"]); v != "" && v != "<nil>" {
		b.WriteString("- 类型：" + v + "\n")
	}
	if v := fmt.Sprint(chat["username"]); v != "" && v != "<nil>" {
		b.WriteString("- 用户名：@" + v + "\n")
	}
	b.WriteString("- 导出时间：" + localTimeText(exportedAt) + "\n")
	b.WriteString(fmt.Sprintf("- 消息数：%d（最多 %d 条，按时间正序）\n\n---\n\n", len(messages), limit))
	for _, msg := range messages {
		b.WriteString(fmt.Sprintf("### #%d · %s · %s\n\n", msg.MessageID, localTimeText(msg.Date), markdownMessageSender(msg)))
		text := msg.Text
		if text == "" {
			switch {
			case msg.IsService:
				text = "_[服务消息]_"
			case msg.HasMedia:
				text = "_[媒体消息]_"
			default:
				text = "_（无文本内容）_"
			}
		}
		b.WriteString(text)
		b.WriteString("\n\n")
	}
	return b.String()
}

// handleExportChat 导出会话最近消息为 Markdown 或 JSON 附件。
// 通过 get_messages 分页拉取（最新在前），导出时按时间正序排列。
func handleExportChat(c *gin.Context) {
	chat := strings.TrimSpace(c.Query("chat"))
	if chat == "" {
		jsonError(c, http.StatusBadRequest, "缺少参数 chat")
		return
	}
	format := strings.ToLower(strings.TrimSpace(c.Query("format")))
	if format == "" {
		format = "md"
	}
	if format == "markdown" {
		format = "md"
	}
	if format != "md" && format != "json" {
		jsonError(c, http.StatusBadRequest, "format 仅支持 md 或 json")
		return
	}
	limit := chatExportDefaultLimit
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			limit = n
		}
	}
	if limit > chatExportMaxLimit {
		limit = chatExportMaxLimit
	}
	accountIndex := -1
	if raw := strings.TrimSpace(c.Query("account_index")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			accountIndex = n
		}
	}
	withAccount := func(args map[string]any) map[string]any {
		if accountIndex >= 0 {
			args["account_index"] = accountIndex
		}
		return args
	}

	chatInfo := map[string]any{"chat_id": chat}
	if res := controlCall("get_chat_info", withAccount(map[string]any{"chat": chat}), 20*time.Second); res.OK {
		if obj, ok := res.Result.(map[string]any); ok {
			for _, key := range []string{"title", "type", "username", "chat_id", "id"} {
				if v, exists := obj[key]; exists && v != nil && v != "" {
					if key == "id" {
						if _, has := chatInfo["chat_id"]; !has {
							chatInfo["chat_id"] = v
						}
						continue
					}
					chatInfo[key] = v
				}
			}
			if v, ok := chatInfo["chat_id"]; !ok || v == "" || v == nil {
				chatInfo["chat_id"] = chat
			}
		}
	}

	collected := make([]exportChatMessage, 0, limit)
	seen := map[int64]bool{}
	beforeID := 0
	for page := 0; page < chatExportMaxPages && len(collected) < limit; page++ {
		chunk := chatExportPageSize
		if remaining := limit - len(collected); remaining < chunk {
			chunk = remaining
		}
		args := withAccount(map[string]any{
			"chat":  chat,
			"limit": chunk,
			"fetch": true,
		})
		if beforeID > 0 {
			args["before_id"] = beforeID
		}
		res := controlCall("get_messages", args, 30*time.Second)
		if !res.OK {
			if page == 0 {
				jsonError(c, http.StatusBadGateway, "导出失败："+res.Error)
				return
			}
			break
		}
		obj, _ := res.Result.(map[string]any)
		if title := strField(obj, "title"); title != "" {
			if cur, _ := chatInfo["title"].(string); cur == "" {
				chatInfo["title"] = title
			}
		}
		list, _ := obj["messages"].([]any)
		if len(list) == 0 {
			break
		}
		added := 0
		minID := int64(0)
		for _, raw := range list {
			msg, ok := raw.(map[string]any)
			if !ok {
				continue
			}
			id := int64(toFloat(msg["message_id"], 0))
			if id > 0 && (minID == 0 || id < minID) {
				minID = id
			}
			if id <= 0 || seen[id] {
				continue
			}
			seen[id] = true
			collected = append(collected, exportChatMessage{
				MessageID:    id,
				Date:         int64(toFloat(msg["date"], 0)),
				Out:          boolField(msg, "out"),
				FromID:       strField(msg, "from_id"),
				FromName:     strField(msg, "from_name"),
				FromUsername: strField(msg, "from_username"),
				HasMedia:     boolField(msg, "has_media"),
				IsService:    boolField(msg, "is_service"),
				Text:         strField(msg, "text"),
				GroupedID:    strField(msg, "grouped_id"),
			})
			added++
			if len(collected) >= limit {
				break
			}
		}
		if len(collected) >= limit || added == 0 || len(list) < chunk || minID == 0 {
			break
		}
		beforeID = int(minID)
	}
	if _, has := chatInfo["title"]; !has {
		chatInfo["title"] = chat
	}
	sort.SliceStable(collected, func(i, j int) bool {
		if collected[i].Date != collected[j].Date {
			return collected[i].Date < collected[j].Date
		}
		return collected[i].MessageID < collected[j].MessageID
	})
	exportedAt := time.Now().Unix()
	stamp := time.Now().Format("20060102-150405")
	base := fmt.Sprintf("chat_%s_%s", safeFileToken(chat), stamp)

	if format == "json" {
		payload := exportChatPayload{
			OK:         true,
			ExportedAt: exportedAt,
			Chat:       chatInfo,
			Count:      len(collected),
			Limit:      limit,
			Messages:   collected,
		}
		data, err := json.MarshalIndent(payload, "", "  ")
		if err != nil {
			jsonError(c, http.StatusInternalServerError, "生成 JSON 失败: "+err.Error())
			return
		}
		c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.json"`, base))
		c.Data(http.StatusOK, "application/json; charset=utf-8", data)
		return
	}

	markdown := buildChatMarkdown(chatInfo, collected, exportedAt, limit)
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.md"`, base))
	c.Data(http.StatusOK, "text/markdown; charset=utf-8", []byte(markdown))
}

// handleAuditExport 按与 /api/audit 相同的筛选条件导出 CSV 附件。
func handleAuditExport(c *gin.Context) {
	command := c.Query("command")
	okFilter := c.Query("ok")
	minutes, _ := strconv.ParseFloat(strings.TrimSpace(c.Query("minutes")), 64)
	_, filtered, _ := auditSelect(command, okFilter, minutes)
	var buf bytes.Buffer
	buf.WriteString("\xEF\xBB\xBF")
	writer := csv.NewWriter(&buf)
	_ = writer.Write([]string{"ts", "time", "command", "ok", "duration_ms"})
	for _, entry := range filtered {
		_ = writer.Write([]string{
			strconv.FormatFloat(entry.TS, 'f', 3, 64),
			localTimeText(int64(entry.TS)),
			entry.Command,
			strconv.FormatBool(entry.OK),
			strconv.FormatFloat(entry.DurationMS, 'f', 1, 64),
		})
	}
	writer.Flush()
	filename := fmt.Sprintf("tdmcp-audit-%s.csv", time.Now().Format("20060102-150405"))
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	c.Data(http.StatusOK, "text/csv; charset=utf-8", buf.Bytes())
}
