#!/usr/bin/env python3
"""Webhook 本地测试服务器（仅用 Python 标准库）。

用法示例：
    python webhook_test_server.py
    python webhook_test_server.py --port 8799 --path /hook
    python webhook_test_server.py --token receiver-token --secret signing-secret
    python webhook_test_server.py --fail-first 2 --save received.jsonl

配合控制台使用（启动控制台前设置环境变量）：
    $env:TDESKTOP_MCP_WEBHOOK_URL    = "http://127.0.0.1:8799/hook"
    $env:TDESKTOP_MCP_WEBHOOK_TOKEN  = "receiver-token"
    $env:TDESKTOP_MCP_WEBHOOK_SECRET = "signing-secret"
    .\\tdesktop-mcp-dashboard.exe
"""

from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import sys
import threading
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import urlsplit


def truncate(text: str, limit: int = 120) -> str:
    text = text.replace("\r", " ").replace("\n", "\\n")
    return text if len(text) <= limit else text[: limit - 1] + "…"


def summarize_event(event: Any) -> str:
    if not isinstance(event, dict):
        return truncate(str(event))
    parts: list[str] = []
    for key in ("event_id", "type", "ts"):
        if key in event:
            parts.append(f"{key}={event[key]}")
    message = event.get("message")
    if isinstance(message, dict):
        for key in ("message_id", "chat_id", "date", "out"):
            if key in message:
                parts.append(f"msg.{key}={message[key]}")
        chat = message.get("chat")
        if isinstance(chat, dict):
            title = chat.get("title") or chat.get("username") or chat.get("chat_id")
            if title is not None:
                parts.append(f"chat={title}")
        text = message.get("text")
        if isinstance(text, str):
            parts.append("text=" + repr(truncate(text, 100)))
    if not parts:
        return truncate(json.dumps(event, ensure_ascii=False))
    return ", ".join(parts)


