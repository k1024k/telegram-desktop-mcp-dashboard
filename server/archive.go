package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ArchivedMessage 是本地存储中的一条消息快照，按 (account_index, chat_id, message_id) 去重。
// messages.jsonl 为追加写日志，同一 key 后写入的记录覆盖先写入的记录。
type ArchivedMessage struct {
	AccountIndex int    `json:"account_index"`
	ChatID       string `json:"chat_id"`
	ChatTitle    string `json:"chat_title,omitempty"`
	ChatType     string `json:"chat_type,omitempty"`
	ChatUsername string `json:"chat_username,omitempty"`
	MessageID    int64  `json:"message_id"`
	Date         int64  `json:"date"`
	Out          bool   `json:"out"`
	FromID       string `json:"from_id,omitempty"`
	FromName     string `json:"from_name,omitempty"`
	FromUsername string `json:"from_username,omitempty"`
	IsService    bool   `json:"is_service,omitempty"`
	HasMedia     bool   `json:"has_media,omitempty"`
	Text         string `json:"text,omitempty"`
	GroupedID    string `json:"grouped_id,omitempty"`
	Deleted      bool   `json:"deleted"`
	DeletedAt    int64  `json:"deleted_at,omitempty"`
	UpdatedAt    int64  `json:"updated_at"`
	Source       string `json:"source,omitempty"`
	EventID      int64  `json:"event_id,omitempty"`
}

type archiveCursor struct {
	SinceID   int64  `json:"since_id"`
	Epoch     string `json:"epoch,omitempty"`
	UpdatedAt int64  `json:"updated_at,omitempty"`
}

type archiveStats struct {
	Total     int    `json:"total"`
	Deleted   int    `json:"deleted"`
	Kept      int    `json:"kept"`
	SizeBytes int64  `json:"size_bytes"`
	Path      string `json:"path"`
}

type archiveQuery struct {
	Q            string
	Chat         string
	AccountIndex int // -1 表示全部账号
	Status       string
	Limit        int
	Offset       int
}

type ArchiveStore struct {
	mu         sync.Mutex
	dir        string
	path       string
	cursorPath string
	records    map[string]*ArchivedMessage
	lines      int
}

func archiveKey(accountIndex int, chatID string, messageID int64) string {
	return strconv.Itoa(accountIndex) + ":" + chatID + ":" + strconv.FormatInt(messageID, 10)
}

func newArchiveStore(dir string) (*ArchiveStore, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	s := &ArchiveStore{
		dir:        dir,
		path:       filepath.Join(dir, "messages.jsonl"),
		cursorPath: filepath.Join(dir, "cursor.json"),
		records:    make(map[string]*ArchivedMessage),
	}
	file, err := os.Open(s.path)
	if err == nil {
		scanner := bufio.NewScanner(file)
		scanner.Buffer(make([]byte, 0, 64*1024), 8*1024*1024)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" {
				continue
			}
			var record ArchivedMessage
			if json.Unmarshal([]byte(line), &record) != nil || record.ChatID == "" || record.MessageID <= 0 {
				continue
			}
			s.lines++
			copyRecord := record
			s.records[archiveKey(record.AccountIndex, record.ChatID, record.MessageID)] = &copyRecord
		}
		_ = file.Close()
	} else if !os.IsNotExist(err) {
		return nil, err
	}
	if s.lines > len(s.records)*2+1000 {
		if err := s.compactLocked(); err != nil {
			log.Printf("压缩本地存储失败: %v", err)
		}
	}
	return s, nil
}

// compactLocked 把追加日志压缩为每个 key 的最新记录，调用方需持有 s.mu 或处于启动阶段。
func (s *ArchiveStore) compactLocked() error {
	list := make([]ArchivedMessage, 0, len(s.records))
	for _, record := range s.records {
		list = append(list, *record)
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].Date != list[j].Date {
			return list[i].Date < list[j].Date
		}
		if list[i].MessageID != list[j].MessageID {
			return list[i].MessageID < list[j].MessageID
		}
		return list[i].ChatID < list[j].ChatID
	})
	var buf bytes.Buffer
	encoder := json.NewEncoder(&buf)
	encoder.SetEscapeHTML(false)
	for i := range list {
		if err := encoder.Encode(&list[i]); err != nil {
			return err
		}
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, buf.Bytes(), 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, s.path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	s.lines = len(list)
	return nil
}

