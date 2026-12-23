package main

import (
	"encoding/json"
	"fmt"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// 媒体缓存代理：
// 会话媒体（/api/media-thumb、/api/media-file）与故事媒体（/api/story-media）都由控制通道
// download_media / download_story_media 下载到本地 avatars/media、avatars/stories 缓存，
// 之后直接从本地返回；带 refresh=1 时强制重新下载，download=1 时以附件形式返回给浏览器保存。

var (
	mediaIDPattern = regexp.MustCompile(`^[0-9]{1,20}$`)
	mediaLocks     sync.Map // cacheDir|key -> *sync.Mutex
)

type cachedMediaMeta struct {
	FileName  string `json:"file_name"`
	Mime      string `json:"mime"`
	MediaType string `json:"media_type"`
	Format    string `json:"format,omitempty"`
	Size      int64  `json:"size"`
}

func mediaCacheDir() string {
	return filepath.Join(avatarCacheDir(), "media")
}

func storyCacheDir() string {
	return filepath.Join(avatarCacheDir(), "stories")
}

func mediaLock(key string) *sync.Mutex {
	value, _ := mediaLocks.LoadOrStore(key, &sync.Mutex{})
	return value.(*sync.Mutex)
}

// sanitizeCacheKey 把 chat 标识（可能包含 @、-、_ 等）转换成安全的文件名片段。
func sanitizeCacheKey(value string) string {
	var b strings.Builder
	for _, r := range value {
		switch {
		case r >= '0' && r <= '9', r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r == '_', r == '-':
			b.WriteRune(r)
		default:
			b.WriteByte('_')
		}
	}
	return b.String()
}

func readCachedMediaMeta(path string) cachedMediaMeta {
	var meta cachedMediaMeta
	if raw, err := os.ReadFile(path); err == nil {
		_ = json.Unmarshal(raw, &meta)
	}
	return meta
}

func writeCachedMediaMeta(path string, meta cachedMediaMeta) {
	data, err := json.Marshal(meta)
	if err != nil {
		return
	}
	_ = os.WriteFile(path, data, 0o644)
}

func detectFileMime(path string) string {
	file, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer file.Close()
	buf := make([]byte, 512)
	n, _ := file.Read(buf)
	if n <= 0 {
		return ""
	}
	return http.DetectContentType(buf[:n])
}

func cachedMediaMetaFromResult(result any, fallbackName string) cachedMediaMeta {
	meta := cachedMediaMeta{FileName: fallbackName}
	obj, _ := result.(map[string]any)
	if obj == nil {
		return meta
	}
	if name := strings.TrimSpace(getStr(obj, "file_name")); name != "" && !strings.HasSuffix(name, ".tmp.bin") {
		meta.FileName = name
	}
	meta.Mime = strings.TrimSpace(getStr(obj, "mime"))
	meta.MediaType = strings.TrimSpace(getStr(obj, "media_type"))
	meta.Format = strings.TrimSpace(getStr(obj, "format"))
	meta.Size = int64(toFloat(obj["size"], 0))
	if meta.Mime == "" && meta.MediaType == "photo" {
		meta.Mime = "image/jpeg"
	}
	return meta
}

// friendlyMediaName 在控制通道未返回有效文件名时按 MIME 生成带扩展名的下载文件名。
func friendlyMediaName(prefix, chat string, id int64, meta cachedMediaMeta) string {
	ext := ".bin"
	switch meta.Mime {
	case "image/jpeg":
		ext = ".jpg"
	case "image/png":
		ext = ".png"
	case "image/webp":
		ext = ".webp"
	case "image/gif":
		ext = ".gif"
	case "video/mp4":
		ext = ".mp4"
	default:
		if exts, err := mime.ExtensionsByType(meta.Mime); err == nil && len(exts) > 0 {
			ext = exts[0]
		}
	}
	return fmt.Sprintf("%s_%s_%d%s", prefix, sanitizeCacheKey(chat), id, ext)
}

// loadCachedMedia 返回缓存文件路径与元数据；缓存缺失或 force 时调用 download 下载。
// download 回调负责把文件写到 tmpPath，返回控制通道响应。
func loadCachedMedia(dir, key, errorPrefix string, force bool, download func(tmpPath string) ControlResponse) (string, cachedMediaMeta, *avatarFetchError) {
	lock := mediaLock(dir + "|" + key)
	lock.Lock()
	defer lock.Unlock()

	dataPath := filepath.Join(dir, key+".bin")
	metaPath := filepath.Join(dir, key+".json")
	if !force && fileExists(dataPath) {
		meta := readCachedMediaMeta(metaPath)
		if meta.Mime == "" {
			meta.Mime = detectFileMime(dataPath)
		}
		if meta.FileName == "" || meta.FileName == key || strings.HasSuffix(meta.FileName, ".tmp.bin") {
			meta.FileName = ""
		}
		if st, err := os.Stat(dataPath); err == nil {
			meta.Size = st.Size()
		}
		return dataPath, meta, nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", cachedMediaMeta{}, &avatarFetchError{http.StatusInternalServerError, "创建媒体缓存目录失败: " + err.Error()}
	}
	tmpPath := filepath.Join(dir, key+".tmp.bin")
	_ = os.Remove(tmpPath)
	res := download(tmpPath)
	if !res.OK {
		_ = os.Remove(tmpPath)
		return "", cachedMediaMeta{}, &avatarFetchError{http.StatusBadGateway, errorPrefix + ": " + res.Error}
	}
	if !fileExists(tmpPath) {
		_ = os.Remove(tmpPath)
		return "", cachedMediaMeta{}, &avatarFetchError{http.StatusBadGateway, errorPrefix + ": 控制通道未生成文件"}
	}
	if err := os.Rename(tmpPath, dataPath); err != nil {
		// Windows 上目标文件被读取占用时 Rename 可能失败，先删除旧文件再重试。
		_ = os.Remove(dataPath)
		if err2 := os.Rename(tmpPath, dataPath); err2 != nil {
			_ = os.Remove(tmpPath)
			return "", cachedMediaMeta{}, &avatarFetchError{http.StatusInternalServerError, "保存媒体缓存失败: " + err2.Error()}
		}
	}
	meta := cachedMediaMetaFromResult(res.Result, key)
	if meta.Mime == "" {
		meta.Mime = detectFileMime(dataPath)
	}
	if st, err := os.Stat(dataPath); err == nil {
		meta.Size = st.Size()
	}
	writeCachedMediaMeta(metaPath, meta)
	return dataPath, meta, nil
}

func serveCachedMedia(c *gin.Context, dataPath string, meta cachedMediaMeta, download bool) {
	st, err := os.Stat(dataPath)
	if err != nil {
		jsonError(c, http.StatusNotFound, "媒体缓存不可用")
		return
	}
	etag := fmt.Sprintf(`"%x-%x"`, st.Size(), st.ModTime().UnixNano())
	c.Header("Cache-Control", "no-cache")
	c.Header("ETag", etag)
	if !download && strings.TrimSpace(c.GetHeader("If-None-Match")) == etag {
		c.Status(http.StatusNotModified)
		return
	}
	contentType := meta.Mime
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	c.Header("Content-Type", contentType)
	if download {
		name := meta.FileName
		if name == "" {
			name = filepath.Base(dataPath)
		}
		if disposition := mime.FormatMediaType("attachment", map[string]string{"filename": name}); disposition != "" {
			c.Header("Content-Disposition", disposition)
		}
	}
	c.File(dataPath)
}

func queryBool(c *gin.Context, key string) bool {
	switch strings.ToLower(strings.TrimSpace(c.Query(key))) {
	case "1", "true", "yes":
		return true
	}
	return false
}

func queryAccountIndex(c *gin.Context) *int {
	raw := strings.TrimSpace(c.Query("account_index"))
	if raw == "" {
		return nil
	}
	if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 0 {
		return &parsed
	}
	return nil
}

func parseMediaID(c *gin.Context, name string) (int64, bool) {
	raw := strings.TrimSpace(c.Query(name))
	if !mediaIDPattern.MatchString(raw) {
		jsonError(c, http.StatusBadRequest, name+" 不合法")
		return 0, false
	}
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || value <= 0 {
		jsonError(c, http.StatusBadRequest, name+" 不合法")
		return 0, false
	}
	return value, true
}

// handleMediaFile 返回消息附带的图片/文档：
// 通过控制通道 download_media 下载到本地 avatars/media/<chat>_<message_id>.bin 缓存。
// 查询参数：chat、message_id（必填）、account_index（可选）、refresh=1（强制重新下载）、download=1（作为附件下载）。
func handleMediaFile(c *gin.Context) {
	chat := strings.TrimSpace(c.Query("chat"))
	if !avatarChatIDPattern.MatchString(chat) {
		jsonError(c, http.StatusBadRequest, "chat 不合法")
		return
	}
	messageID, ok := parseMediaID(c, "message_id")
	if !ok {
		return
	}
	force := queryBool(c, "refresh")
	download := queryBool(c, "download")
	accountIndex := queryAccountIndex(c)

	key := sanitizeCacheKey(chat) + "_" + strconv.FormatInt(messageID, 10)
	dataPath, meta, fetchErr := loadCachedMedia(mediaCacheDir(), key, "下载媒体失败", force, func(tmpPath string) ControlResponse {
		args := map[string]any{
			"chat":        chat,
			"message_id":  messageID,
			"output_path": tmpPath,
			"overwrite":   true,
		}
		if accountIndex != nil {
			args["account_index"] = *accountIndex
		}
		return controlCall("download_media", args, 50*time.Second)
	})
	if fetchErr != nil {
		jsonError(c, fetchErr.status, fetchErr.message)
		return
	}
	if meta.FileName == key || meta.FileName == "" {
		meta.FileName = friendlyMediaName("media", chat, messageID, meta)
	}
	serveCachedMedia(c, dataPath, meta, download)
}

// handleStoryMedia 返回故事媒体：
// 通过控制通道 download_story_media 下载到本地 avatars/stories/<chat>_<story_id>.bin 缓存。
// 查询参数：chat、story_id（必填）、account_index（可选）、refresh=1（强制重新下载）、download=1（作为附件下载）。
func handleStoryMedia(c *gin.Context) {
	chat := strings.TrimSpace(c.Query("chat"))
	if !avatarChatIDPattern.MatchString(chat) {
		jsonError(c, http.StatusBadRequest, "chat 不合法")
		return
	}
	storyID, ok := parseMediaID(c, "story_id")
	if !ok {
		return
	}
	force := queryBool(c, "refresh")
	download := queryBool(c, "download")
	accountIndex := queryAccountIndex(c)

	key := sanitizeCacheKey(chat) + "_" + strconv.FormatInt(storyID, 10)
	dataPath, meta, fetchErr := loadCachedMedia(storyCacheDir(), key, "下载故事媒体失败", force, func(tmpPath string) ControlResponse {
		args := map[string]any{
			"chat":        chat,
			"story_id":    storyID,
			"output_path": tmpPath,
			"overwrite":   true,
			"fetch":       true,
		}
		if accountIndex != nil {
			args["account_index"] = *accountIndex
		}
		return controlCall("download_story_media", args, 50*time.Second)
	})
	if fetchErr != nil {
		jsonError(c, fetchErr.status, fetchErr.message)
		return
	}
	if meta.FileName == key || meta.FileName == "" {
		meta.FileName = friendlyMediaName("story", chat, storyID, meta)
	}
	serveCachedMedia(c, dataPath, meta, download)
}
