package main

import (
	"bytes"
	"encoding/json"
	"math"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
)

// AuditEntry 是 control_audit.jsonl 中的一行（只包含命令名、耗时和成功状态）。
type AuditEntry struct {
	TS         float64 `json:"ts"`
	Command    string  `json:"command"`
	OK         bool    `json:"ok"`
	DurationMS float64 `json:"duration_ms"`
}

// AuditLog 按文件增量读取 control_audit.jsonl，避免每次全量解析。
type AuditLog struct {
	mu      sync.Mutex
	path    string
	offset  int64
	entries []AuditEntry
}

var auditLog AuditLog

func (a *AuditLog) reset(path string) {
	a.path = path
	a.offset = 0
	a.entries = nil
}

func (a *AuditLog) refresh(path string) []AuditEntry {
	a.mu.Lock()
	defer a.mu.Unlock()
	if path == "" {
		return nil
	}
	if path != a.path {
		a.reset(path)
	}
	stat, err := os.Stat(path)
	if err != nil {
		a.reset(path)
		return nil
	}
	if stat.Size() < a.offset {
		a.reset(path)
	}
	if stat.Size() > a.offset {
		file, err := os.Open(path)
		if err != nil {
			return a.snapshotLocked()
		}
		defer file.Close()
		if _, err := file.Seek(a.offset, 0); err != nil {
			return a.snapshotLocked()
		}
		chunk := make([]byte, stat.Size()-a.offset)
		n, _ := file.Read(chunk)
		chunk = chunk[:n]
		lastNewline := bytes.LastIndexByte(chunk, '\n')
		if lastNewline >= 0 {
			complete := chunk[:lastNewline+1]
			a.offset += int64(len(complete))
			for _, line := range bytes.Split(complete, []byte("\n")) {
				line = bytes.TrimSpace(line)
				if len(line) == 0 {
					continue
				}
				var raw struct {
					TS         float64 `json:"ts"`
					Command    string  `json:"command"`
					OK         bool    `json:"ok"`
					DurationMS float64 `json:"duration_ms"`
				}
				if json.Unmarshal(line, &raw) != nil || raw.Command == "" {
					continue
				}
				a.entries = append(a.entries, AuditEntry{
					TS:         raw.TS,
					Command:    raw.Command,
					OK:         raw.OK,
					DurationMS: math.Round(raw.DurationMS*10) / 10,
				})
			}
			if len(a.entries) > 300000 {
				a.entries = append([]AuditEntry(nil), a.entries[len(a.entries)-150000:]...)
			}
		}
	}
	return a.snapshotLocked()
}

func (a *AuditLog) snapshotLocked() []AuditEntry {
	out := make([]AuditEntry, len(a.entries))
	copy(out, a.entries)
	return out
}

type AuditSummary struct {
	Total       int     `json:"total"`
	OK          int     `json:"ok"`
	Fail        int     `json:"fail"`
	SuccessRate float64 `json:"success_rate"`
	AvgMS       float64 `json:"avg_ms"`
	P50MS       float64 `json:"p50_ms"`
	P95MS       float64 `json:"p95_ms"`
	MaxMS       float64 `json:"max_ms"`
}

type AuditTopCommand struct {
	Command string  `json:"command"`
	Count   int     `json:"count"`
	OK      int     `json:"ok"`
	Fail    int     `json:"fail"`
	AvgMS   float64 `json:"avg_ms"`
	MaxMS   float64 `json:"max_ms"`
	OKRate  float64 `json:"ok_rate"`
}

type AuditTimelineBucket struct {
	T     int64 `json:"t"`
	Total int   `json:"total"`
	Fail  int   `json:"fail"`
}

type AuditData struct {
	OK          bool                  `json:"ok"`
	Path        string                `json:"path"`
	Exists      bool                  `json:"exists"`
	FileSize    int64                 `json:"file_size"`
	TotalLines  int                   `json:"total_lines"`
	Matched     int                   `json:"matched"`
	Summary     AuditSummary          `json:"summary"`
	TopCommands []AuditTopCommand     `json:"top_commands"`
	Timeline    []AuditTimelineBucket `json:"timeline"`
	Recent      []AuditEntry          `json:"recent"`
	GeneratedAt float64               `json:"generated_at"`
	Error       string                `json:"error,omitempty"`
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }
func round4(v float64) float64 { return math.Round(v*10000) / 10000 }

func percentile(sorted []float64, p float64) float64 {
	if len(sorted) == 0 {
		return 0
	}
	index := int(math.Round(float64(len(sorted)-1) * p))
	if index < 0 {
		index = 0
	}
	if index >= len(sorted) {
		index = len(sorted) - 1
	}
	return sorted[index]
}

