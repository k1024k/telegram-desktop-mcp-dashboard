package main

import (
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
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

// 会话头像缓存：
// 首次请求时通过控制通道 get_chat_info（取 photo_id）与 get_peer_photo（下载用户头像到本地文件）
// 把头像缓存到本地 avatars/ 目录，之后直接从本地返回；photo_id 变化、缓存过期或带 refresh=1 时重新拉取。
// 下载由 Telegram Desktop 通过 MTProto 动态获取（即“网络动态”），dashboard 只负责本地缓存与代理。

const (
	avatarFreshTTL   = 30 * time.Minute
	avatarMissingTTL = 10 * time.Minute
)

var (
	avatarChatIDPattern = regexp.MustCompile(`^[0-9A-Za-z_@-]{1,64}$`)
	userPhotoIDPattern  = regexp.MustCompile(`^[0-9]{1,20}$`)
	avatarLocks         sync.Map // chatID -> *sync.Mutex
	userPhotoLocks      sync.Map // photoID -> *sync.Mutex
)

type avatarMeta struct {
	PhotoID   string `json:"photo_id"`
	Title     string `json:"title"`
	UpdatedAt int64  `json:"updated_at"`
	Missing   bool   `json:"missing"`
}

type avatarFetchError struct {
	status  int
	message string
}

func avatarCacheDir() string {
	return filepath.Join(filepath.Dir(configPath), "avatars")
}

func avatarImagePath(chatID string) string {
	return filepath.Join(avatarCacheDir(), chatID+".jpg")
}

func avatarMetaPath(chatID string) string {
	return filepath.Join(avatarCacheDir(), chatID+".json")
}

func avatarLock(chatID string) *sync.Mutex {
	value, _ := avatarLocks.LoadOrStore(chatID, &sync.Mutex{})
	return value.(*sync.Mutex)
}

func userPhotoCacheDir() string {
	return filepath.Join(avatarCacheDir(), "photos")
}

func userPhotoImagePath(photoID string) string {
	return filepath.Join(userPhotoCacheDir(), photoID+".jpg")
}

func userPhotoLock(photoID string) *sync.Mutex {
	value, _ := userPhotoLocks.LoadOrStore(photoID, &sync.Mutex{})
	return value.(*sync.Mutex)
}

func fileExists(path string) bool {
	st, err := os.Stat(path)
	return err == nil && !st.IsDir()
}

func getStr(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	if value, ok := m[key].(string); ok {
		return value
	}
	return ""
}

func readAvatarMeta(chatID string) avatarMeta {
	var meta avatarMeta
	if raw, err := os.ReadFile(avatarMetaPath(chatID)); err == nil {
		_ = json.Unmarshal(raw, &meta)
	}
	return meta
}

func writeAvatarMeta(chatID string, meta avatarMeta) {
	data, err := json.Marshal(meta)
	if err != nil {
		return
	}
	if err := os.MkdirAll(avatarCacheDir(), 0o755); err != nil {
		return
	}
	_ = os.WriteFile(avatarMetaPath(chatID), data, 0o644)
}

func avatarMetaAge(meta avatarMeta) time.Duration {
	if meta.UpdatedAt <= 0 {
		return time.Duration(1 << 62)
	}
	return time.Since(time.Unix(meta.UpdatedAt, 0))
}

// refreshAvatar 调用控制通道刷新指定会话的头像缓存，返回最新的元数据。
func refreshAvatar(chatID string, accountIndex *int, meta avatarMeta) (avatarMeta, *avatarFetchError) {
	infoArgs := map[string]any{"chat": chatID}
	if accountIndex != nil {
		infoArgs["account_index"] = *accountIndex
	}
	info := controlCall("get_chat_info", infoArgs, 10*time.Second)
	if !info.OK {
		return meta, &avatarFetchError{http.StatusBadGateway, "获取会话信息失败: " + info.Error}
	}
	infoObj, _ := info.Result.(map[string]any)
	photoID := strings.TrimSpace(getStr(infoObj, "photo_id"))
	title := getStr(infoObj, "title")
	imagePath := avatarImagePath(chatID)

	if photoID == "" {
		_ = os.Remove(imagePath)
		next := avatarMeta{Title: title, UpdatedAt: time.Now().Unix(), Missing: true}
		writeAvatarMeta(chatID, next)
		return next, nil
	}
	if meta.PhotoID == photoID && fileExists(imagePath) {
		next := avatarMeta{PhotoID: photoID, Title: title, UpdatedAt: time.Now().Unix()}
		writeAvatarMeta(chatID, next)
		return next, nil
	}

	dir := avatarCacheDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return meta, &avatarFetchError{http.StatusInternalServerError, "创建头像缓存目录失败: " + err.Error()}
	}
	tmpPath := filepath.Join(dir, chatID+".tmp.jpg")
	_ = os.Remove(tmpPath)
	args := map[string]any{"chat": chatID, "output_path": tmpPath, "overwrite": true}
	if accountIndex != nil {
		args["account_index"] = *accountIndex
	}
	res := controlCall("get_peer_photo", args, 20*time.Second)
	if !res.OK {
		_ = os.Remove(tmpPath)
		return meta, &avatarFetchError{http.StatusBadGateway, "下载会话头像失败: " + res.Error}
	}
	if !fileExists(tmpPath) {
		return meta, &avatarFetchError{http.StatusBadGateway, "下载会话头像失败: 控制通道未生成文件"}
	}
	if err := os.Rename(tmpPath, imagePath); err != nil {
		// Windows 上目标文件被读取占用时 Rename 可能失败，先删除旧文件再重试。
		_ = os.Remove(imagePath)
		if err2 := os.Rename(tmpPath, imagePath); err2 != nil {
			_ = os.Remove(tmpPath)
			return meta, &avatarFetchError{http.StatusInternalServerError, "保存头像缓存失败: " + err2.Error()}
		}
	}
	next := avatarMeta{PhotoID: photoID, Title: title, UpdatedAt: time.Now().Unix()}
	writeAvatarMeta(chatID, next)
	return next, nil
}

