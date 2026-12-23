package main

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

const maxBodyBytes = 2 << 20

var staticMimeTypes = map[string]string{
	".html": "text/html; charset=utf-8",
	".css":  "text/css; charset=utf-8",
	".js":   "application/javascript; charset=utf-8",
	".mjs":  "application/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg":  "image/svg+xml",
	".png":  "image/png",
	".ico":  "image/x-icon",
	".txt":  "text/plain; charset=utf-8",
}

// ---- 请求体结构（Gin ShouldBindJSON 自动完成解析与校验） ----

type configRequest struct {
	ProjectDir    *string `json:"project_dir"`
	ControlURL    *string `json:"control_url"`
	PortFile      *string `json:"port_file"`
	Workdir       *string `json:"workdir"`
	SidecarScript *string `json:"sidecar_script"`
	SidecarPython *string `json:"sidecar_python"`
	TelegramExe   *string `json:"telegram_exe"`
	TelegramArgs  *string `json:"telegram_args"`
	Token         *string `json:"token"`
	ClearToken    bool    `json:"clear_token"`

	WebhookURL         *string `json:"webhook_url"`
	WebhookToken       *string `json:"webhook_token"`
	WebhookSecret      *string `json:"webhook_secret"`
	WebhookEvents      *string `json:"webhook_events"`
	ClearWebhookToken  bool    `json:"clear_webhook_token"`
	ClearWebhookSecret bool    `json:"clear_webhook_secret"`
}

type controlRequest struct {
	Command string         `json:"command"`
	Args    map[string]any `json:"args"`
	Timeout float64        `json:"timeout"`
}

type mcpCallRequest struct {
	Name      string         `json:"name"`
	Arguments map[string]any `json:"arguments"`
	Timeout   float64        `json:"timeout"`
}

type mcpPromptRequest struct {
	Name      string         `json:"name"`
	Arguments map[string]any `json:"arguments"`
}

type auditQueryParams struct {
	Limit   int     `form:"limit"`
	Command string  `form:"command"`
	OK      string  `form:"ok"`
	Minutes float64 `form:"minutes"`
}

// ---- 通用辅助 ----

func jsonError(c *gin.Context, status int, message string) {
	c.JSON(status, gin.H{"ok": false, "error": message})
}

// bindJSON 把请求体绑定到 dst；空请求体视为空对象，非法 JSON / 超大请求体返回 400。
func bindJSON(c *gin.Context, dst any) bool {
	if c.Request.Body == nil {
		return true
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBodyBytes)
	if err := c.ShouldBindJSON(dst); err != nil {
		if errors.Is(err, io.EOF) {
			return true
		}
		jsonError(c, http.StatusBadRequest, fmt.Sprintf("请求体不是合法 JSON: %v", err))
		return false
	}
	return true
}

func clampFloat(value, fallback, min, max float64) float64 {
	if value == 0 {
		return fallback
	}
	if value < min {
		return min
	}
	if value > max {
		return max
	}
	return value
}

// ---- 路由注册 ----

func setupRouter(webRoot fs.FS) *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	router := gin.New()
	router.Use(gin.Recovery(), apiLogger())

	api := router.Group("/api")
	{
		api.GET("/config", handleGetConfig)
		api.POST("/config", handlePostConfig)
		api.POST("/telegram/start", handleTelegramStart)
		api.GET("/health", handleHealth)
		api.GET("/overview", handleOverview)
		api.POST("/control", handleControl)
		api.GET("/tools", handleTools)
		api.POST("/tools/refresh", handleToolsRefresh)
		api.POST("/mcp/call", handleMcpCall)
		api.GET("/mcp/resource", handleMcpResource)
		api.POST("/mcp/prompt", handleMcpPrompt)
		api.GET("/audit", handleAudit)
		api.GET("/audit/export", handleAuditExport)
		api.GET("/export/chat", handleExportChat)
		api.GET("/webhook", handleWebhookGet)
		api.POST("/webhook/config", handleWebhookConfig)
		api.POST("/webhook/test", handleWebhookTest)
		api.POST("/webhook/clear", handleWebhookClear)
		api.GET("/avatar", handleAvatar)
		api.GET("/user-photo", handleUserPhoto)
		api.GET("/media-thumb", handleMediaFile)
		api.GET("/media-file", handleMediaFile)
		api.GET("/story-media", handleStoryMedia)
		api.GET("/sticker-media", handleStickerMedia)
		api.GET("/archive", handleArchive)
		api.POST("/archive/sync", handleArchiveSync)
		api.GET("/archive/export", handleArchiveExport)
		api.GET("/archive/chats", handleArchiveChats)
		api.POST("/archive/delete", handleArchiveDelete)
	}

	// 未匹配路由：/api/* 返回 JSON 404，其余交给内嵌前端（含 SPA 回退）
	router.NoRoute(spaHandler(webRoot))
	return router
}