// auditSelect 读取审计日志并按命令 / 状态 / 时间范围过滤：
// base 为时间 + 命令过滤后的全部记录（用于统计），filtered 再叠加状态过滤（用于最近请求与导出），totalLines 为日志总行数。
func auditSelect(command, ok string, minutes float64) (base, filtered []AuditEntry, totalLines int) {
	eff := effective()
	entries := auditLog.refresh(eff.AuditFile)
	now := float64(time.Now().UnixNano()) / 1e9
	since := 0.0
	if minutes > 0 {
		since = now - minutes*60
	}
	commandQuery := strings.ToLower(strings.TrimSpace(command))
	okFilter := strings.ToLower(strings.TrimSpace(ok))

	base = make([]AuditEntry, 0, len(entries))
	filtered = make([]AuditEntry, 0, len(entries))
	for _, entry := range entries {
		if since > 0 && entry.TS < since {
			continue
		}
		if commandQuery != "" && !strings.Contains(strings.ToLower(entry.Command), commandQuery) {
			continue
		}
		base = append(base, entry)
		switch okFilter {
		case "1", "true", "ok":
			if entry.OK {
				filtered = append(filtered, entry)
			}
		case "0", "false", "fail":
			if !entry.OK {
				filtered = append(filtered, entry)
			}
		default:
			filtered = append(filtered, entry)
		}
	}
	return base, filtered, len(entries)
}

func auditQuery(limit int, command, ok string, minutes float64) AuditData {
	eff := effective()
	path := eff.AuditFile
	now := float64(time.Now().UnixNano()) / 1e9
	base, filtered, totalLines := auditSelect(command, ok, minutes)

	total := len(base)
	okCount := 0
	durations := make([]float64, 0, total)
	for _, entry := range base {
		if entry.OK {
			okCount++
		}
		durations = append(durations, entry.DurationMS)
	}
	sort.Float64s(durations)
	summary := AuditSummary{Total: total, OK: okCount, Fail: total - okCount}
	if total > 0 {
		summary.SuccessRate = round4(float64(okCount) / float64(total))
		summary.AvgMS = round1(float64(sum(durations)) / float64(total))
		summary.P50MS = round1(percentile(durations, 0.5))
		summary.P95MS = round1(percentile(durations, 0.95))
		summary.MaxMS = round1(durations[len(durations)-1])
	}

	type commandBucket struct {
		count int
		ok    int
		fail  int
		total float64
		max   float64
	}
	buckets := map[string]*commandBucket{}
	for _, entry := range base {
		b, exists := buckets[entry.Command]
		if !exists {
			b = &commandBucket{}
			buckets[entry.Command] = b
		}
		b.count++
		if entry.OK {
			b.ok++
		} else {
			b.fail++
		}
		b.total += entry.DurationMS
		if entry.DurationMS > b.max {
			b.max = entry.DurationMS
		}
	}
	topCommands := make([]AuditTopCommand, 0, len(buckets))
	for name, b := range buckets {
		topCommands = append(topCommands, AuditTopCommand{
			Command: name,
			Count:   b.count,
			OK:      b.ok,
			Fail:    b.fail,
			AvgMS:   round1(b.total / float64(b.count)),
			MaxMS:   round1(b.max),
			OKRate:  round4(float64(b.ok) / float64(b.count)),
		})
	}
	sort.Slice(topCommands, func(i, j int) bool {
		if topCommands[i].Count != topCommands[j].Count {
			return topCommands[i].Count > topCommands[j].Count
		}
		return topCommands[i].Command < topCommands[j].Command
	})
	if len(topCommands) > 20 {
		topCommands = topCommands[:20]
	}

	endMinute := int64(now) / 60 * 60
	timeline := make([]AuditTimelineBucket, 0, 60)
	indexByMinute := map[int64]int{}
	for offset := 59; offset >= 0; offset-- {
		t := endMinute - int64(offset)*60
		indexByMinute[t] = len(timeline)
		timeline = append(timeline, AuditTimelineBucket{T: t})
	}
	for _, entry := range base {
		minute := int64(entry.TS) / 60 * 60
		if idx, exists := indexByMinute[minute]; exists {
			timeline[idx].Total++
			if !entry.OK {
				timeline[idx].Fail++
			}
		}
	}

	if limit < 1 {
		limit = 1
	}
	if limit > 2000 {
		limit = 2000
	}
	recent := make([]AuditEntry, 0, limit)
	for i := len(filtered) - 1; i >= 0 && len(recent) < limit; i-- {
		recent = append(recent, filtered[i])
	}

	fileSize := int64(0)
	exists := false
	if path != "" {
		if st, err := os.Stat(path); err == nil {
			fileSize = st.Size()
			exists = true
		}
	}

	return AuditData{
		OK:          true,
		Path:        path,
		Exists:      exists,
		FileSize:    fileSize,
		TotalLines:  totalLines,
		Matched:     len(filtered),
		Summary:     summary,
		TopCommands: topCommands,
		Timeline:    timeline,
		Recent:      recent,
		GeneratedAt: now,
	}
}

func sum(values []float64) float64 {
	total := 0.0
	for _, v := range values {
		total += v
	}
	return total
}
