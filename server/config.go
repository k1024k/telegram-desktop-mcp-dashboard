package main

import (
	"bytes"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

// FileConfig 是 config.json 的结构，字段与前端设置面板一一对应。
type FileConfig struct {
	Host          string `json:"host"`
	Port          int    `json:"port"`
	ProjectDir    string `json:"project_dir"`
	ControlURL    string `json:"control_url"`
	Token         string `json:"token"`
	PortFile      string `json:"port_file"`
	Workdir       string `json:"workdir"`
	SidecarScript string `json:"sidecar_script"`
	SidecarPython string `json:"sidecar_python"`
	TelegramExe   string `json:"telegram_exe"`
	TelegramArgs  string `json:"telegram_args"`
	WebhookURL    string `json:"webhook_url"`
	WebhookToken  string `json:"webhook_token"`
	WebhookSecret string `json:"webhook_secret"`
	WebhookEvents string `json:"webhook_events"`
}

var (
	configPath = "config.json"
	configMu   sync.Mutex

	configWarnMu  sync.Mutex
	configWarning string
	configBackup  string
	configWarnSig string
)

const defaultProjectDir = "D:/telegram-desktop-mcp"

func defaultFileConfig() FileConfig {
	projectDir := defaultProjectDir
	if st, err := os.Stat(projectDir); err != nil || !st.IsDir() {
		if wd, err := os.Getwd(); err == nil {
			projectDir = filepath.Join(filepath.Dir(wd), "telegram-desktop-mcp")
		}
	}
	return FileConfig{Host: "127.0.0.1", Port: 8780, ProjectDir: projectDir}
}

func stripBOM(data []byte) []byte {
	return bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})
}

func configBackupPath() string {
	return configPath + ".bak"
}

func backupInvalidConfig(raw []byte, cause error) {
	sum := sha1.Sum(raw)
	sig := hex.EncodeToString(sum[:])
	configWarnMu.Lock()
	defer configWarnMu.Unlock()
	if configWarnSig == sig {
		return
	}
	backup := configBackupPath()
	if err := os.WriteFile(backup, raw, 0o600); err == nil {
		configBackup = backup
	}
	configWarning = fmt.Sprintf("config.json 不是合法 JSON（%v），已备份到 %s 并回退为默认配置", cause, backup)
	configWarnSig = sig
}

func clearConfigWarning() {
	configWarnMu.Lock()
	defer configWarnMu.Unlock()
	if configWarnSig == "" && configWarning == "" && configBackup == "" {
		return
	}
	configWarning = ""
	configBackup = ""
	configWarnSig = ""
}

func setConfigWarning(message, backup string) {
	configWarnMu.Lock()
	defer configWarnMu.Unlock()
	configWarning = message
	configBackup = backup
	configWarnSig = "recovered:" + backup
}

func configWarningSnapshot() (string, string) {
	configWarnMu.Lock()
	defer configWarnMu.Unlock()
	return configWarning, configBackup
}

// loadFileConfig 读取 config.json：容忍 UTF-8 BOM，非法 JSON 时自动备份并回退默认值。
func loadFileConfig() FileConfig {
	cfg := defaultFileConfig()
	if data, err := os.ReadFile(configPath); err == nil {
		clean := bytes.TrimSpace(stripBOM(data))
		if len(clean) > 0 {
			var raw map[string]any
			if jsonErr := json.Unmarshal(clean, &raw); jsonErr != nil {
				backupInvalidConfig(data, jsonErr)
			} else {
				_ = json.Unmarshal(clean, &cfg)
			}
		}
	}
	if cfg.Port <= 0 {
		cfg.Port = 8780
	}
	if strings.TrimSpace(cfg.Host) == "" {
		cfg.Host = "127.0.0.1"
	}
	return cfg
}