func apiLogger() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		c.Next()
		if strings.HasPrefix(c.Request.URL.Path, "/api/") {
			log.Printf("%s %s -> %d (%s)", c.Request.Method, c.Request.URL.Path, c.Writer.Status(), time.Since(start).Round(time.Millisecond))
		}
	}
}

// spaHandler 托管 go:embed 的前端构建产物，非静态资源路径回退到 index.html。
func spaHandler(webRoot fs.FS) gin.HandlerFunc {
	return func(c *gin.Context) {
		reqPath := c.Request.URL.Path
		if reqPath == "/api" || strings.HasPrefix(reqPath, "/api/") {
			jsonError(c, http.StatusNotFound, "未知接口")
			return
		}
		if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
			jsonError(c, http.StatusMethodNotAllowed, "Method not allowed")
			return
		}
		rel := strings.TrimPrefix(path.Clean("/"+reqPath), "/")
		if rel == "" || rel == "." {
			rel = "index.html"
		}
		if _, err := fs.Stat(webRoot, rel); err != nil {
			rel = "index.html"
		}
		data, err := fs.ReadFile(webRoot, rel)
		if err != nil {
			jsonError(c, http.StatusNotFound, "Not found")
			return
		}
		ext := strings.ToLower(path.Ext(rel))
		contentType := staticMimeTypes[ext]
		if contentType == "" {
			contentType = mime.TypeByExtension(ext)
		}
		if contentType == "" {
			contentType = "application/octet-stream"
		}
		switch {
		case rel == "index.html":
			c.Header("Cache-Control", "no-cache")
		case strings.HasPrefix(rel, "assets/"):
			c.Header("Cache-Control", "public, max-age=31536000, immutable")
		}
		c.Data(http.StatusOK, contentType, data)
	}
}

// ---- 处理器 ----

func handleGetConfig(c *gin.Context) {
	cfg := publicConfig()
	cfg["ok"] = true
	c.JSON(http.StatusOK, cfg)
}

func handlePostConfig(c *gin.Context) {
	var req configRequest
	if !bindJSON(c, &req) {
		return
	}
	updates := map[string]any{}
	setIfPresent := func(key string, value *string) {
		if value != nil {
			updates[key] = strings.TrimSpace(*value)
		}
	}
	setIfPresent("project_dir", req.ProjectDir)
	setIfPresent("control_url", req.ControlURL)
	setIfPresent("port_file", req.PortFile)
	setIfPresent("workdir", req.Workdir)
	setIfPresent("sidecar_script", req.SidecarScript)
	setIfPresent("sidecar_python", req.SidecarPython)
	setIfPresent("telegram_exe", req.TelegramExe)
	setIfPresent("telegram_args", req.TelegramArgs)
	if req.ClearToken {
		updates["token"] = ""
	} else if req.Token != nil && strings.TrimSpace(*req.Token) != "" {
		updates["token"] = strings.TrimSpace(*req.Token)
	}
	webhookTouched := false
	if req.WebhookURL != nil {
		raw := strings.TrimSpace(*req.WebhookURL)
		if raw != "" {
			if err := validateWebhookURL(raw); err != nil {
				jsonError(c, http.StatusBadRequest, err.Error())
				return
			}
		}
		updates["webhook_url"] = raw
		webhookTouched = true
	}
	if req.ClearWebhookToken {
		updates["webhook_token"] = ""
		webhookTouched = true
	} else if req.WebhookToken != nil && strings.TrimSpace(*req.WebhookToken) != "" {
		updates["webhook_token"] = strings.TrimSpace(*req.WebhookToken)
		webhookTouched = true
	}
	if req.ClearWebhookSecret {
		updates["webhook_secret"] = ""
		webhookTouched = true
	} else if req.WebhookSecret != nil && strings.TrimSpace(*req.WebhookSecret) != "" {
		updates["webhook_secret"] = strings.TrimSpace(*req.WebhookSecret)
		webhookTouched = true
	}
	if req.WebhookEvents != nil {
		updates["webhook_events"] = normalizeWebhookEvents(*req.WebhookEvents)
		webhookTouched = true
	}
	saveFileConfig(updates)
	if webhookTouched {
		reloadWebhookForwarder()
	}
	resetCatalog()
	cfg := publicConfig()
	cfg["ok"] = true
	c.JSON(http.StatusOK, cfg)
}

func handleHealth(c *gin.Context) {
	c.JSON(http.StatusOK, controlHealth())
}

