//go:build !windows

package main

import (
	"os/exec"
	"syscall"
)

// startDetached 让新进程在独立会话中运行，控制台退出后 Telegram 继续运行。
func startDetached(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
}