// discoverTelegramExe 在项目目录下查找 telegram-mcp（tdesktop）构建出的 Telegram.exe。
func discoverTelegramExe(projectDir string) string {
	projectDir = strings.TrimSpace(projectDir)
	if projectDir == "" {
		return ""
	}
	for _, build := range []string{"Debug", "Release", "RelWithDebInfo", "MinSizeRel"} {
		candidate := filepath.Join(projectDir, "tdesktop", "out", build, "Telegram.exe")
		if st, err := os.Stat(candidate); err == nil && !st.IsDir() {
			return filepath.ToSlash(candidate)
		}
	}
	return ""
}

func writeFileConfigLocked(cfg FileConfig, rawMap map[string]any) error {
	if rawMap == nil {
		rawMap = map[string]any{}
	}
	cfgBytes, err := json.Marshal(cfg)
	if err != nil {
		return err
	}
	var cfgMap map[string]any
	if err := json.Unmarshal(cfgBytes, &cfgMap); err != nil {
		return err
	}
	for key, value := range cfgMap {
		rawMap[key] = value
	}
	data, err := json.MarshalIndent(rawMap, "", "  ")
	if err != nil {
		return err
	}
	dir := filepath.Dir(configPath)
	if dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
	}
	tmp := configPath + ".tmp"
	if err := os.WriteFile(tmp, append(data, '\n'), 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, configPath); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	clearConfigWarning()
	return nil
}

// saveFileConfigLocked 把更新合并进 config.json：保留未知字段、自动补全 Telegram 路径、原子写入。
func saveFileConfigLocked(updates map[string]any) FileConfig {
	cfg := loadFileConfig()
	rawMap := map[string]any{}
	if data, err := os.ReadFile(configPath); err == nil {
		clean := bytes.TrimSpace(stripBOM(data))
		if len(clean) > 0 {
			_ = json.Unmarshal(clean, &rawMap)
		}
	}
	if rawMap == nil {
		rawMap = map[string]any{}
	}
	for key, value := range updates {
		switch key {
		case "host":
			cfg.Host = strings.TrimSpace(fmt.Sprint(value))
		case "port":
			if p, ok := toInt(value); ok && p > 0 {
				cfg.Port = p
			}
		case "project_dir":
			cfg.ProjectDir = strings.TrimSpace(fmt.Sprint(value))
		case "control_url":
			cfg.ControlURL = strings.TrimSpace(fmt.Sprint(value))
		case "token":
			cfg.Token = strings.TrimSpace(fmt.Sprint(value))
		case "port_file":
			cfg.PortFile = strings.TrimSpace(fmt.Sprint(value))
		case "workdir":
			cfg.Workdir = strings.TrimSpace(fmt.Sprint(value))
		case "sidecar_script":
			cfg.SidecarScript = strings.TrimSpace(fmt.Sprint(value))
		case "sidecar_python":
			cfg.SidecarPython = strings.TrimSpace(fmt.Sprint(value))
		case "telegram_exe":
			cfg.TelegramExe = strings.TrimSpace(fmt.Sprint(value))
		case "telegram_args":
			cfg.TelegramArgs = strings.TrimSpace(fmt.Sprint(value))
		case "webhook_url":
			cfg.WebhookURL = strings.TrimSpace(fmt.Sprint(value))
		case "webhook_token":
			cfg.WebhookToken = strings.TrimSpace(fmt.Sprint(value))
		case "webhook_secret":
			cfg.WebhookSecret = strings.TrimSpace(fmt.Sprint(value))
		case "webhook_events":
			cfg.WebhookEvents = normalizeWebhookEvents(fmt.Sprint(value))
		}
	}
	if cfg.Port <= 0 {
		cfg.Port = 8780
	}
	if strings.TrimSpace(cfg.Host) == "" {
		cfg.Host = "127.0.0.1"
	}
	// 留空时自动检测并记录 telegram-mcp 的 Telegram.exe 位置
	if strings.TrimSpace(cfg.TelegramExe) == "" {
		if discovered := discoverTelegramExe(cfg.ProjectDir); discovered != "" {
			cfg.TelegramExe = discovered
		}
	}
	_ = writeFileConfigLocked(cfg, rawMap)
	return cfg
}

