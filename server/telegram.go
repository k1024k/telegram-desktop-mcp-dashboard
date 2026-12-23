package main

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

type telegramStartResponse struct {
	OK             bool     `json:"ok"`
	Error          string   `json:"error,omitempty"`
	Launched       bool     `json:"launched"`
	AlreadyRunning bool     `json:"already_running"`
	Healthy        bool     `json:"healthy"`
	PID            int      `json:"pid,omitempty"`
	Exe            string   `json:"exe"`
	Args           []string `json:"args"`
	Workdir        string   `json:"workdir"`
	ControlURL     string   `json:"control_url"`
	WaitedMS       float64  `json:"waited_ms"`
	Message        string   `json:"message,omitempty"`
}

// handleTelegramStart 用新的独立进程启动 telegram-mcp 的 Telegram.exe（带启动参数与控制通道环境变量）。
// 如果控制通道已经在线，则不重复启动，直接返回 already_running。
func handleTelegramStart(c *gin.Context) {
	eff := effective()
	args := splitCommandLine(eff.TelegramArgs)
	resp := telegramStartResponse{
		Exe:        eff.TelegramExe,
		Args:       args,
		Workdir:    effectiveTelegramWorkdir(eff),
		ControlURL: eff.ControlURL,
	}
	if strings.TrimSpace(eff.TelegramExe) == "" {
		resp.Error = "未找到 Telegram 程序路径（telegram_exe），请在「设置」中填写或留空自动检测"
		c.JSON(http.StatusBadRequest, resp)
		return
	}
	if st, err := os.Stat(eff.TelegramExe); err != nil || st.IsDir() {
		resp.Error = fmt.Sprintf("Telegram 程序不存在：%s（请在「设置」中检查 telegram_exe）", eff.TelegramExe)
		c.JSON(http.StatusBadRequest, resp)
		return
	}
	if health := controlHealth(); health.OK {
		resp.OK = true
		resp.AlreadyRunning = true
		resp.Healthy = true
		resp.Message = "Telegram 控制通道已在线，无需重复启动"
		c.JSON(http.StatusOK, resp)
		return
	}

	if workdir := resp.Workdir; workdir != "" {
		if _, err := os.Stat(workdir); err != nil {
			_ = os.MkdirAll(workdir, 0o755)
		}
	}

	cmd := exec.Command(eff.TelegramExe, args...)
	cmd.Dir = filepath.Dir(eff.TelegramExe)
	env := os.Environ()
	env = setEnv(env, "TDESKTOP_MCP_PORT", fmt.Sprintf("%d", eff.ControlPort))
	if eff.Token != "" {
		env = setEnv(env, "TDESKTOP_MCP_TOKEN", eff.Token)
	} else {
		env = unsetEnv(env, "TDESKTOP_MCP_TOKEN")
	}
	env = unsetEnv(env, "TDESKTOP_MCP_DEBUG")
	cmd.Env = env
	startDetached(cmd)

	startedAt := time.Now()
	if err := cmd.Start(); err != nil {
		resp.Error = fmt.Sprintf("启动 Telegram 失败：%v", err)
		c.JSON(http.StatusInternalServerError, resp)
		return
	}
	resp.PID = cmd.Process.Pid
	resp.Launched = true
	_ = cmd.Process.Release()
	log.Printf("已启动 Telegram 新进程: %s %v (pid=%d, port=%d, workdir=%s)", eff.TelegramExe, args, resp.PID, eff.ControlPort, resp.Workdir)

	deadline := time.Now().Add(15 * time.Second)
	for time.Now().Before(deadline) {
		if controlHealth().OK {
			resp.Healthy = true
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	resp.WaitedMS = msSince(startedAt)
	resp.OK = true
	if resp.Healthy {
		resp.Message = "Telegram 已启动，控制通道已就绪"
	} else {
		resp.Message = "已启动新进程，但控制通道尚未就绪（可能仍在启动或需要登录），请稍后点击刷新"
	}
	c.JSON(http.StatusOK, resp)
}
