package main

import (
	"bufio"
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

const (
	webhookEnvURL    = "TDESKTOP_MCP_WEBHOOK_URL"
	webhookEnvToken  = "TDESKTOP_MCP_WEBHOOK_TOKEN"
	webhookEnvSecret = "TDESKTOP_MCP_WEBHOOK_SECRET"
	webhookEnvEvents = "TDESKTOP_MCP_WEBHOOK_EVENTS"

	webhookMaxMemory    = 300
	webhookMaxFileLines = 1000
)

// WebhookConfig 是面板展示的 Webhook 配置状态（Token / Secret 只返回是否已设置）。
// 生效值来自 config.json 与 TDESKTOP_MCP_WEBHOOK_* 环境变量，环境变量优先。
type WebhookConfig struct {
	URL           string            `json:"url"`
	URLSet        bool              `json:"url_set"`
	TokenSet      bool              `json:"token_set"`
	SecretSet     bool              `json:"secret_set"`
	Events        []string          `json:"events"`
	Enabled       bool              `json:"enabled"`
	Env           map[string]bool   `json:"env"`
	Source        map[string]string `json:"source"`
	EnvOverride   map[string]bool   `json:"env_override"`
	FileURL       string            `json:"file_url"`
	FileTokenSet  bool              `json:"file_token_set"`
	FileSecretSet bool              `json:"file_secret_set"`
	FileEvents    []string          `json:"file_events"`
}

// WebhookDelivery 是一条投递记录（批量事件、epoch_changed 或测试推送）。
type WebhookDelivery struct {
	ID          int64    `json:"id"`
	TS          float64  `json:"ts"`
	Kind        string   `json:"kind"`
	OK          bool     `json:"ok"`
	StatusCode  int      `json:"status_code,omitempty"`
	Attempts    int      `json:"attempts"`
	DurationMS  float64  `json:"duration_ms"`
	EventCount  int      `json:"event_count,omitempty"`
	EventTypes  []string `json:"event_types,omitempty"`
	FilteredOut int      `json:"filtered_out,omitempty"`
	NextEventID int64    `json:"next_event_id,omitempty"`
	Error       string   `json:"error,omitempty"`
}

type webhookStore struct {
	mu      sync.Mutex
	path    string
	entries []WebhookDelivery
	lines   int
	nextID  int64
}

var webhookDeliveries = &webhookStore{}

func (s *webhookStore) init(path string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.path = path
	s.entries = nil
	s.lines = 0
	s.nextID = 0
	if path == "" {
		return
	}
	file, err := os.Open(path)
	if err != nil {
		return
	}
	defer file.Close()
	scanner := bufio.NewScanner(file)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var entry WebhookDelivery
		if json.Unmarshal([]byte(line), &entry) != nil || entry.ID <= 0 {
			continue
		}
		s.lines++
		if entry.ID > s.nextID {
			s.nextID = entry.ID
		}
		s.entries = append(s.entries, entry)
	}
	if len(s.entries) > webhookMaxMemory {
		s.entries = append([]WebhookDelivery(nil), s.entries[len(s.entries)-webhookMaxMemory:]...)
	}
}

func (s *webhookStore) add(entry *WebhookDelivery) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if entry.ID == 0 {
		s.nextID++
		entry.ID = s.nextID
	} else if entry.ID > s.nextID {
		s.nextID = entry.ID
	}
	s.entries = append(s.entries, *entry)
	if len(s.entries) > webhookMaxMemory {
		s.entries = append([]WebhookDelivery(nil), s.entries[len(s.entries)-webhookMaxMemory:]...)
	}
	if s.path == "" {
		return
	}
	line, err := json.Marshal(*entry)
	if err != nil {
		return
	}
	file, err := os.OpenFile(s.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		log.Printf("写入 webhook 投递记录失败: %v", err)
		return
	}
	if _, err := file.Write(append(line, '\n')); err != nil {
		log.Printf("写入 webhook 投递记录失败: %v", err)
	}
	_ = file.Close()
	s.lines++
	if s.lines > webhookMaxFileLines {
		s.rewriteLocked()
	}
}

