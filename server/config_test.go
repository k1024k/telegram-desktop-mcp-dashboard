package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// withTempConfig 把 configPath 指向临时目录并清空全局告警状态，测试结束后还原。
func withTempConfig(t *testing.T) string {
	t.Helper()
	oldPath := configPath
	configPath = filepath.Join(t.TempDir(), "config.json")
	configMu.Lock()
	configMu.Unlock()
	clearConfigWarning()
	t.Cleanup(func() {
		configPath = oldPath
		clearConfigWarning()
	})
	return configPath
}

func TestStripBOM(t *testing.T) {
	cases := []struct {
		name string
		in   []byte
		want string
	}{
		{"with BOM", append([]byte{0xEF, 0xBB, 0xBF}, []byte(`{"host":"127.0.0.1"}`)...), `{"host":"127.0.0.1"}`},
		{"without BOM", []byte(`{"host":"127.0.0.1"}`), `{"host":"127.0.0.1"}`},
		{"empty", []byte{}, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := string(stripBOM(tc.in)); got != tc.want {
				t.Fatalf("stripBOM() = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestLoadFileConfigWithBOM(t *testing.T) {
	path := withTempConfig(t)
	raw := append([]byte{0xEF, 0xBB, 0xBF}, []byte(`{"host":"0.0.0.0","port":9001,"token":"abc","project_dir":"/tmp/proj"}`)...)
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	cfg := loadFileConfig()
	if cfg.Host != "0.0.0.0" || cfg.Port != 9001 || cfg.Token != "abc" || cfg.ProjectDir != "/tmp/proj" {
		t.Fatalf("unexpected config: %+v", cfg)
	}
	if warning, _ := configWarningSnapshot(); warning != "" {
		t.Fatalf("unexpected warning for valid config: %q", warning)
	}
}

func TestLoadFileConfigInvalidJSONBacksUp(t *testing.T) {
	path := withTempConfig(t)
	broken := []byte(`{"host": "127.0.0.1", "port": `)
	if err := os.WriteFile(path, broken, 0o600); err != nil {
		t.Fatal(err)
	}
	cfg := loadFileConfig()
	if cfg.Port != 8780 || cfg.Host != "127.0.0.1" {
		t.Fatalf("expected default host/port fallback, got %+v", cfg)
	}
	warning, backup := configWarningSnapshot()
	if warning == "" {
		t.Fatal("expected config warning for invalid JSON")
	}
	if backup != path+".bak" {
		t.Fatalf("backup path = %q, want %q", backup, path+".bak")
	}
	saved, err := os.ReadFile(backup)
	if err != nil {
		t.Fatalf("backup file missing: %v", err)
	}
	if string(saved) != string(broken) {
		t.Fatalf("backup content = %q, want original bytes", string(saved))
	}
}

func TestLoadFileConfigEmptyFileUsesDefaults(t *testing.T) {
	path := withTempConfig(t)
	if err := os.WriteFile(path, []byte("  \n"), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg := loadFileConfig()
	if cfg.Host != "127.0.0.1" || cfg.Port != 8780 {
		t.Fatalf("expected defaults, got %+v", cfg)
	}
	if warning, _ := configWarningSnapshot(); warning != "" {
		t.Fatalf("empty file should not warn, got %q", warning)
	}
}

func TestWriteFileConfigPreservesUnknownFields(t *testing.T) {
	path := withTempConfig(t)
	rawMap := map[string]any{"custom_flag": true, "nested": map[string]any{"k": "v"}}
	cfg := FileConfig{Host: "127.0.0.1", Port: 8780, ProjectDir: "/tmp/proj", Token: "tok"}
	if err := writeFileConfigLocked(cfg, rawMap); err != nil {
		t.Fatalf("writeFileConfigLocked: %v", err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var decoded map[string]any
	if err := json.Unmarshal(data, &decoded); err != nil {
		t.Fatalf("written config is not valid JSON: %v", err)
	}
	if decoded["custom_flag"] != true {
		t.Fatalf("unknown field lost: %v", decoded["custom_flag"])
	}
	if decoded["token"] != "tok" || decoded["port"].(float64) != 8780 {
		t.Fatalf("known fields not written: %+v", decoded)
	}
	if _, err := os.Stat(path + ".tmp"); !os.IsNotExist(err) {
		t.Fatalf("temp file should be removed after atomic rename, stat err=%v", err)
	}
	if warning, _ := configWarningSnapshot(); warning != "" {
		t.Fatalf("warning should be cleared after successful save, got %q", warning)
	}
}

func TestSaveFileConfigMergesUpdatesAndPreservesUnknown(t *testing.T) {
	path := withTempConfig(t)
	initial := `{"host":"127.0.0.1","port":8780,"project_dir":"/tmp/proj","token":"old","extra_key":"keep-me"}`
	if err := os.WriteFile(path, []byte(initial), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg := saveFileConfig(map[string]any{
		"token":          "  new-token  ",
		"port":           float64(8899),
		"webhook_events": "new_message, message_edited,new_message",
		"unknown_update": "ignored",
	})
	if cfg.Token != "new-token" || cfg.Port != 8899 {
		t.Fatalf("updates not applied: %+v", cfg)
	}
	if cfg.WebhookEvents != "new_message,message_edited" {
		t.Fatalf("webhook_events not normalized: %q", cfg.WebhookEvents)
	}
	reloaded := loadFileConfig()
	if reloaded.Token != "new-token" || reloaded.Port != 8899 {
		t.Fatalf("saved config not reloadable: %+v", reloaded)
	}
	data, _ := os.ReadFile(path)
	var decoded map[string]any
	if err := json.Unmarshal(data, &decoded); err != nil {
		t.Fatal(err)
	}
	if decoded["extra_key"] != "keep-me" {
		t.Fatalf("unknown field lost after save: %+v", decoded)
	}
	if _, exists := decoded["unknown_update"]; exists {
		t.Fatalf("unsupported update key should not be persisted: %+v", decoded)
	}
}

func TestSaveFileConfigDefaultsHostAndPort(t *testing.T) {
	withTempConfig(t)
	cfg := saveFileConfig(map[string]any{"host": "  ", "port": 0, "project_dir": "/tmp/proj"})
	if cfg.Host != "127.0.0.1" || cfg.Port != 8780 {
		t.Fatalf("expected default host/port, got %+v", cfg)
	}
}

func TestEnsureFileConfigCreatesMissingFile(t *testing.T) {
	path := withTempConfig(t)
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("precondition failed: config should not exist, err=%v", err)
	}
	cfg := ensureFileConfig()
	if cfg.Host != "127.0.0.1" || cfg.Port != 8780 {
		t.Fatalf("unexpected cfg: %+v", cfg)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("config.json was not created: %v", err)
	}
}

func TestSplitCommandLine(t *testing.T) {
	cases := []struct {
		in   string
		want []string
	}{
		{"", nil},
		{"-workdir /tmp/a -noupdate", []string{"-workdir", "/tmp/a", "-noupdate"}},
		{`-workdir "D:/My Folder/tdata" -noupdate`, []string{"-workdir", "D:/My Folder/tdata", "-noupdate"}},
		{"  -a\t-b\n-c  ", []string{"-a", "-b", "-c"}},
		{`-x "a b" -y`, []string{"-x", "a b", "-y"}},
	}
	for _, tc := range cases {
		got := splitCommandLine(tc.in)
		if len(got) != len(tc.want) {
			t.Fatalf("splitCommandLine(%q) = %#v, want %#v", tc.in, got, tc.want)
		}
		for i := range got {
			if got[i] != tc.want[i] {
				t.Fatalf("splitCommandLine(%q) = %#v, want %#v", tc.in, got, tc.want)
			}
		}
	}
}

func TestQuoteArgAndDefaultTelegramArgs(t *testing.T) {
	if got := quoteArg(""); got != `""` {
		t.Fatalf("quoteArg(empty) = %q", got)
	}
	if got := quoteArg("-noupdate"); got != "-noupdate" {
		t.Fatalf("quoteArg(simple) = %q", got)
	}
	if got := quoteArg("D:/My Folder/tdata"); got != `"D:/My Folder/tdata"` {
		t.Fatalf("quoteArg(space) = %q", got)
	}
	if got := defaultTelegramArgs(""); got != "-noupdate" {
		t.Fatalf("defaultTelegramArgs(empty) = %q", got)
	}
	got := defaultTelegramArgs("D:/My Folder/tdata")
	if got != `-workdir "D:/My Folder/tdata" -noupdate` {
		t.Fatalf("defaultTelegramArgs(space) = %q", got)
	}
	args := splitCommandLine(got)
	if len(args) != 3 || args[0] != "-workdir" || args[1] != "D:/My Folder/tdata" || args[2] != "-noupdate" {
		t.Fatalf("round trip failed: %#v", args)
	}
	if !strings.Contains(got, "-noupdate") {
		t.Fatalf("missing -noupdate in %q", got)
	}
}