func (s *ArchiveStore) readCursor() (archiveCursor, bool) {
	var cur archiveCursor
	raw, err := os.ReadFile(s.cursorPath)
	if err != nil {
		return cur, false
	}
	if json.Unmarshal(raw, &cur) != nil {
		return cur, false
	}
	return cur, true
}

func (s *ArchiveStore) writeCursor(cur archiveCursor) error {
	data, err := json.MarshalIndent(cur, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.cursorPath + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, s.cursorPath); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

// applyEvents 把一批事件里携带的消息快照写入本地存储，返回写入的记录数。
func (s *ArchiveStore) applyEvents(events []any) int {
	if s == nil || len(events) == 0 {
		return 0
	}
	now := time.Now().Unix()
	var buf bytes.Buffer
	applied := 0
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, raw := range events {
		event, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		eventType := strField(event, "type")
		switch eventType {
		case "new_message", "offline_message", "message_edited", "message_deleted":
		default:
			continue
		}
		record := s.recordFromEvent(event, eventType, now)
		if record == nil {
			continue
		}
		s.records[archiveKey(record.AccountIndex, record.ChatID, record.MessageID)] = record
		line, err := json.Marshal(record)
		if err != nil {
			continue
		}
		buf.Write(line)
		buf.WriteByte('\n')
		applied++
	}
	if buf.Len() == 0 {
		return 0
	}
	file, err := os.OpenFile(s.path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		log.Printf("打开本地存储失败: %v", err)
		return applied
	}
	if _, err := file.Write(buf.Bytes()); err != nil {
		log.Printf("写入本地存储失败: %v", err)
	}
	_ = file.Close()
	s.lines += applied
	return applied
}

func (s *ArchiveStore) recordFromEvent(event map[string]any, eventType string, now int64) *ArchivedMessage {
	accountIndex := int(toFloat(event["account_index"], -1))
	if accountIndex < 0 {
		return nil
	}
	chatID := strField(event, "chat_id")
	msg, _ := event["message"].(map[string]any)
	messageID := int64(0)
	if msg != nil {
		messageID = int64(toFloat(msg["message_id"], 0))
	}
	if messageID <= 0 {
		messageID = int64(toFloat(event["message_id"], 0))
	}
	if chatID == "" || messageID <= 0 {
		return nil
	}
	key := archiveKey(accountIndex, chatID, messageID)
	var record ArchivedMessage
	if prev := s.records[key]; prev != nil {
		record = *prev
	} else {
		record = ArchivedMessage{
			AccountIndex: accountIndex,
			ChatID:       chatID,
			MessageID:    messageID,
			Out:          boolField(event, "out"),
		}
	}
	if v := strField(event, "chat_title"); v != "" {
		record.ChatTitle = v
	}
	if v := strField(event, "chat_type"); v != "" {
		record.ChatType = v
	}
	if v := strField(event, "chat_username"); v != "" {
		record.ChatUsername = v
	}
	if msg != nil {
		record.Date = int64(toFloat(msg["date"], float64(record.Date)))
		record.Out = boolField(msg, "out")
		record.FromID = strField(msg, "from_id")
		record.FromName = strField(msg, "from_name")
		record.FromUsername = strField(msg, "from_username")
		record.IsService = boolField(msg, "is_service")
		record.HasMedia = boolField(msg, "has_media")
		record.Text = strField(msg, "text")
		record.GroupedID = strField(msg, "grouped_id")
	} else if s.records[key] == nil {
		return nil
	}
	if record.IsService {
		return nil
	}
	if eventType == "message_deleted" {
		if !record.Deleted {
			record.Deleted = true
			record.DeletedAt = now
		}
	} else {
		record.Deleted = false
		record.DeletedAt = 0
	}
	record.UpdatedAt = now
	record.Source = eventType
	record.EventID = int64(toFloat(event["event_id"], 0))
	return &record
}

func (s *ArchiveStore) query(q archiveQuery) ([]ArchivedMessage, int, archiveStats) {
	s.mu.Lock()
	defer s.mu.Unlock()
	keyword := strings.ToLower(strings.TrimSpace(q.Q))
	chatFilter := strings.ToLower(strings.TrimSpace(q.Chat))
	stats := archiveStats{Total: len(s.records), Path: s.path}
	if st, err := os.Stat(s.path); err == nil {
		stats.SizeBytes = st.Size()
	}
	out := make([]ArchivedMessage, 0)
	for _, record := range s.records {
		if record.Deleted {
			stats.Deleted++
		} else {
			stats.Kept++
		}
		if q.AccountIndex >= 0 && record.AccountIndex != q.AccountIndex {
			continue
		}
		if q.Status == "deleted" && !record.Deleted {
			continue
		}
		if q.Status == "kept" && record.Deleted {
			continue
		}
		if chatFilter != "" {
			haystack := strings.ToLower(record.ChatID + " " + record.ChatTitle + " " + record.ChatUsername)
			if !strings.Contains(haystack, chatFilter) {
				continue
			}
		}
		if keyword != "" {
			haystack := strings.ToLower(record.Text + " " + record.FromName + " " + record.FromUsername + " " + record.ChatTitle)
			if !strings.Contains(haystack, keyword) {
				continue
			}
		}
		out = append(out, *record)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Date != out[j].Date {
			return out[i].Date > out[j].Date
		}
		if out[i].MessageID != out[j].MessageID {
			return out[i].MessageID > out[j].MessageID
		}
		if out[i].AccountIndex != out[j].AccountIndex {
			return out[i].AccountIndex < out[j].AccountIndex
		}
		return out[i].ChatID < out[j].ChatID
	})
	total := len(out)
	if q.Offset > 0 {
		if q.Offset >= len(out) {
			out = nil
		} else {
			out = out[q.Offset:]
		}
	}
	if q.Limit > 0 && len(out) > q.Limit {
		out = out[:q.Limit]
	}
	return out, total, stats
}

