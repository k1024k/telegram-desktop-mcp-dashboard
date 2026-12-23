package main

import (
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

// 贴纸/Emoji 贴纸预览缓存：
// 通过控制通道 download_sticker 按 document_id 下载到本地 avatars/stickers 缓存，
// thumb=1 时请求静态首帧缩略图（若控制通道支持）；之后直接从本地返回。

func stickerCacheDir() string {
	return filepath.Join(avatarCacheDir(), "stickers")
}

func stickerExtension(meta cachedMediaMeta) string {
	switch strings.ToLower(strings.TrimSpace(meta.Format)) {
	case "tgs":
		return ".tgs"
	case "webm":
		return ".webm"
	case "webp":
		return ".webp"
	}
	switch strings.ToLower(strings.TrimSpace(meta.Mime)) {
	case "image/webp":
		return ".webp"
	case "video/webm":
		return ".webm"
	case "application/x-tgsticker":
		return ".tgs"
	case "image/jpeg":
		return ".jpg"
	case "image/png":
		return ".png"
	}
	return ".bin"
}

func stickerMimeFromFormat(format string) string {
	switch strings.ToLower(strings.TrimSpace(format)) {
	case "tgs":
		return "application/x-tgsticker"
	case "webm":
		return "video/webm"
	case "webp":
		return "image/webp"
	}
	return ""
}

// handleStickerMedia 返回贴纸/Emoji 文档的预览文件。
// 查询参数：document_id（必填）、thumb=1（请求静态首帧缩略图）、account_index（可选）、
// refresh=1（强制重新下载）、download=1（作为附件下载）。
func handleStickerMedia(c *gin.Context) {
	documentID := strings.TrimSpace(c.Query("document_id"))
	if !mediaIDPattern.MatchString(documentID) || strings.Trim(documentID, "0") == "" {
		jsonError(c, http.StatusBadRequest, "document_id 不合法")
		return
	}
	force := queryBool(c, "refresh")
	download := queryBool(c, "download")
	thumb := true
	if raw := strings.TrimSpace(c.Query("thumb")); raw != "" {
		thumb = queryBool(c, "thumb")
	}
	accountIndex := queryAccountIndex(c)

	key := documentID
	if thumb {
		key += "_thumb"
	}
	dataPath, meta, fetchErr := loadCachedMedia(stickerCacheDir(), key, "下载贴纸失败", force, func(tmpPath string) ControlResponse {
		args := map[string]any{
			"document_id": documentID,
			"output_path": tmpPath,
			"overwrite":   true,
		}
		if thumb {
			args["thumb"] = true
		}
		if accountIndex != nil {
			args["account_index"] = *accountIndex
		}
		return controlCall("download_sticker", args, 50*time.Second)
	})
	if fetchErr != nil {
		jsonError(c, fetchErr.status, fetchErr.message)
		return
	}
	if meta.Mime == "" {
		meta.Mime = stickerMimeFromFormat(meta.Format)
	}
	ext := stickerExtension(meta)
	base := "sticker_" + documentID
	if thumb {
		base += "_thumb"
	}
	if meta.FileName == "" || meta.FileName == key || strings.HasSuffix(meta.FileName, ".tmp.bin") {
		meta.FileName = base + ext
	}
	serveCachedMedia(c, dataPath, meta, download)
}