func (s *webhookStore) rewriteLocked() {
	if s.path == "" {
		return
	}
	var buf bytes.Buffer
	for i := range s.entries {
		line, err := json.Marshal(s.entries[i])
		if err != nil {
			continue
		}
		buf.Write(line)
		buf.WriteByte('\n')
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, buf.Bytes(), 0o644); err != nil {
		return
	}
	if err := os.Rename(tmp, s.path); err != nil {
		_ = os.Remove(tmp)
		return
	}
	s.lines = len(s.entries)
}

func (s *webhookStore) list(limit int) []WebhookDelivery {
	s.mu.Lock()
	defer s.mu.Unlock()
	if limit < 1 {
		limit = 50
	}
	if limit > webhookMaxMemory {
		limit = webhookMaxMemory
	}
	out := make([]WebhookDelivery, 0, limit)
	for i := len(s.entries) - 1; i >= 0 && len(out) < limit; i-- {
		out = append(out, s.entries[i])
	}
	return out
}

func (s *webhookStore) count() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.entries)
}

func (s *webhookStore) clear() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entries = nil
	s.lines = 0
	s.rewriteLocked()
}

// WebhookDaemonStatus 是后台转发线程的运行状态。
type WebhookDaemonStatus struct {
	Running         bool   `json:"running"`
	Connected       bool   `json:"connected"`
	Cursor          int64  `json:"cursor"`
	Epoch           string `json:"epoch,omitempty"`
	StartedAt       int64  `json:"started_at,omitempty"`
	LastPollAt      int64  `json:"last_poll_at,omitempty"`
	LastDeliveryAt  int64  `json:"last_delivery_at,omitempty"`
	LastError       string `json:"last_error,omitempty"`
	Delivered       int64  `json:"delivered"`
	Failed          int64  `json:"failed"`
	EventsForwarded int64  `json:"events_forwarded"`
}

type webhookDaemonState struct {
	mu          sync.Mutex
	status      WebhookDaemonStatus
	initialized bool
	gen         int
	stop        chan struct{}
}

var webhookDaemon = &webhookDaemonState{}

type webhookSettings struct {
	rawURL      string
	token       string
	secret      string
	events      []string
	filter      map[string]bool
	fileURL     string
	fileToken   string
	fileSecret  string
	fileEvents  []string
	source      map[string]string
	envOverride map[string]bool
	env         map[string]bool
}

func parseWebhookEvents(raw string) ([]string, map[string]bool) {
	events := []string{}
	filter := map[string]bool{}
	seen := map[string]bool{}
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part == "" || seen[part] {
			continue
		}
		seen[part] = true
		events = append(events, part)
		filter[part] = true
	}
	return events, filter
}

func normalizeWebhookEvents(raw string) string {
	events, _ := parseWebhookEvents(raw)
	return strings.Join(events, ",")
}

// readWebhookSettings 合并 config.json 与 TDESKTOP_MCP_WEBHOOK_* 环境变量，环境变量优先。
func readWebhookSettings() webhookSettings {
	cfg := loadFileConfig()
	fileURL := strings.TrimSpace(cfg.WebhookURL)
	fileToken := strings.TrimSpace(cfg.WebhookToken)
	fileSecret := strings.TrimSpace(cfg.WebhookSecret)
	fileEvents, fileFilter := parseWebhookEvents(cfg.WebhookEvents)

	envURL := strings.TrimSpace(os.Getenv(webhookEnvURL))
	envToken := strings.TrimSpace(os.Getenv(webhookEnvToken))
	envSecret := strings.TrimSpace(os.Getenv(webhookEnvSecret))
	envEventsRaw := strings.TrimSpace(os.Getenv(webhookEnvEvents))
	envEvents, envFilter := parseWebhookEvents(envEventsRaw)

	s := webhookSettings{
		fileURL:     fileURL,
		fileToken:   fileToken,
		fileSecret:  fileSecret,
		fileEvents:  fileEvents,
		source:      map[string]string{},
		envOverride: map[string]bool{},
		env: map[string]bool{
			webhookEnvURL:    envURL != "",
			webhookEnvToken:  envToken != "",
			webhookEnvSecret: envSecret != "",
			webhookEnvEvents: envEventsRaw != "",
		},
	}
	pick := func(key, envVal, fileVal string) string {
		switch {
		case envVal != "":
			s.source[key] = "env"
			s.envOverride[key] = true
			return envVal
		case fileVal != "":
			s.source[key] = "config.json"
			return fileVal
		default:
			s.source[key] = "none"
			return ""
		}
	}
	s.rawURL = pick("url", envURL, fileURL)
	s.token = pick("token", envToken, fileToken)
	s.secret = pick("secret", envSecret, fileSecret)
	if envEventsRaw != "" {
		s.source["events"] = "env"
		s.envOverride["events"] = true
		s.events, s.filter = envEvents, envFilter
	} else if len(fileEvents) > 0 {
		s.source["events"] = "config.json"
		s.events, s.filter = fileEvents, fileFilter
	} else {
		s.source["events"] = "none"
		s.events, s.filter = []string{}, map[string]bool{}
	}
	return s
}