type archiveChatSummary struct {
	AccountIndex int    `json:"account_index"`
	ChatID       string `json:"chat_id"`
	ChatTitle    string `json:"chat_title,omitempty"`
	ChatType     string `json:"chat_type,omitempty"`
	ChatUsername string `json:"chat_username,omitempty"`
	Count        int    `json:"count"`
	Deleted      int    `json:"deleted"`
	Kept         int    `json:"kept"`
	LastDate     int64  `json:"last_date"`
}

// chatSummaries 按 (账号, 会话) 聚合本地存档，供“按会话清理”界面选择。
func (s *ArchiveStore) chatSummaries() []archiveChatSummary {
	s.mu.Lock()
	defer s.mu.Unlock()
	type chatKey struct {
		account int
		chat    string
	}
	grouped := make(map[chatKey]*archiveChatSummary)
	for _, record := range s.records {
		k := chatKey{record.AccountIndex, record.ChatID}
		item := grouped[k]
		if item == nil {
			item = &archiveChatSummary{AccountIndex: record.AccountIndex, ChatID: record.ChatID}
			grouped[k] = item
		}
		item.Count++
		if record.Deleted {
			item.Deleted++
		} else {
			item.Kept++
		}
		if record.ChatTitle != "" {
			item.ChatTitle = record.ChatTitle
		}
		if record.ChatType != "" {
			item.ChatType = record.ChatType
		}
		if record.ChatUsername != "" {
			item.ChatUsername = record.ChatUsername
		}
		if record.Date > item.LastDate {
			item.LastDate = record.Date
		}
	}
	out := make([]archiveChatSummary, 0, len(grouped))
	for _, item := range grouped {
		out = append(out, *item)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		if out[i].LastDate != out[j].LastDate {
			return out[i].LastDate > out[j].LastDate
		}
		if out[i].AccountIndex != out[j].AccountIndex {
			return out[i].AccountIndex < out[j].AccountIndex
		}
		return out[i].ChatID < out[j].ChatID
	})
	return out
}

