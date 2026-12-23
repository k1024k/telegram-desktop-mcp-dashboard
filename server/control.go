package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// ControlResponse 是 /api/control 的返回结构，字段与控制通道 / sidecar 桥保持一致。
type ControlResponse struct {
	OK         bool    `json:"ok"`
	Result     any     `json:"result,omitempty"`
	Error      string  `json:"error,omitempty"`
	HTTPStatus int     `json:"http_status,omitempty"`
	DurationMS float64 `json:"duration_ms"`
}

// HealthResponse 是 /api/health 的返回结构。
type HealthResponse struct {
	OK        bool    `json:"ok"`
	Service   string  `json:"service,omitempty"`
	Version   string  `json:"version,omitempty"`
	URL       string  `json:"url"`
	LatencyMS float64 `json:"latency_ms"`
	Error     string  `json:"error,omitempty"`
}

func msSince(start time.Time) float64 {
	return float64(time.Since(start).Microseconds()) / 1000.0
}

// friendlyDialError 把底层连接错误转成更易读的中文提示。
func friendlyDialError(err error, target string) string {
	lower := strings.ToLower(err.Error())
	switch {
	case strings.Contains(lower, "connectex") || strings.Contains(lower, "connection refused") || strings.Contains(lower, "actively refused"):
		return fmt.Sprintf("无法连接控制通道 %s（连接被拒绝：Telegram Desktop 未启动，或端口/工作目录不匹配）", target)
	case strings.Contains(lower, "timeout") || strings.Contains(lower, "deadline exceeded"):
		return fmt.Sprintf("连接控制通道 %s 超时", target)
	default:
		return fmt.Sprintf("无法连接控制通道 %s: %v", target, err)
	}
}

func controlCall(command string, args map[string]any, timeout time.Duration) ControlResponse {
	eff := effective()
	start := time.Now()
	if args == nil {
		args = map[string]any{}
	}
	payload, err := json.Marshal(map[string]any{"command": command, "args": args})
	if err != nil {
		return ControlResponse{OK: false, Error: "参数序列化失败: " + err.Error(), DurationMS: msSince(start)}
	}
	req, err := http.NewRequest(http.MethodPost, eff.ControlURL, bytes.NewReader(payload))
	if err != nil {
		return ControlResponse{OK: false, Error: "构造控制通道请求失败: " + err.Error(), DurationMS: msSince(start)}
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	if eff.Token != "" {
		req.Header.Set("Authorization", "Bearer "+eff.Token)
	}

	client := &http.Client{Timeout: timeout}
	resp, err := client.Do(req)
	if err != nil {
		return ControlResponse{
			OK:         false,
			Error:      friendlyDialError(err, eff.ControlURL),
			DurationMS: msSince(start),
		}
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 32<<20))

	if resp.StatusCode >= 400 {
		detail := strings.TrimSpace(string(body))
		if len(detail) > 300 {
			detail = detail[:300]
		}
		hint := ""
		switch resp.StatusCode {
		case http.StatusUnauthorized:
			hint = "（Token 与控制通道不一致或未配置）"
		case http.StatusForbidden:
			hint = "（Host 校验失败）"
		case http.StatusUnsupportedMediaType:
			hint = "（Content-Type 不被接受）"
		}
		return ControlResponse{
			OK:         false,
			Error:      fmt.Sprintf("控制通道 HTTP %d: %s%s", resp.StatusCode, detail, hint),
			HTTPStatus: resp.StatusCode,
			DurationMS: msSince(start),
		}
	}

	var decoded map[string]any
	if err := json.Unmarshal(body, &decoded); err != nil {
		return ControlResponse{OK: false, Error: "控制通道返回非法 JSON: " + err.Error(), HTTPStatus: resp.StatusCode, DurationMS: msSince(start)}
	}
	if ok, _ := decoded["ok"].(bool); ok {
		return ControlResponse{OK: true, Result: decoded["result"], HTTPStatus: resp.StatusCode, DurationMS: msSince(start)}
	}
	errText, _ := decoded["error"].(string)
	if errText == "" {
		errText = "Telegram Desktop 返回错误"
	}
	return ControlResponse{OK: false, Error: errText, HTTPStatus: resp.StatusCode, DurationMS: msSince(start)}
}

func controlHealth() HealthResponse {
	eff := effective()
	start := time.Now()
	client := &http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get(eff.HealthURL)
	if err != nil {
		return HealthResponse{OK: false, URL: eff.HealthURL, LatencyMS: msSince(start), Error: friendlyDialError(err, eff.HealthURL)}
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	var decoded struct {
		OK      bool   `json:"ok"`
		Service string `json:"service"`
		Version string `json:"version"`
	}
	if err := json.Unmarshal(body, &decoded); err != nil {
		return HealthResponse{OK: false, URL: eff.HealthURL, LatencyMS: msSince(start), Error: "健康检查返回非法 JSON"}
	}
	return HealthResponse{
		OK:        decoded.OK && resp.StatusCode < 400,
		Service:   decoded.Service,
		Version:   decoded.Version,
		URL:       eff.HealthURL,
		LatencyMS: msSince(start),
	}
}
