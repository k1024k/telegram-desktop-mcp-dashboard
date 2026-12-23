package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type sidecarCall struct {
	Method string
	Params map[string]any
}

type limitedBuffer struct {
	buf   bytes.Buffer
	limit int
}

func (l *limitedBuffer) Write(p []byte) (int, error) {
	if l.buf.Len() < l.limit {
		remaining := l.limit - l.buf.Len()
		if len(p) > remaining {
			l.buf.Write(p[:remaining])
		} else {
			l.buf.Write(p)
		}
	}
	return len(p), nil
}

func (l *limitedBuffer) String() string { return strings.TrimSpace(l.buf.String()) }

func setEnv(env []string, key, value string) []string {
	prefix := key + "="
	for i, kv := range env {
		if len(kv) >= len(prefix) && strings.EqualFold(kv[:len(prefix)], prefix) {
			env[i] = prefix + value
			return env
		}
	}
	return append(env, prefix+value)
}

func unsetEnv(env []string, key string) []string {
	prefix := key + "="
	out := env[:0]
	for _, kv := range env {
		if len(kv) >= len(prefix) && strings.EqualFold(kv[:len(prefix)], prefix) {
			continue
		}
		out = append(out, kv)
	}
	return out
}

func jsonIDMatches(value any, id int) bool {
	switch v := value.(type) {
	case float64:
		return int(v) == id && v == float64(id)
	case int:
		return v == id
	case json.Number:
		n, err := v.Int64()
		return err == nil && int(n) == id
	case string:
		return v == fmt.Sprintf("%d", id)
	}
	return false
}

// runSidecar 启动一次 sidecar 子进程，完成 initialize 握手后顺序执行 calls。
func runSidecar(calls []sidecarCall, timeout time.Duration) (map[string]any, []any, error) {
	eff := effective()
	if _, err := os.Stat(eff.SidecarScript); err != nil {
		return nil, nil, fmt.Errorf("找不到 sidecar 脚本: %s", eff.SidecarScript)
	}

	env := os.Environ()
	env = setEnv(env, "TDESKTOP_CONTROL_URL", eff.ControlURL)
	env = setEnv(env, "PYTHONIOENCODING", "utf-8")
	env = setEnv(env, "PYTHONUTF8", "1")
	env = unsetEnv(env, "TDESKTOP_MCP_DEBUG")
	if eff.Token != "" {
		env = setEnv(env, "TDESKTOP_MCP_TOKEN", eff.Token)
	} else {
		env = unsetEnv(env, "TDESKTOP_MCP_TOKEN")
	}

	cmd := exec.Command(eff.SidecarPython, "-X", "utf8", eff.SidecarScript)
	cmd.Dir = filepath.Dir(eff.SidecarScript)
	cmd.Env = env
	stderr := &limitedBuffer{limit: 4096}
	cmd.Stderr = stderr
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, nil, fmt.Errorf("无法创建 sidecar stdin: %v", err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, nil, fmt.Errorf("无法创建 sidecar stdout: %v", err)
	}
	if err := cmd.Start(); err != nil {
		return nil, nil, fmt.Errorf("无法启动 sidecar（%s）: %v", eff.SidecarPython, err)
	}

	done := make(chan struct{})
	lines := make(chan []byte, 64)
	go func() {
		defer close(lines)
		reader := bufio.NewReaderSize(stdout, 1<<20)
		for {
			line, readErr := reader.ReadBytes('\n')
			if len(line) > 0 {
				select {
				case lines <- line:
				case <-done:
					return
				}
			}
			if readErr != nil {
				return
			}
		}
	}()

	defer func() {
		close(done)
		_ = stdin.Close()
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		_ = cmd.Wait()
	}()

	deadline := time.Now().Add(timeout)

	send := func(message map[string]any) error {
		data, err := json.Marshal(message)
		if err != nil {
			return err
		}
		data = append(data, '\n')
		if _, err := stdin.Write(data); err != nil {
			return fmt.Errorf("向 sidecar 写入失败: %v", err)
		}
		return nil
	}

	waitForID := func(id int, dl time.Time) (map[string]any, error) {
		for {
			remaining := time.Until(dl)
			if remaining <= 0 {
				return nil, fmt.Errorf("sidecar 响应超时")
			}
			timer := time.NewTimer(remaining)
			select {
			case raw, ok := <-lines:
				timer.Stop()
				if !ok {
					detail := stderr.String()
					if detail != "" {
						return nil, fmt.Errorf("sidecar 进程已退出: %s", detail)
					}
					return nil, fmt.Errorf("sidecar 进程已退出")
				}
				text := strings.TrimSpace(string(raw))
				if text == "" {
					continue
				}
				var message map[string]any
				if err := json.Unmarshal([]byte(text), &message); err != nil {
					continue
				}
				if idValue, exists := message["id"]; exists && jsonIDMatches(idValue, id) {
					return message, nil
				}
			case <-timer.C:
				return nil, fmt.Errorf("sidecar 响应超时")
			}
		}
	}

	initDeadline := time.Now().Add(15 * time.Second)
	if initDeadline.After(deadline) {
		initDeadline = deadline
	}
	if err := send(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "initialize",
		"params": map[string]any{
			"protocolVersion": "2025-03-26",
			"capabilities":    map[string]any{},
			"clientInfo":      map[string]any{"name": "tdesktop-mcp-dashboard", "version": version},
		},
	}); err != nil {
		return nil, nil, err
	}
	initMessage, err := waitForID(1, initDeadline)
	if err != nil {
		return nil, nil, err
	}
	if errObj, has := initMessage["error"]; has && errObj != nil {
		return nil, nil, fmt.Errorf("sidecar initialize 失败: %v", errObj)
	}
	if err := send(map[string]any{"jsonrpc": "2.0", "method": "notifications/initialized"}); err != nil {
		return nil, nil, err
	}

	results := make([]any, 0, len(calls))
	for index, call := range calls {
		requestID := index + 2
		params := call.Params
		if params == nil {
			params = map[string]any{}
		}
		if err := send(map[string]any{"jsonrpc": "2.0", "id": requestID, "method": call.Method, "params": params}); err != nil {
			return nil, nil, err
		}
		message, err := waitForID(requestID, deadline)
		if err != nil {
			return nil, nil, err
		}
		if errObj, has := message["error"]; has && errObj != nil {
			detail := fmt.Sprint(errObj)
			if obj, ok := errObj.(map[string]any); ok {
				if msg, ok := obj["message"].(string); ok && msg != "" {
					detail = msg
				}
			}
			return nil, nil, fmt.Errorf("sidecar %s 失败: %s", call.Method, detail)
		}
		results = append(results, message["result"])
	}

	initResult, _ := initMessage["result"].(map[string]any)
	return initResult, results, nil
}