class WebhookState:
    def __init__(self, args: argparse.Namespace) -> None:
        self.expected_path = "/" + args.path.strip("/") if args.path.strip("/") else "/"
        self.token = args.token or ""
        self.secret = args.secret or ""
        self.save_path = args.save or ""
        self.fail_remaining = max(0, args.fail_first)
        self.received = 0
        self.lock = threading.Lock()

    def path_matches(self, raw_path: str) -> bool:
        path = urlsplit(raw_path).path or "/"
        if self.expected_path == "/":
            return True
        return path.rstrip("/") == self.expected_path.rstrip("/")

    def verify(self, headers: Any, body: bytes) -> tuple[bool, str, str]:
        """返回 (是否通过, Authorization 说明, X-Telegram-Signature 说明)。"""
        auth = (headers.get("Authorization") or "").strip()
        if self.token:
            expected = "Bearer " + self.token
            token_ok = hmac.compare_digest(auth, expected)
            token_note = "匹配" if token_ok else "不匹配（期望 Bearer <token>）"
            if not token_ok:
                return False, token_note, "未校验"
        else:
            token_note = "已携带" if auth else "未携带（未启用校验）"

        signature = (headers.get("X-Telegram-Signature") or "").strip()
        if self.secret:
            expected_sig = "sha256=" + hmac.new(self.secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
            sig_ok = hmac.compare_digest(signature, expected_sig)
            sig_note = "校验通过" if sig_ok else "校验失败"
            if not sig_ok:
                return False, token_note, sig_note
        else:
            sig_note = "已携带（未启用校验）" if signature else "未携带（未启用校验）"
        return True, token_note, sig_note

    def take_failure(self) -> bool:
        with self.lock:
            if self.fail_remaining > 0:
                self.fail_remaining -= 1
                return True
            return False

    def next_count(self) -> int:
        with self.lock:
            self.received += 1
            return self.received

    def save(self, payload: Any) -> None:
        if not self.save_path:
            return
        try:
            with open(self.save_path, "a", encoding="utf-8") as handle:
                handle.write(json.dumps(payload, ensure_ascii=False) + "\n")
        except OSError as exc:
            print(f"  [警告] 写入 {self.save_path} 失败: {exc}", flush=True)


STATE: WebhookState


class WebhookHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "tdesktop-mcp-webhook-test/1.0"

    def log_message(self, fmt: str, *args: Any) -> None:  # 关闭默认访问日志
        return

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:  # noqa: N802
        self._send_json(
            200,
            {
                "ok": True,
                "service": "webhook-test-server",
                "received": STATE.received,
                "expected_path": STATE.expected_path,
            },
        )

    def do_HEAD(self) -> None:  # noqa: N802
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length > 0 else b""
        stamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        if not STATE.path_matches(self.path):
            print(f"[{stamp}] POST {self.path} -> 404（期望路径 {STATE.expected_path}）", flush=True)
            self._send_json(404, {"ok": False, "error": f"unexpected path, expected {STATE.expected_path}"})
            return

        count = STATE.next_count()
        ok, token_note, sig_note = STATE.verify(self.headers, body)
        print(f"[{stamp}] POST {self.path}  收到第 {count} 个请求  ({len(body)} 字节)", flush=True)
        print(f"  Authorization: {token_note}", flush=True)
        print(f"  X-Telegram-Signature: {sig_note}", flush=True)
        if not ok:
            print("  -> 401 校验未通过", flush=True)
            self._send_json(401, {"ok": False, "error": "authentication failed"})
            return

        try:
            payload = json.loads(body.decode("utf-8")) if body else {}
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            print(f"  [警告] 请求体不是合法 JSON: {exc}", flush=True)
            payload = None
            self._send_json(400, {"ok": False, "error": "invalid json"})
            return

        if isinstance(payload, dict):
            if payload.get("type") == "epoch_changed":
                print(
                    "  类型: epoch_changed | epoch={} | previous_epoch={} | next_event_id={}".format(
                        payload.get("epoch"), payload.get("previous_epoch"), payload.get("next_event_id")
                    ),
                    flush=True,
                )
            else:
                flags = []
                if payload.get("test"):
                    flags.append("test=true")
                for key in ("count", "filtered_out", "next_event_id", "epoch", "dropped_count"):
                    if key in payload:
                        flags.append(f"{key}={payload[key]}")
                if payload.get("source"):
                    flags.append(f"source={payload['source']}")
                if flags:
                    print("  摘要: " + " | ".join(flags), flush=True)
            events = payload.get("events")
            if isinstance(events, list):
                for index, event in enumerate(events):
                    print(f"  事件[{index}]: {summarize_event(event)}", flush=True)
        print("  请求体:", flush=True)
        print(json.dumps(payload, ensure_ascii=False, indent=2), flush=True)

        STATE.save(payload)

        if STATE.take_failure():
            print("  -> 500 模拟失败（--fail-first）", flush=True)
            self._send_json(500, {"ok": False, "error": "simulated failure"})
            return

        print("  -> 200 OK", flush=True)
        self._send_json(200, {"ok": True, "received": count})


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Webhook 本地测试服务器（用于测试控制台的 Webhook 转发）")
    parser.add_argument("--host", default="127.0.0.1", help="监听地址（默认 127.0.0.1）")
    parser.add_argument("--port", type=int, default=8799, help="监听端口（默认 8799）")
    parser.add_argument("--path", default="/hook", help="接收 POST 的路径（默认 /hook）")
    parser.add_argument("--token", default="", help="若设置，则校验 Authorization: Bearer <token>")
    parser.add_argument("--secret", default="", help="若设置，则校验 X-Telegram-Signature: sha256=<HMAC-SHA256>")
    parser.add_argument("--fail-first", type=int, default=0, help="前 N 个合法请求返回 500，用于测试重试（默认 0）")
    parser.add_argument("--save", default="", help="把收到的 JSON 请求体逐行追加保存到该文件")
    return parser.parse_args()


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")  # type: ignore[attr-defined]
        except (AttributeError, ValueError):
            pass

    args = parse_args()
    global STATE
    STATE = WebhookState(args)
    server = ThreadingHTTPServer((args.host, args.port), WebhookHandler)
    print(f"Webhook 测试服务器已启动: http://{args.host}:{args.port}{STATE.expected_path}", flush=True)
    print(
        "  校验: "
        + ("Token 开" if STATE.token else "Token 关")
        + " / "
        + ("签名 开" if STATE.secret else "签名 关")
        + (f" / 前 {args.fail_first} 次模拟 500" if args.fail_first > 0 else "")
        + (f" / 保存到 {args.save}" if args.save else ""),
        flush=True,
    )
    print("  GET 任意路径可查看状态；按 Ctrl+C 退出。", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n正在退出…", flush=True)
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