// displayWebhookURL 去掉 URL 中可能包含的 userinfo，避免把凭据回显到页面。
func displayWebhookURL(raw string) string {
	if raw == "" {
		return ""
	}
	parsed, err := url.Parse(raw)
	if err != nil {
		return raw
	}
	if parsed.User != nil {
		parsed.User = url.User("***")
	}
	return strings.ReplaceAll(parsed.String(), "%2A%2A%2A", "***")
}

func webhookConfigSnapshot() WebhookConfig {
	s := readWebhookSettings()
	return WebhookConfig{
		URL:           displayWebhookURL(s.rawURL),
		URLSet:        s.rawURL != "",
		TokenSet:      s.token != "",
		SecretSet:     s.secret != "",
		Events:        s.events,
		Enabled:       s.rawURL != "",
		Env:           s.env,
		Source:        s.source,
		EnvOverride:   s.envOverride,
		FileURL:       displayWebhookURL(s.fileURL),
		FileTokenSet:  s.fileToken != "",
		FileSecretSet: s.fileSecret != "",
		FileEvents:    s.fileEvents,
	}
}

// startWebhookForwarder 初始化投递记录并按当前生效配置启动后台转发线程（与 sidecar 行为一致：
// 独立游标、at-least-once、失败退避重试 5 次、HMAC 签名、事件类型过滤，并记录最近投递）。
func startWebhookForwarder() {
	dir := filepath.Join(filepath.Dir(configPath), "data")
	webhookDeliveries.init(filepath.Join(dir, "webhook_deliveries.jsonl"))
	reloadWebhookForwarder()
}

// reloadWebhookForwarder 按最新生效配置（环境变量 > config.json）重建后台转发线程，
// 保存配置后立即生效；重建时沿用已消费的事件游标与 epoch，避免漏事件。
func reloadWebhookForwarder() {
	settings := readWebhookSettings()
	webhookDaemon.mu.Lock()
	if webhookDaemon.stop != nil {
		close(webhookDaemon.stop)
		webhookDaemon.stop = nil
	}
	webhookDaemon.gen++
	gen := webhookDaemon.gen
	cursor := webhookDaemon.status.Cursor
	epoch := webhookDaemon.status.Epoch
	initialized := webhookDaemon.initialized
	webhookDaemon.status = WebhookDaemonStatus{Cursor: cursor, Epoch: epoch}
	if settings.rawURL == "" {
		webhookDaemon.mu.Unlock()
		return
	}
	stop := make(chan struct{})
	webhookDaemon.stop = stop
	webhookDaemon.status.Running = true
	webhookDaemon.status.StartedAt = time.Now().Unix()
	webhookDaemon.mu.Unlock()
	go webhookLoop(settings.rawURL, settings.token, settings.secret, settings.filter, stop, gen, cursor, epoch, initialized)
}

func setWebhookPollError(gen int, message string, connected bool) {
	webhookDaemon.mu.Lock()
	defer webhookDaemon.mu.Unlock()
	if gen != 0 && webhookDaemon.gen != gen {
		return
	}
	webhookDaemon.status.LastPollAt = time.Now().Unix()
	webhookDaemon.status.LastError = message
	if connected {
		webhookDaemon.status.Connected = false
	}
}

func updateWebhookCursor(gen int, cursor int64, epoch string) {
	webhookDaemon.mu.Lock()
	defer webhookDaemon.mu.Unlock()
	if gen != 0 && webhookDaemon.gen != gen {
		return
	}
	webhookDaemon.status.Cursor = cursor
	if epoch != "" {
		webhookDaemon.status.Epoch = epoch
	}
	webhookDaemon.initialized = true
}