func handleControl(c *gin.Context) {
	var req controlRequest
	if !bindJSON(c, &req) {
		return
	}
	command := strings.TrimSpace(req.Command)
	if command == "" {
		jsonError(c, http.StatusBadRequest, "缺少 command")
		return
	}
	timeout := clampFloat(req.Timeout, 60, 1, 75)
	c.JSON(http.StatusOK, controlCall(command, req.Args, time.Duration(timeout*float64(time.Second))))
}

func handleMcpCall(c *gin.Context) {
	var req mcpCallRequest
	if !bindJSON(c, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		jsonError(c, http.StatusBadRequest, "缺少工具名 name")
		return
	}
	timeout := clampFloat(req.Timeout, 70, 1, 125)
	c.JSON(http.StatusOK, mcpCall(name, req.Arguments, time.Duration(timeout*float64(time.Second))))
}

func catalogResponse(catalog *ToolCatalog) gin.H {
	return gin.H{
		"ok":                 true,
		"server":             catalog.Server,
		"protocol":           catalog.Protocol,
		"instructions":       catalog.Instructions,
		"tools":              catalog.Tools,
		"resources":          catalog.Resources,
		"resource_templates": catalog.ResourceTemplates,
		"prompts":            catalog.Prompts,
		"fetched_at":         catalog.FetchedAt,
	}
}

func handleTools(c *gin.Context) {
	refresh := c.Query("refresh")
	force := refresh == "1" || refresh == "true" || refresh == "yes"
	catalog, err := getCatalog(force)
	if err != nil {
		jsonError(c, http.StatusBadGateway, err.Error())
		return
	}
	c.JSON(http.StatusOK, catalogResponse(catalog))
}

func handleToolsRefresh(c *gin.Context) {
	catalog, err := getCatalog(true)
	if err != nil {
		jsonError(c, http.StatusBadGateway, err.Error())
		return
	}
	c.JSON(http.StatusOK, catalogResponse(catalog))
}

func handleMcpResource(c *gin.Context) {
	uri := strings.TrimSpace(c.Query("uri"))
	if uri == "" {
		jsonError(c, http.StatusBadRequest, "缺少参数 uri")
		return
	}
	_, results, err := runSidecar([]sidecarCall{{Method: "resources/read", Params: map[string]any{"uri": uri}}}, 25*time.Second)
	if err != nil {
		jsonError(c, http.StatusBadGateway, err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "uri": uri, "result": results[0]})
}

func handleMcpPrompt(c *gin.Context) {
	var req mcpPromptRequest
	if !bindJSON(c, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		jsonError(c, http.StatusBadRequest, "缺少 name")
		return
	}
	arguments := req.Arguments
	if arguments == nil {
		arguments = map[string]any{}
	}
	_, results, err := runSidecar([]sidecarCall{{Method: "prompts/get", Params: map[string]any{"name": name, "arguments": arguments}}}, 20*time.Second)
	if err != nil {
		jsonError(c, http.StatusBadGateway, err.Error())
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "name": name, "result": results[0]})
}

func handleAudit(c *gin.Context) {
	var params auditQueryParams
	if err := c.ShouldBindQuery(&params); err != nil {
		jsonError(c, http.StatusBadRequest, fmt.Sprintf("查询参数不合法: %v", err))
		return
	}
	limit := params.Limit
	if limit == 0 {
		limit = 200
	}
	c.JSON(http.StatusOK, auditQuery(limit, params.Command, params.OK, params.Minutes))
}

func handleOverview(c *gin.Context) {
	c.JSON(http.StatusOK, buildOverview())
}

func parseArchiveQuery(c *gin.Context) archiveQuery {
	query := archiveQuery{
		Q:            strings.TrimSpace(c.Query("q")),
		Chat:         strings.TrimSpace(c.Query("chat")),
		AccountIndex: -1,
		Status:       strings.TrimSpace(c.Query("status")),
		Limit:        50,
	}
	if raw := strings.TrimSpace(c.Query("account_index")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			query.AccountIndex = n
		}
	}
	if query.Status != "deleted" && query.Status != "kept" {
		query.Status = "all"
	}
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			query.Limit = n
		}
	}
	if query.Limit > 500 {
		query.Limit = 500
	}
	if raw := strings.TrimSpace(c.Query("offset")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			query.Offset = n
		}
	}
	return query
}