func serveAvatarFile(c *gin.Context, imagePath string) {
	data, err := os.ReadFile(imagePath)
	if err != nil {
		// 缓存文件被清理或不可读时返回 204，由前端回退到首字母占位，避免浏览器控制台出现 404 噪音。
		c.Status(http.StatusNoContent)
		return
	}
	sum := sha1.Sum(data)
	etag := `"` + hex.EncodeToString(sum[:8]) + `"`
	c.Header("Cache-Control", "no-cache")
	c.Header("ETag", etag)
	if strings.TrimSpace(c.GetHeader("If-None-Match")) == etag {
		c.Status(http.StatusNotModified)
		return
	}
	c.Data(http.StatusOK, "image/jpeg", data)
}

// handleAvatar 返回会话头像图片；无头像或控制通道暂时不可用时返回 204 空响应，由前端回退到首字母占位（避免控制台 404/502 噪音）。
// 查询参数：chat_id（必填）、account_index（可选）、refresh=1（强制刷新）、v=<photo_id>（版本，不一致时刷新）。
func handleAvatar(c *gin.Context) {
	chatID := strings.TrimSpace(c.Query("chat_id"))
	if !avatarChatIDPattern.MatchString(chatID) {
		jsonError(c, http.StatusBadRequest, "chat_id 不合法")
		return
	}
	force := false
	switch strings.ToLower(strings.TrimSpace(c.Query("refresh"))) {
	case "1", "true", "yes":
		force = true
	}
	wantPhotoID := strings.TrimSpace(c.Query("v"))
	var accountIndex *int
	if raw := strings.TrimSpace(c.Query("account_index")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 0 {
			accountIndex = &parsed
		}
	}

	lock := avatarLock(chatID)
	lock.Lock()
	defer lock.Unlock()

	imagePath := avatarImagePath(chatID)
	meta := readAvatarMeta(chatID)
	imageExists := fileExists(imagePath)

	// 判断缓存是否需要刷新：显式刷新、文件缺失、版本不一致、缺失记录过期或缓存过期。
	stale := force || !imageExists
	if !stale && wantPhotoID != "" && meta.PhotoID != wantPhotoID {
		stale = true
	}
	if !stale {
		if meta.Missing {
			stale = avatarMetaAge(meta) >= avatarMissingTTL
		} else {
			stale = avatarMetaAge(meta) >= avatarFreshTTL
		}
	}
	if stale {
		next, fetchErr := refreshAvatar(chatID, accountIndex, meta)
		if fetchErr != nil {
			c.Status(http.StatusNoContent)
			return
		}
		meta = next
	}
	if meta.Missing || !fileExists(imagePath) {
		c.Status(http.StatusNoContent)
		return
	}
	serveAvatarFile(c, imagePath)
}