func recordWebhookDelivery(gen int, entry WebhookDelivery) {
	webhookDeliveries.add(&entry)
	webhookDaemon.mu.Lock()
	defer webhookDaemon.mu.Unlock()
	if gen != 0 && webhookDaemon.gen != gen {
		return
	}
	webhookDaemon.status.LastDeliveryAt = int64(entry.TS)
	if entry.OK {
		webhookDaemon.status.Delivered++
		if entry.Kind == "events" {
			webhookDaemon.status.EventsForwarded += int64(entry.EventCount)
		}
	} else {
		webhookDaemon.status.Failed++
		webhookDaemon.status.LastError = "投递失败：" + entry.Error
	}
}

func postWebhookJSON(target, token, secret string, body []byte) (int, error) {
	req, err := http.NewRequest(http.MethodPost, target, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "tdesktop-mcp-dashboard/"+version)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if secret != "" {
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write(body)
		req.Header.Set("X-Telegram-Signature", "sha256="+hex.EncodeToString(mac.Sum(nil)))
	}
	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64*1024))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return resp.StatusCode, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return resp.StatusCode, nil
}

func deliverWebhook(target, token, secret string, payload map[string]any, meta WebhookDelivery, maxAttempts int) WebhookDelivery {
	body, err := json.Marshal(payload)
	entry := meta
	entry.TS = 0
	entry.Attempts = 0
	entry.OK = false
	entry.StatusCode = 0
	entry.Error = ""
	if err != nil {
		entry.Error = "序列化请求体失败: " + err.Error()
		entry.TS = float64(time.Now().UnixMilli()) / 1000.0
		return entry
	}
	start := time.Now()
	delay := time.Second
	for attempt := 1; attempt <= maxAttempts; attempt++ {
		entry.Attempts = attempt
		code, postErr := postWebhookJSON(target, token, secret, body)
		entry.StatusCode = code
		if postErr == nil {
			entry.OK = true
			entry.Error = ""
			break
		}
		entry.Error = postErr.Error()
		if attempt < maxAttempts {
			time.Sleep(delay)
			delay *= 2
			if delay > 30*time.Second {
				delay = 30 * time.Second
			}
		}
	}
	entry.DurationMS = round1(float64(time.Since(start).Microseconds()) / 1000.0)
	entry.TS = float64(time.Now().UnixMilli()) / 1000.0
	return entry
}

func webhookStopped(stop <-chan struct{}) bool {
	select {
	case <-stop:
		return true
	default:
		return false
	}
}

func sleepWebhook(stop <-chan struct{}, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-stop:
		return false
	case <-timer.C:
		return true
	}
}