func handleArchive(c *gin.Context) {
	if archiveStore == nil {
		jsonError(c, http.StatusServiceUnavailable, "本地存储未初始化")
		return
	}
	query := parseArchiveQuery(c)
	messages, matched, stats := archiveStore.query(query)
	c.JSON(http.StatusOK, gin.H{
		"ok":           true,
		"messages":     messages,
		"matched":      matched,
		"total":        stats.Total,
		"deleted":      stats.Deleted,
		"kept":         stats.Kept,
		"size_bytes":   stats.SizeBytes,
		"path":         stats.Path,
		"limit":        query.Limit,
		"offset":       query.Offset,
		"collector":    collectorStatus(),
		"generated_at": float64(time.Now().UnixNano()) / 1e9,
	})
}

func handleArchiveSync(c *gin.Context) {
	var req struct {
		AccountIndex *int   `json:"account_index"`
		Chat         string `json:"chat"`
	}
	if !bindJSON(c, &req) {
		return
	}
	args := map[string]any{
		"incoming_only":  false,
		"limit_per_chat": 100,
		"max_chats":      100,
	}
	if req.AccountIndex != nil && *req.AccountIndex >= 0 {
		args["account_index"] = *req.AccountIndex
	}
	if chat := strings.TrimSpace(req.Chat); chat != "" {
		args["chat"] = chat
	}
	c.JSON(http.StatusOK, controlCall("sync_offline_events", args, 60*time.Second))
}

func handleArchiveExport(c *gin.Context) {
	if archiveStore == nil {
		jsonError(c, http.StatusServiceUnavailable, "本地存储未初始化")
		return
	}
	query := parseArchiveQuery(c)
	query.Limit = 0
	query.Offset = 0
	messages, matched, stats := archiveStore.query(query)
	filename := fmt.Sprintf("tdmcp-archive-%s.json", time.Now().Format("20060102-150405"))
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	c.IndentedJSON(http.StatusOK, gin.H{
		"ok":          true,
		"exported_at": time.Now().Unix(),
		"matched":     matched,
		"total":       stats.Total,
		"deleted":     stats.Deleted,
		"kept":        stats.Kept,
		"filter": gin.H{
			"q":             query.Q,
			"chat":          query.Chat,
			"status":        query.Status,
			"account_index": query.AccountIndex,
		},
		"messages": messages,
	})
}

func handleArchiveChats(c *gin.Context) {
	if archiveStore == nil {
		jsonError(c, http.StatusServiceUnavailable, "本地存储未初始化")
		return
	}
	chats := archiveStore.chatSummaries()
	c.JSON(http.StatusOK, gin.H{
		"ok":           true,
		"chats":        chats,
		"total":        len(chats),
		"generated_at": float64(time.Now().UnixNano()) / 1e9,
	})
}

func handleArchiveDelete(c *gin.Context) {
	if archiveStore == nil {
		jsonError(c, http.StatusServiceUnavailable, "本地存储未初始化")
		return
	}
	var req struct {
		Chat         string `json:"chat"`
		AccountIndex *int   `json:"account_index"`
	}
	if !bindJSON(c, &req) {
		return
	}
	chat := strings.TrimSpace(req.Chat)
	if chat == "" {
		jsonError(c, http.StatusBadRequest, "chat 不能为空（按会话清理需要指定会话 ID）")
		return
	}
	accountIndex := -1
	if req.AccountIndex != nil && *req.AccountIndex >= 0 {
		accountIndex = *req.AccountIndex
	}
	removed, remaining, err := archiveStore.deleteChat(chat, accountIndex)
	if err != nil {
		jsonError(c, http.StatusInternalServerError, fmt.Sprintf("清理本地存档失败: %v", err))
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "chat": chat, "removed": removed, "remaining": remaining})
}

// buildOverview 聚合总览页需要的所有数据，单个子请求失败不影响整体返回。
func buildOverview() map[string]any {
	out := map[string]any{
		"ok":           true,
		"generated_at": float64(time.Now().UnixNano()) / 1e9,
		"health":       controlHealth(),
	}
	out["status"] = controlCall("get_status", nil, 8*time.Second)
	out["accounts"] = controlCall("list_accounts", nil, 8*time.Second)
	out["unread"] = mcpCall("list_unread_chats", map[string]any{"limit": 20}, 20*time.Second)
	cursor := controlCall("get_event_cursor", nil, 8*time.Second)
	out["cursor"] = cursor
	if cursor.OK {
		head := 0
		if obj, ok := cursor.Result.(map[string]any); ok {
			head = int(toFloat(obj["head_event_id"], 0))
		}
		since := head - 15
		if since < 0 {
			since = 0
		}
		out["events"] = controlCall("get_events", map[string]any{"since_id": since, "limit": 15, "incoming_only": false}, 8*time.Second)
	} else {
		out["events"] = nil
	}
	out["audit"] = auditQuery(12, "", "", 0)
	if archiveStore != nil {
		out["archive"] = archiveStore.overviewStats()
	} else {
		out["archive"] = nil
	}
	return out
}
