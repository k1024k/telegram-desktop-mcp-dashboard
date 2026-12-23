package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPercentile(t *testing.T) {
	if got := percentile(nil, 0.95); got != 0 {
		t.Fatalf("percentile(nil) = %v, want 0", got)
	}
	values := []float64{10, 20, 30, 40, 50}
	cases := []struct {
		p    float64
		want float64
	}{
		{0, 10},
		{0.5, 30},
		{1, 50},
		{0.95, 50},
	}
	for _, tc := range cases {
		if got := percentile(values, tc.p); got != tc.want {
			t.Fatalf("percentile(%v, %v) = %v, want %v", values, tc.p, got, tc.want)
		}
	}
	if got := percentile([]float64{42}, 0.5); got != 42 {
		t.Fatalf("single value percentile = %v, want 42", got)
	}
}

func TestAuditLogRefreshIncrementalAndRotation(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "audit.jsonl")
	line1 := `{"ts":1700000000,"command":"get_me","ok":true,"duration_ms":12}` + "\n"
	line2 := `{"ts":1700000001,"command":"list_chats","ok":false,"duration_ms":30}` + "\n"
	if err := os.WriteFile(path, []byte(line1), 0o600); err != nil {
		t.Fatal(err)
	}
	var log AuditLog
	first := log.refresh(path)
	if len(first) != 1 || first[0].Command != "get_me" || !first[0].OK {
		t.Fatalf("unexpected first refresh: %+v", first)
	}
	// 追加一行后应只解析新增内容
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.WriteString(line2); err != nil {
		t.Fatal(err)
	}
	_ = f.Close()
	second := log.refresh(path)
	if len(second) != 2 || second[1].Command != "list_chats" || second[1].OK {
		t.Fatalf("unexpected incremental refresh: %+v", second)
	}
	// 文件被轮转（变短）后应重新读取
	if err := os.WriteFile(path, []byte(line2), 0o600); err != nil {
		t.Fatal(err)
	}
	rotated := log.refresh(path)
	if len(rotated) != 1 || rotated[0].Command != "list_chats" {
		t.Fatalf("unexpected refresh after rotation: %+v", rotated)
	}
}

func TestNormalizeWebhookEvents(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"", ""},
		{"new_message,message_edited", "new_message,message_edited"},
		{"new_message, message_edited,new_message", "new_message,message_edited"},
	}
	for _, tc := range cases {
		if got := normalizeWebhookEvents(tc.in); got != tc.want {
			t.Fatalf("normalizeWebhookEvents(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}