func webhookLoop(target, token, secret string, filter map[string]bool, stop <-chan struct{}, gen int, cursor int64, epoch string, initialized bool) {
	for {
		if webhookStopped(stop) {
			return
		}
		if !initialized {
			res := controlCall("get_event_cursor", nil, 8*time.Second)
			if webhookStopped(stop) {
				return
			}
			if !res.OK {
				setWebhookPollError(gen, res.Error, true)
				if !sleepWebhook(stop, 2*time.Second) {
					return
				}
				continue
			}
			obj, _ := res.Result.(map[string]any)
			cursor = int64(toFloat(obj["head_event_id"], 0))
			epoch = strField(obj, "epoch")
			initialized = true
			webhookDaemon.mu.Lock()
			if webhookDaemon.gen == gen {
				webhookDaemon.status.Cursor = cursor
				webhookDaemon.status.Epoch = epoch
				webhookDaemon.status.Connected = true
				webhookDaemon.status.LastError = ""
				webhookDaemon.status.LastPollAt = time.Now().Unix()
				webhookDaemon.initialized = true
			}
			webhookDaemon.mu.Unlock()
			continue
		}

		args := map[string]any{
			"timeout_ms":    10000,
			"limit":         100,
			"incoming_only": false,
			"since_id":      cursor,
		}
		if epoch != "" {
			args["epoch"] = epoch
		}
		res := controlCall("get_events", args, 20*time.Second)
		if webhookStopped(stop) {
			return
		}
		now := time.Now().Unix()
		if !res.OK {
			setWebhookPollError(gen, res.Error, true)
			if !sleepWebhook(stop, 2*time.Second) {
				return
			}
			continue
		}
		obj, _ := res.Result.(map[string]any)
		if obj == nil {
			setWebhookPollError(gen, "控制通道返回的事件格式异常", true)
			if !sleepWebhook(stop, 2*time.Second) {
				return
			}
			continue
		}
		respEpoch := strField(obj, "epoch")
		webhookDaemon.mu.Lock()
		if webhookDaemon.gen == gen {
			webhookDaemon.status.Connected = true
			webhookDaemon.status.LastPollAt = now
			webhookDaemon.status.LastError = ""
		}
		webhookDaemon.mu.Unlock()

		if changed, _ := obj["epoch_changed"].(bool); changed {
			newHead := int64(toFloat(obj["next_event_id"], 0))
			payload := map[string]any{
				"type":           "epoch_changed",
				"epoch":          respEpoch,
				"previous_epoch": epoch,
				"next_event_id":  newHead,
			}
			entry := deliverWebhook(target, token, secret, payload, WebhookDelivery{Kind: "epoch_changed"}, 5)
			recordWebhookDelivery(gen, entry)
			if webhookStopped(stop) {
				return
			}
			if !entry.OK {
				if !sleepWebhook(stop, 5*time.Second) {
					return
				}
				continue
			}
			epoch = respEpoch
			if cursor == 0 || newHead < cursor {
				cursor = newHead
			}
			updateWebhookCursor(gen, cursor, epoch)
			continue
		}
		if respEpoch != "" {
			epoch = respEpoch
		}
		updateWebhookCursor(gen, cursor, epoch)

		events, _ := obj["events"].([]any)
		if len(events) == 0 {
			if next, ok := obj["next_event_id"]; ok && cursor == 0 {
				cursor = int64(toFloat(next, 0))
				updateWebhookCursor(gen, cursor, epoch)
			}
			continue
		}
		nextID := int64(toFloat(obj["next_event_id"], float64(cursor)))
		selected := make([]any, 0, len(events))
		seenTypes := map[string]bool{}
		eventTypes := make([]string, 0, 4)
		for _, raw := range events {
			ev, ok := raw.(map[string]any)
			if !ok {
				continue
			}
			evType := strField(ev, "type")
			if len(filter) > 0 && !filter[evType] {
				continue
			}
			selected = append(selected, ev)
			if evType != "" && !seenTypes[evType] {
				seenTypes[evType] = true
				eventTypes = append(eventTypes, evType)
			}
		}
		filteredOut := len(events) - len(selected)
		if len(selected) == 0 {
			cursor = nextID
			updateWebhookCursor(gen, cursor, epoch)
			continue
		}
		payload := map[string]any{
			"events":        selected,
			"count":         len(selected),
			"filtered_out":  filteredOut,
			"next_event_id": nextID,
			"epoch":         epoch,
			"dropped_count": int64(toFloat(obj["dropped_count"], 0)),
		}
		meta := WebhookDelivery{
			Kind:        "events",
			EventCount:  len(selected),
			EventTypes:  eventTypes,
			FilteredOut: filteredOut,
			NextEventID: nextID,
		}
		entry := deliverWebhook(target, token, secret, payload, meta, 5)
		recordWebhookDelivery(gen, entry)
		if webhookStopped(stop) {
			return
		}
		if entry.OK {
			cursor = nextID
			updateWebhookCursor(gen, cursor, epoch)
		} else if !sleepWebhook(stop, 5*time.Second) {
			return
		}
	}
}

// sendWebhookTest 发送一条测试事件（单次尝试，不重试），并写入投递记录。
func sendWebhookTest(text string) (WebhookDelivery, error) {
	settings := readWebhookSettings()
	target, token, secret := settings.rawURL, settings.token, settings.secret
	if target == "" {
		return WebhookDelivery{}, fmt.Errorf("未配置 Webhook 推送地址（可在「Webhook」页面或 config.json 中设置）")
	}
	text = strings.TrimSpace(text)
	if text == "" {
		text = "Test event from tdesktop-mcp-dashboard"
	}
	now := time.Now().Unix()
	payload := map[string]any{
		"test": true,
		"events": []any{
			map[string]any{
				"event_id": 0,
				"type":     "test",
				"ts":       now,
				"message": map[string]any{
					"message_id": 0,
					"date":       now,
					"out":        false,
					"text":       text,
				},
			},
		},
		"count":         1,
		"filtered_out":  0,
		"next_event_id": 0,
		"epoch":         "test",
		"dropped_count": 0,
		"source":        "tdesktop-mcp-dashboard",
	}
	meta := WebhookDelivery{
		Kind:       "test",
		EventCount: 1,
		EventTypes: []string{"test"},
	}
	entry := deliverWebhook(target, token, secret, payload, meta, 1)
	recordWebhookDelivery(0, entry)
	return entry, nil
}