// deleteChat 删除某个会话（可按账号限定，accountIndex < 0 表示全部账号）的全部本地存档记录。
func (s *ArchiveStore) deleteChat(chatID string, accountIndex int) (int, int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	removed := 0
	for k, record := range s.records {
		if record.ChatID != chatID {
			continue
		}
		if accountIndex >= 0 && record.AccountIndex != accountIndex {
			continue
		}
		delete(s.records, k)
		removed++
	}
	if removed > 0 {
		if err := s.compactLocked(); err != nil {
			return removed, len(s.records), err
		}
	}
	return removed, len(s.records), nil
}

// CollectorStatus 是后台采集器暴露给前端的运行状态。
type CollectorStatus struct {
	Running         bool   `json:"running"`
	Connected       bool   `json:"connected"`
	SinceID         int64  `json:"since_id"`
	Epoch           string `json:"epoch,omitempty"`
	LastEventID     int64  `json:"last_event_id,omitempty"`
	LastEventAt     int64  `json:"last_event_at,omitempty"`
	LastPollAt      int64  `json:"last_poll_at,omitempty"`
	LastError       string `json:"last_error,omitempty"`
	EventsProcessed int64  `json:"events_processed"`
	MessagesApplied int64  `json:"messages_applied"`
	DroppedCount    int64  `json:"dropped_count"`
	DataDir         string `json:"data_dir,omitempty"`
}

type ArchiveCollector struct {
	mu          sync.Mutex
	status      CollectorStatus
	initialized bool
	sinceID     int64
	epoch       string
}

var (
	archiveStore     *ArchiveStore
	archiveCollector = &ArchiveCollector{}
)

// startArchiveCollector 打开本地存储并在后台持续消费控制通道事件。
func startArchiveCollector() *ArchiveStore {
	dir := filepath.Join(filepath.Dir(configPath), "data")
	store, err := newArchiveStore(dir)
	if err != nil {
		log.Printf("初始化本地存储失败: %v", err)
		archiveCollector.mu.Lock()
		archiveCollector.status.LastError = "初始化本地存储失败: " + err.Error()
		archiveCollector.mu.Unlock()
		return nil
	}
	archiveStore = store
	archiveCollector.mu.Lock()
	archiveCollector.status.Running = true
	archiveCollector.status.DataDir = dir
	if cur, ok := store.readCursor(); ok {
		archiveCollector.sinceID = cur.SinceID
		archiveCollector.epoch = cur.Epoch
		archiveCollector.status.SinceID = cur.SinceID
		archiveCollector.status.Epoch = cur.Epoch
		archiveCollector.initialized = true
	}
	archiveCollector.mu.Unlock()
	go archiveCollectorLoop()
	return store
}

