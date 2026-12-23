package main

import (
	"embed"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const version = "1.0.0"

//go:embed all:web
var embeddedWeb embed.FS

func main() {
	var (
		hostFlag   = flag.String("host", "", "监听地址（默认取 config.json / 127.0.0.1）")
		portFlag   = flag.Int("port", 0, "监听端口（默认取 config.json / 8780）")
		configFlag = flag.String("config", "", "配置文件路径（默认当前目录 config.json）")
	)
	flag.Parse()

	if *configFlag != "" {
		if abs, err := filepath.Abs(*configFlag); err == nil {
			configPath = abs
		} else {
			configPath = *configFlag
		}
	} else if abs, err := filepath.Abs("config.json"); err == nil {
		configPath = abs
	}

	ensureFileConfig()
	cfg := loadFileConfig()
	host := cfg.Host
	if *hostFlag != "" {
		host = *hostFlag
	}
	port := cfg.Port
	if *portFlag > 0 {
		port = *portFlag
	}
	if host == "" {
		host = "127.0.0.1"
	}

	webRoot, err := fs.Sub(embeddedWeb, "web")
	if err != nil {
		log.Fatalf("无法加载内嵌前端资源: %v", err)
	}

	eff := effective()
	store := startArchiveCollector()
	startWebhookForwarder()
	webhookState := "未配置（可在「Webhook」页面或 config.json 中填写推送地址）"
	if wcfg := webhookConfigSnapshot(); wcfg.Enabled {
		webhookState = "已启用（" + wcfg.URL + "，来源：" + wcfg.Source["url"] + "）"
	}
	tokenState := "未配置（可在页面右上角「设置」中填写）"
	if eff.Token != "" {
		tokenState = "已配置（来源：" + eff.TokenSource + "）"
	}
	auditState := eff.AuditFile
	if auditState == "" {
		auditState = "未找到工作目录"
	}
	archiveState := "未启用"
	if store != nil {
		archiveState = store.path
	}
	fmt.Printf("Telegram Desktop MCP 控制台 v%s (Go + Gin)\n", version)
	fmt.Printf("  页面地址 : http://%s:%d/\n", host, port)
	fmt.Printf("  控制通道 : %s\n", eff.ControlURL)
	fmt.Printf("  Token    : %s\n", tokenState)
	fmt.Printf("  审计日志 : %s\n", auditState)
	fmt.Printf("  本地存储 : %s\n", archiveState)
	fmt.Printf("  Webhook  : %s\n", webhookState)
	telegramState := eff.TelegramExe
	if telegramState == "" {
		telegramState = "未找到（可在页面「设置」中填写）"
	} else {
		telegramState += "  [" + eff.TelegramArgs + "]"
	}
	fmt.Printf("  Sidecar  : %s\n", eff.SidecarScript)
	fmt.Printf("  Telegram : %s\n", telegramState)
	fmt.Printf("  配置文件 : %s\n", configPath)
	if warning, _ := configWarningSnapshot(); warning != "" {
		fmt.Printf("  配置警告 : %s\n", warning)
	}
	fmt.Println("按 Ctrl+C 退出。")

	server := &http.Server{
		Addr:              fmt.Sprintf("%s:%d", host, port),
		Handler:           setupRouter(webRoot),
		ReadHeaderTimeout: 10 * time.Second,
	}
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		fmt.Fprintln(os.Stderr, "启动失败:", err)
		os.Exit(1)
	}
}