// handleUserPhoto 返回用户头像相册中某张照片的原图/缩略图：
// 首次请求时通过控制通道 download_user_photo 下载到本地 avatars/photos/<photo_id>.jpg 缓存，之后直接读缓存。
// 查询参数：photo_id（必填）、account_index（可选）、user（可选，本地缓存未命中时用它重新拉取相册并下载）、refresh=1（强制重新下载）。
func handleUserPhoto(c *gin.Context) {
	photoID := strings.TrimSpace(c.Query("photo_id"))
	if !userPhotoIDPattern.MatchString(photoID) {
		jsonError(c, http.StatusBadRequest, "photo_id 不合法")
		return
	}
	force := false
	switch strings.ToLower(strings.TrimSpace(c.Query("refresh"))) {
	case "1", "true", "yes":
		force = true
	}
	var accountIndex *int
	if raw := strings.TrimSpace(c.Query("account_index")); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 0 {
			accountIndex = &parsed
		}
	}
	user := strings.TrimSpace(c.Query("user"))
	if user != "" && !avatarChatIDPattern.MatchString(user) {
		user = ""
	}

	lock := userPhotoLock(photoID)
	lock.Lock()
	defer lock.Unlock()

	imagePath := userPhotoImagePath(photoID)
	if !force && fileExists(imagePath) {
		serveAvatarFile(c, imagePath)
		return
	}
	dir := userPhotoCacheDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		jsonError(c, http.StatusInternalServerError, "创建头像相册缓存目录失败: "+err.Error())
		return
	}
	tmpPath := filepath.Join(dir, photoID+".tmp.jpg")
	_ = os.Remove(tmpPath)
	download := func(withUser bool) ControlResponse {
		args := map[string]any{
			"photo_id":    photoID,
			"output_path": tmpPath,
			"overwrite":   true,
		}
		if accountIndex != nil {
			args["account_index"] = *accountIndex
		}
		if withUser {
			args["user"] = user
		}
		return controlCall("download_user_photo", args, 50*time.Second)
	}
	res := download(false)
	if !res.OK && user != "" && strings.Contains(res.Error, "Photo not found in local cache") {
		// tdesktop 本地缓存没有这张照片（例如它刚重启过）：带上 user 重新拉取相册再下载。
		res = download(true)
	}
	if !res.OK {
		_ = os.Remove(tmpPath)
		jsonError(c, http.StatusBadGateway, "下载头像相册照片失败: "+res.Error)
		return
	}
	if !fileExists(tmpPath) {
		_ = os.Remove(tmpPath)
		jsonError(c, http.StatusBadGateway, "下载头像相册照片失败: 控制通道未生成文件")
		return
	}
	if err := os.Rename(tmpPath, imagePath); err != nil {
		// Windows 上目标文件被读取占用时 Rename 可能失败，先删除旧文件再重试。
		_ = os.Remove(imagePath)
		if err2 := os.Rename(tmpPath, imagePath); err2 != nil {
			_ = os.Remove(tmpPath)
			jsonError(c, http.StatusInternalServerError, "保存头像相册缓存失败: "+err2.Error())
			return
		}
	}
	serveAvatarFile(c, imagePath)
}