func saveFileConfig(updates map[string]any) FileConfig {
	configMu.Lock()
	defer configMu.Unlock()
	return saveFileConfigLocked(updates)
}

// ensureFileConfig 在启动时确保 config.json 存在，并自动记录 telegram-mcp 的 exe 路径。
func ensureFileConfig() FileConfig {
	configMu.Lock()
	defer configMu.Unlock()
	cfg := loadFileConfig()
	warning, backup := configWarningSnapshot()
	updates := map[string]any{}
	if strings.TrimSpace(cfg.TelegramExe) == "" {
		if discovered := discoverTelegramExe(cfg.ProjectDir); discovered != "" {
			updates["telegram_exe"] = discovered
		}
	}
	_, statErr := os.Stat(configPath)
	if len(updates) > 0 || warning != "" {
		cfg = saveFileConfigLocked(updates)
		if warning != "" {
			setConfigWarning(fmt.Sprintf("config.json 原内容不是合法 JSON，已备份到 %s 并重建默认配置", backup), backup)
		}
		return cfg
	}
	if statErr != nil {
		// config.json 不存在：写入一份默认配置
		rawMap := map[string]any{}
		_ = writeFileConfigLocked(cfg, rawMap)
	}
	return cfg
}

// Effective 是合并 config.json、环境变量与自动发现后的有效配置。
type Effective struct {
	FileConfig
	TokenSource string
	ControlPort int
	HealthURL   string
	AuditFile   string
}

func resolvePortFile(cfg FileConfig) string {
	if pf := strings.TrimSpace(cfg.PortFile); pf != "" {
		return pf
	}
	if wd := strings.TrimSpace(cfg.Workdir); wd != "" {
		candidate := filepath.Join(wd, "control_server.json")
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}
	}
	candidate := filepath.Join(cfg.ProjectDir, "test-tdata-run10", "control_server.json")
	if _, err := os.Stat(candidate); err == nil {
		return candidate
	}
	return ""
}

// discoverWorkdir 在项目目录下按端口匹配 control_server.json，选审计日志最新的工作目录。
func discoverWorkdir(projectDir string, port int) string {
	if projectDir == "" {
		return ""
	}
	entries, err := os.ReadDir(projectDir)
	if err != nil {
		return ""
	}
	bestDir := ""
	bestScore := int64(-1)
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		dir := filepath.Join(projectDir, entry.Name())
		raw, err := os.ReadFile(filepath.Join(dir, "control_server.json"))
		if err != nil {
			continue
		}
		var info struct {
			Port int `json:"port"`
		}
		if json.Unmarshal(raw, &info) != nil {
			continue
		}
		if port != 0 && info.Port != 0 && info.Port != port {
			continue
		}
		score := int64(0)
		if st, err := os.Stat(filepath.Join(dir, "control_audit.jsonl")); err == nil {
			score = st.ModTime().UnixNano()
		}
		if score > bestScore {
			bestScore = score
			bestDir = dir
		}
	}
	return bestDir
}

func effectiveTelegramWorkdir(e Effective) string {
	if wd := strings.TrimSpace(e.Workdir); wd != "" {
		return filepath.ToSlash(wd)
	}
	if strings.TrimSpace(e.ProjectDir) == "" {
		return ""
	}
	return filepath.ToSlash(filepath.Join(e.ProjectDir, "test-tdata-run10"))
}

func quoteArg(arg string) string {
	if arg == "" {
		return `""`
	}
	if strings.ContainsAny(arg, " \t\"") && !(strings.HasPrefix(arg, `"`) && strings.HasSuffix(arg, `"`)) {
		return `"` + strings.ReplaceAll(arg, `"`, `\"`) + `"`
	}
	return arg
}