// McpCallResponse 是 /api/mcp/call 的返回结构。
type McpCallResponse struct {
	OK                bool    `json:"ok"`
	Name              string  `json:"name"`
	IsError           bool    `json:"isError"`
	StructuredContent any     `json:"structuredContent"`
	Text              string  `json:"text"`
	Content           any     `json:"content"`
	Error             string  `json:"error,omitempty"`
	ElapsedMS         float64 `json:"elapsed_ms"`
}

func mcpCall(name string, arguments map[string]any, timeout time.Duration) McpCallResponse {
	start := time.Now()
	resp := McpCallResponse{Name: name}
	name = strings.TrimSpace(name)
	if name == "" {
		resp.Error = "缺少工具名 name"
		resp.ElapsedMS = msSince(start)
		return resp
	}
	resp.Name = name
	if arguments == nil {
		arguments = map[string]any{}
	}
	_, results, err := runSidecar([]sidecarCall{{Method: "tools/call", Params: map[string]any{"name": name, "arguments": arguments}}}, timeout)
	if err != nil {
		resp.OK = false
		resp.IsError = true
		resp.Error = err.Error()
		resp.ElapsedMS = msSince(start)
		return resp
	}
	result, _ := results[0].(map[string]any)
	if result == nil {
		result = map[string]any{}
	}
	resp.Content = result["content"]
	var texts []string
	if items, ok := result["content"].([]any); ok {
		for _, item := range items {
			if obj, ok := item.(map[string]any); ok {
				if typ, _ := obj["type"].(string); typ == "text" {
					if text, ok := obj["text"].(string); ok {
						texts = append(texts, text)
					}
				}
			}
		}
	}
	resp.Text = strings.Join(texts, "\n")
	resp.IsError, _ = result["isError"].(bool)
	resp.StructuredContent = result["structuredContent"]
	if resp.StructuredContent == nil && resp.Text != "" {
		var parsed any
		if json.Unmarshal([]byte(resp.Text), &parsed) == nil {
			resp.StructuredContent = parsed
		}
	}
	resp.OK = !resp.IsError
	if resp.IsError {
		resp.Error = resp.Text
		if resp.Error == "" {
			resp.Error = "工具执行失败"
		}
	}
	resp.ElapsedMS = msSince(start)
	return resp
}

// ToolCatalog 是 sidecar 暴露的 MCP 目录（工具 / 资源 / 提示词）。
type ToolCatalog struct {
	Server            map[string]any `json:"server"`
	Protocol          string         `json:"protocol"`
	Instructions      string         `json:"instructions"`
	Tools             []any          `json:"tools"`
	Resources         []any          `json:"resources"`
	ResourceTemplates []any          `json:"resource_templates"`
	Prompts           []any          `json:"prompts"`
	FetchedAt         float64        `json:"fetched_at"`
}

var (
	catalogMu    sync.Mutex
	catalogCache *ToolCatalog
	catalogTime  time.Time
)

func resetCatalog() {
	catalogMu.Lock()
	catalogCache = nil
	catalogTime = time.Time{}
	catalogMu.Unlock()
}

func getCatalog(force bool) (*ToolCatalog, error) {
	catalogMu.Lock()
	defer catalogMu.Unlock()
	if !force && catalogCache != nil && time.Since(catalogTime) < 5*time.Minute {
		return catalogCache, nil
	}
	initResult, results, err := runSidecar([]sidecarCall{
		{Method: "tools/list"},
		{Method: "resources/list"},
		{Method: "resources/templates/list"},
		{Method: "prompts/list"},
	}, 25*time.Second)
	if err != nil {
		return nil, err
	}
	catalog := &ToolCatalog{FetchedAt: float64(time.Now().UnixNano()) / 1e9}
	if initResult != nil {
		if server, ok := initResult["serverInfo"].(map[string]any); ok {
			catalog.Server = server
		}
		if protocol, ok := initResult["protocolVersion"].(string); ok {
			catalog.Protocol = protocol
		}
		if instructions, ok := initResult["instructions"].(string); ok {
			catalog.Instructions = instructions
		}
	}
	sliceFrom := func(index int, key string) []any {
		if index >= len(results) {
			return []any{}
		}
		obj, ok := results[index].(map[string]any)
		if !ok {
			return []any{}
		}
		list, ok := obj[key].([]any)
		if !ok {
			return []any{}
		}
		return list
	}
	catalog.Tools = sliceFrom(0, "tools")
	catalog.Resources = sliceFrom(1, "resources")
	catalog.ResourceTemplates = sliceFrom(2, "resourceTemplates")
	catalog.Prompts = sliceFrom(3, "prompts")
	catalogCache = catalog
	catalogTime = time.Now()
	return catalog, nil
}