func archiveCollectorLoop() {
	backoff := time.Second
	for {
		c := archiveCollector
		c.mu.Lock()
		initialized := c.initialized
		sinceID := c.sinceID
		epoch := c.epoch
		c.mu.Unlock()

		if !initialized {
			res := controlCall("get_event_cursor", nil, 8*time.Second)
			if !res.OK {
				setCollectorFailure(res.Error)
				backoff = sleepBackoff(backoff, 10*time.Second)
				continue
			}
			obj, _ := res.Result.(map[string]any)
			head := int64(toFloat(obj["head_event_id"], 0))
			newEpoch := strField(obj, "epoch")
			c.mu.Lock()
			c.sinceID = head
			c.epoch = newEpoch
			c.status.SinceID = head
			c.status.Epoch = newEpoch
			c.status.Connected = true
			c.status.LastError = ""
			c.status.LastPollAt = time.Now().Unix()
			c.initialized = true
			c.mu.Unlock()
			persistArchiveCursor(head, newEpoch)
			backoff = time.Second
			continue
		}

		args := map[string]any{
			"since_id":      sinceID,
			"limit":         100,
			"incoming_only": false,
			"timeout_ms":    5000,
		}
		if epoch != "" {
			args["epoch"] = epoch
		}
		res := controlCall("get_events", args, 20*time.Second)
		now := time.Now().Unix()
		if !res.OK {
			setCollectorFailure(res.Error)
			backoff = sleepBackoff(backoff, 10*time.Second)
			continue
		}
		backoff = time.Second
		obj, _ := res.Result.(map[string]any)
		if obj == nil {
			setCollectorFailure("控制通道返回的事件格式异常")
			backoff = sleepBackoff(backoff, 10*time.Second)
			continue
		}

		c.mu.Lock()
		c.status.Connected = true
		c.status.LastError = ""
		c.status.LastPollAt = now
		if e := strField(obj, "epoch"); e != "" {
			c.epoch = e
			c.status.Epoch = e
		}
		if v, ok := obj["dropped_count"]; ok {
			c.status.DroppedCount = int64(toFloat(v, 0))
		}
		c.mu.Unlock()

		if changed, _ := obj["epoch_changed"].(bool); changed {
			head := int64(toFloat(obj["head_event_id"], 0))
			c.mu.Lock()
			if c.sinceID > head {
				c.sinceID = head
				c.status.SinceID = head
			}
			newSince := c.sinceID
			newEpoch := c.epoch
			c.mu.Unlock()
			persistArchiveCursor(newSince, newEpoch)
			continue
		}

		events, _ := obj["events"].([]any)
		applied := archiveStore.applyEvents(events)
		if len(events) == 0 {
			continue
		}
		next := int64(toFloat(obj["next_event_id"], float64(sinceID)))
		lastEventID := int64(0)
		for _, raw := range events {
			if ev, ok := raw.(map[string]any); ok {
				if id := int64(toFloat(ev["event_id"], 0)); id > lastEventID {
					lastEventID = id
				}
			}
		}
		c.mu.Lock()
		if next > c.sinceID {
			c.sinceID = next
			c.status.SinceID = next
		}
		c.status.EventsProcessed += int64(len(events))
		c.status.MessagesApplied += int64(applied)
		if lastEventID > 0 {
			c.status.LastEventID = lastEventID
		}
		c.status.LastEventAt = now
		newSince := c.sinceID
		newEpoch := c.epoch
		c.mu.Unlock()
		persistArchiveCursor(newSince, newEpoch)
	}
}

func persistArchiveCursor(since int64, epoch string) {
	if archiveStore == nil {
		return
	}
	cur := archiveCursor{SinceID: since, Epoch: epoch, UpdatedAt: time.Now().Unix()}
	if err := archiveStore.writeCursor(cur); err != nil {
		log.Printf("写入采集游标失败: %v", err)
	}
}

func setCollectorFailure(errText string) {
	archiveCollector.mu.Lock()
	archiveCollector.status.Connected = false
	archiveCollector.status.LastError = errText
	archiveCollector.status.LastPollAt = time.Now().Unix()
	archiveCollector.mu.Unlock()
}

func sleepBackoff(current, max time.Duration) time.Duration {
	time.Sleep(current)
	next := current * 2
	if next > max {
		next = max
	}
	return next
}

func collectorStatus() CollectorStatus {
	archiveCollector.mu.Lock()
	defer archiveCollector.mu.Unlock()
	return archiveCollector.status
}

func strField(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	if value, ok := m[key].(string); ok {
		return value
	}
	return ""
}

func boolField(m map[string]any, key string) bool {
	if m == nil {
		return false
	}
	if value, ok := m[key].(bool); ok {
		return value
	}
	return false
}

type archiveTrendBucket struct {
	T     int64 `json:"t"`
	Total int   `json:"total"`
	Out   int   `json:"out"`
	In    int   `json:"in"`
}

type archiveEventTypeCount struct {
	Type  string `json:"type"`
	Count int    `json:"count"`
}