// splitCommandLine 按空格拆分启动参数，支持双引号包裹含空格的路径。
func splitCommandLine(line string) []string {
	var args []string
	var current strings.Builder
	inQuote := false
	hasToken := false
	for _, r := range line {
		switch {
		case r == '"':
			inQuote = !inQuote
			hasToken = true
		case (r == ' ' || r == '\t' || r == '\n' || r == '\r') && !inQuote:
			if hasToken {
				args = append(args, current.String())
				current.Reset()
				hasToken = false
			}
		default:
			current.WriteRune(r)
			hasToken = true
		}
	}
	if hasToken {
		args = append(args, current.String())
	}
	return args
}

func defaultTelegramArgs(workdir string) string {
	args := []string{"-noupdate"}
	if workdir != "" {
		args = append([]string{"-workdir", quoteArg(workdir)}, args...)
	}
	return strings.Join(args, " ")
}

func effective() Effective {
	cfg := loadFileConfig()
	e := Effective{FileConfig: cfg, TokenSource: "none"}
	if strings.TrimSpace(e.Token) != "" {
		e.TokenSource = "config.json"
	}
	if token := strings.TrimSpace(os.Getenv("TDESKTOP_MCP_TOKEN")); token != "" {
		e.Token = token
		e.TokenSource = "env"
	}
	if value := strings.TrimSpace(os.Getenv("TDESKTOP_CONTROL_URL")); value != "" {
		e.ControlURL = value
	}
	if value := strings.TrimSpace(os.Getenv("TDESKTOP_CONTROL_PORT_FILE")); value != "" {
		e.PortFile = value
	}

	if e.SidecarScript == "" && e.ProjectDir != "" {
		e.SidecarScript = filepath.Join(e.ProjectDir, "sidecar", "telegram_mcp_server.py")
	}
	if e.SidecarPython == "" {
		bundled := filepath.Join(e.ProjectDir, "ThirdParty", "python", "Scripts", "python.exe")
		if _, err := os.Stat(bundled); err == nil {
			e.SidecarPython = bundled
		} else {
			e.SidecarPython = "python"
		}
	}

	port := 8797
	if strings.TrimSpace(e.ControlURL) == "" {
		portFile := resolvePortFile(e.FileConfig)
		e.PortFile = portFile
		if portFile != "" {
			if raw, err := os.ReadFile(portFile); err == nil {
				var info struct {
					Port int `json:"port"`
				}
				if json.Unmarshal(raw, &info) == nil && info.Port >= 1 && info.Port <= 65535 {
					port = info.Port
				}
			}
		}
		e.ControlURL = fmt.Sprintf("http://127.0.0.1:%d/control", port)
	} else if parsed, err := url.Parse(e.ControlURL); err == nil && parsed.Port() != "" {
		if p, err := strconv.Atoi(parsed.Port()); err == nil {
			port = p
		}
	}
	e.ControlPort = port

	e.HealthURL = fmt.Sprintf("http://127.0.0.1:%d/health", port)
	if parsed, err := url.Parse(e.ControlURL); err == nil && parsed.Host != "" {
		e.HealthURL = fmt.Sprintf("%s://%s/health", parsed.Scheme, parsed.Host)
	}

	if strings.TrimSpace(e.Workdir) == "" {
		e.Workdir = discoverWorkdir(e.ProjectDir, port)
	}
	if e.Workdir != "" {
		e.AuditFile = filepath.Join(e.Workdir, "control_audit.jsonl")
	}

	if strings.TrimSpace(e.TelegramExe) == "" {
		e.TelegramExe = discoverTelegramExe(e.ProjectDir)
	}
	e.TelegramArgs = strings.TrimSpace(e.TelegramArgs)
	if e.TelegramArgs == "" {
		e.TelegramArgs = defaultTelegramArgs(effectiveTelegramWorkdir(e))
	}
	return e
}