func validateWebhookURL(raw string) error {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return fmt.Errorf("推送地址必须是 http:// 或 https:// 开头的完整 URL")
	}
	return nil
}

type webhookConfigRequest struct {
	URL         *string `json:"url"`
	Token       *string `json:"token"`
	Secret      *string `json:"secret"`
	Events      *string `json:"events"`
	ClearToken  bool    `json:"clear_token"`
	ClearSecret bool    `json:"clear_secret"`
}

// handleWebhookConfig 把 Webhook 配置写入 config.json 并立即重载后台转发线程。
func handleWebhookConfig(c *gin.Context) {
	var req webhookConfigRequest
	if !bindJSON(c, &req) {
		return
	}
	updates := map[string]any{}
	if req.URL != nil {
		raw := strings.TrimSpace(*req.URL)
		if raw != "" {
			if err := validateWebhookURL(raw); err != nil {
				jsonError(c, http.StatusBadRequest, err.Error())
				return
			}
		}
		// 页面回显的是脱敏 URL（userinfo 被替换为 ***），未修改时保留原值
		existing := strings.TrimSpace(loadFileConfig().WebhookURL)
		if raw == "" || raw != displayWebhookURL(existing) || raw == existing {
			updates["webhook_url"] = raw
		}
	}
	if req.ClearToken {
		updates["webhook_token"] = ""
	} else if req.Token != nil && strings.TrimSpace(*req.Token) != "" {
		updates["webhook_token"] = strings.TrimSpace(*req.Token)
	}
	if req.ClearSecret {
		updates["webhook_secret"] = ""
	} else if req.Secret != nil && strings.TrimSpace(*req.Secret) != "" {
		updates["webhook_secret"] = strings.TrimSpace(*req.Secret)
	}
	if req.Events != nil {
		updates["webhook_events"] = normalizeWebhookEvents(*req.Events)
	}
	saveFileConfig(updates)
	reloadWebhookForwarder()
	c.JSON(http.StatusOK, webhookSnapshot(100))
}

func webhookSnapshot(limit int) gin.H {
	webhookDaemon.mu.Lock()
	status := webhookDaemon.status
	webhookDaemon.mu.Unlock()
	path := ""
	webhookDeliveries.mu.Lock()
	path = webhookDeliveries.path
	webhookDeliveries.mu.Unlock()
	return gin.H{
		"ok":               true,
		"config":           webhookConfigSnapshot(),
		"daemon":           status,
		"deliveries":       webhookDeliveries.list(limit),
		"deliveries_total": webhookDeliveries.count(),
		"file":             path,
		"generated_at":     float64(time.Now().UnixNano()) / 1e9,
	}
}

func handleWebhookGet(c *gin.Context) {
	limit := 50
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			limit = n
		}
	}
	c.JSON(http.StatusOK, webhookSnapshot(limit))
}

func handleWebhookTest(c *gin.Context) {
	var req struct {
		Text string `json:"text"`
	}
	if !bindJSON(c, &req) {
		return
	}
	entry, err := sendWebhookTest(req.Text)
	if err != nil {
		jsonError(c, http.StatusBadRequest, err.Error())
		return
	}
	if !entry.OK {
		c.JSON(http.StatusOK, gin.H{"ok": false, "error": entry.Error, "delivery": entry})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "delivery": entry})
}

func handleWebhookClear(c *gin.Context) {
	webhookDeliveries.clear()
	webhookDaemon.mu.Lock()
	webhookDaemon.status.Delivered = 0
	webhookDaemon.status.Failed = 0
	webhookDaemon.status.EventsForwarded = 0
	webhookDaemon.status.LastDeliveryAt = 0
	webhookDaemon.mu.Unlock()
	c.JSON(http.StatusOK, gin.H{"ok": true})
}