type archiveTopChat struct {
	ChatID    string `json:"chat_id"`
	ChatTitle string `json:"chat_title,omitempty"`
	ChatType  string `json:"chat_type,omitempty"`
	Count     int    `json:"count"`
	Deleted   int    `json:"deleted"`
}

type archiveOverviewStats struct {
	Total      int                     `json:"total"`
	Deleted    int                     `json:"deleted"`
	Kept       int                     `json:"kept"`
	SizeBytes  int64                   `json:"size_bytes"`
	Path       string                  `json:"path"`
	Trend      []archiveTrendBucket    `json:"trend"`
	EventTypes []archiveEventTypeCount `json:"event_types"`
	TopChats   []archiveTopChat        `json:"top_chats"`
	Collector  CollectorStatus         `json:"collector"`
}

// overviewStats 汇总总览看板需要的本地存档统计：最近 24 小时消息趋势、事件来源分布、活跃会话与采集器状态。
func (s *ArchiveStore) overviewStats() archiveOverviewStats {
	now := time.Now()
	endHour := now.Truncate(time.Hour).Unix()
	startHour := endHour - 23*3600
	trend := make([]archiveTrendBucket, 24)
	for i := 0; i < 24; i++ {
		trend[i] = archiveTrendBucket{T: startHour + int64(i)*3600}
	}
	type chatKey struct {
		account int
		chat    string
	}
	chats := map[chatKey]*archiveTopChat{}
	sourceCounts := map[string]int{}

	s.mu.Lock()
	stats := archiveOverviewStats{Total: len(s.records), Path: s.path}
	if st, err := os.Stat(s.path); err == nil {
		stats.SizeBytes = st.Size()
	}
	for _, record := range s.records {
		if record.Deleted {
			stats.Deleted++
		} else {
			stats.Kept++
		}
		ts := record.Date
		if ts <= 0 {
			ts = record.UpdatedAt
		}
		if ts >= startHour && ts < endHour+3600 {
			idx := int((ts - startHour) / 3600)
			if idx >= 0 && idx < len(trend) {
				trend[idx].Total++
				if record.Out {
					trend[idx].Out++
				} else {
					trend[idx].In++
				}
			}
		}
		source := record.Source
		if source == "" {
			source = "unknown"
		}
		sourceCounts[source]++
		key := chatKey{record.AccountIndex, record.ChatID}
		item := chats[key]
		if item == nil {
			item = &archiveTopChat{ChatID: record.ChatID}
			chats[key] = item
		}
		item.Count++
		if record.Deleted {
			item.Deleted++
		}
		if record.ChatTitle != "" {
			item.ChatTitle = record.ChatTitle
		}
		if record.ChatType != "" {
			item.ChatType = record.ChatType
		}
	}
	s.mu.Unlock()

	stats.Trend = trend
	stats.EventTypes = make([]archiveEventTypeCount, 0, len(sourceCounts))
	for name, count := range sourceCounts {
		stats.EventTypes = append(stats.EventTypes, archiveEventTypeCount{Type: name, Count: count})
	}
	sort.Slice(stats.EventTypes, func(i, j int) bool {
		if stats.EventTypes[i].Count != stats.EventTypes[j].Count {
			return stats.EventTypes[i].Count > stats.EventTypes[j].Count
		}
		return stats.EventTypes[i].Type < stats.EventTypes[j].Type
	})
	stats.TopChats = make([]archiveTopChat, 0, len(chats))
	for _, item := range chats {
		stats.TopChats = append(stats.TopChats, *item)
	}
	sort.Slice(stats.TopChats, func(i, j int) bool {
		if stats.TopChats[i].Count != stats.TopChats[j].Count {
			return stats.TopChats[i].Count > stats.TopChats[j].Count
		}
		return stats.TopChats[i].ChatID < stats.TopChats[j].ChatID
	})
	if len(stats.TopChats) > 8 {
		stats.TopChats = stats.TopChats[:8]
	}
	stats.Collector = collectorStatus()
	return stats
}