func publicConfig() map[string]any {
	eff := effective()
	fileCfg := loadFileConfig()
	auditExists := false
	if eff.AuditFile != "" {
		if _, err := os.Stat(eff.AuditFile); err == nil {
			auditExists = true
		}
	}
	_, sidecarErr := os.Stat(eff.SidecarScript)
	_, pythonErr := os.Stat(eff.SidecarPython)
	_, configErr := os.Stat(configPath)
	telegramExeExists := false
	if eff.TelegramExe != "" {
		if st, err := os.Stat(eff.TelegramExe); err == nil && !st.IsDir() {
			telegramExeExists = true
		}
	}
	warning, backupFile := configWarningSnapshot()
	command := strings.TrimSpace(quoteArg(eff.TelegramExe) + " " + eff.TelegramArgs)
	return map[string]any{
		"version":                   version,
		"control_url":               eff.ControlURL,
		"control_url_configured":    strings.TrimSpace(fileCfg.ControlURL),
		"control_port":              eff.ControlPort,
		"token_set":                 eff.Token != "",
		"token_source":              eff.TokenSource,
		"port_file":                 eff.PortFile,
		"port_file_configured":      strings.TrimSpace(fileCfg.PortFile),
		"workdir":                   eff.Workdir,
		"workdir_configured":        strings.TrimSpace(fileCfg.Workdir),
		"audit_file":                eff.AuditFile,
		"audit_exists":              auditExists,
		"project_dir":               eff.ProjectDir,
		"sidecar_script":            eff.SidecarScript,
		"sidecar_script_configured": strings.TrimSpace(fileCfg.SidecarScript),
		"sidecar_script_exists":     sidecarErr == nil,
		"sidecar_python":            eff.SidecarPython,
		"sidecar_python_configured": strings.TrimSpace(fileCfg.SidecarPython),
		"sidecar_python_exists":     pythonErr == nil,
		"telegram_exe":              eff.TelegramExe,
		"telegram_exe_configured":   strings.TrimSpace(fileCfg.TelegramExe),
		"telegram_exe_exists":       telegramExeExists,
		"telegram_exe_discovered":   discoverTelegramExe(eff.ProjectDir),
		"telegram_args":             eff.TelegramArgs,
		"telegram_args_configured":  strings.TrimSpace(fileCfg.TelegramArgs),
		"telegram_workdir":          effectiveTelegramWorkdir(eff),
		"telegram_command":          command,
		"config_warning":            warning,
		"config_backup_file":        backupFile,
		"host":                      eff.Host,
		"port":                      eff.Port,
		"config_file":               configPath,
		"config_file_exists":        configErr == nil,
		"env": map[string]bool{
			"TDESKTOP_MCP_TOKEN":         strings.TrimSpace(os.Getenv("TDESKTOP_MCP_TOKEN")) != "",
			"TDESKTOP_CONTROL_URL":       strings.TrimSpace(os.Getenv("TDESKTOP_CONTROL_URL")) != "",
			"TDESKTOP_CONTROL_PORT_FILE": strings.TrimSpace(os.Getenv("TDESKTOP_CONTROL_PORT_FILE")) != "",
		},
	}
}

func toInt(value any) (int, bool) {
	switch v := value.(type) {
	case int:
		return v, true
	case int64:
		return int(v), true
	case float64:
		return int(v), true
	case json.Number:
		n, err := v.Int64()
		return int(n), err == nil
	case string:
		n, err := strconv.Atoi(strings.TrimSpace(v))
		return n, err == nil
	default:
		return 0, false
	}
}

func toFloat(value any, fallback float64) float64 {
	switch v := value.(type) {
	case float64:
		return v
	case int:
		return float64(v)
	case json.Number:
		if f, err := v.Float64(); err == nil {
			return f
		}
	case string:
		if f, err := strconv.ParseFloat(strings.TrimSpace(v), 64); err == nil {
			return f
		}
	}
	return fallback
}
