// Package agent chạy vòng review bounded, read-only cho từng nhóm file:
// hội thoại LLM per-group với các tool read-only, effort preset, grace
// round và gate budget.
//
// progress.go ghi log tiến trình review ra stderr: dòng định dạng cố định
// tiếng Anh với prefix "[cr] ", màu ANSI chỉ bật khi writer là terminal ký
// tự. Mọi method goroutine-safe (mutex) vì các nhóm review chạy song song;
// log chỉ mang path/số dòng/tên tool/lỗi đã phân loại — không bao giờ nội
// dung file, prompt hay secret.
package agent

import (
	"context"
	"fmt"
	"io"
	"os"
	"sync"
	"time"
)

// Progress ghi các dòng tiến trình của một lần chạy review. Mỗi dòng được
// ghi trong đúng một lần Write để hai goroutine không chen dòng.
type Progress struct {
	mu sync.Mutex
	w  io.Writer
	// dim, reset, cyan, green, red là mã ANSI; rỗng khi writer không phải
	// terminal ký tự.
	dim, reset, cyan, green, red string
}

// NewProgress dựng Progress ghi vào w. Màu chỉ bật khi w là *os.File ứng
// char device (terminal).
func NewProgress(w io.Writer) *Progress {
	p := &Progress{w: w}
	if f, ok := w.(*os.File); ok {
		if info, err := f.Stat(); err == nil && info.Mode()&os.ModeCharDevice != 0 {
			p.dim, p.reset, p.cyan, p.green, p.red = "\x1b[2m", "\x1b[0m", "\x1b[36m", "\x1b[32m", "\x1b[31m"
		}
	}
	return p
}

// groupLabelKey là khoá context giá trị nhãn "i/G" của nhóm đang chạy, để
// tool executor log đúng nhóm mà không phải truyền thêm tham số qua mọi
// tầng handler.
type groupLabelKey struct{}

// groupLabel đọc nhãn nhóm từ ctx; "?" khi thiếu (tool được gọi trực tiếp
// trong test ngoài vòng review).
func groupLabel(ctx context.Context) string {
	if v, ok := ctx.Value(groupLabelKey{}).(string); ok && v != "" {
		return v
	}
	return "?"
}

// emit format một dòng, thêm prefix "[cr] " (dim khi có màu) và ghi trong
// một lần Write dưới khoá.
func (p *Progress) emit(format string, args ...any) {
	p.mu.Lock()
	defer p.mu.Unlock()
	// Log tiến trình best-effort: lỗi ghi (stderr đóng chẳng hạn) không được
	// làm fail lần chạy review.
	_, _ = fmt.Fprintf(p.w, p.dim+"[cr]"+p.reset+" "+format+"\n", args...)
}

func (p *Progress) icon(icon, color string) string {
	if color == "" {
		return icon
	}
	return color + icon + p.reset
}

// Startup log hai dòng đầu của lần chạy: tổng quan file và ngân sách token.
func (p *Progress) Startup(changed, reviewing int, mode, effort string, budget int64) {
	p.emit("%d file(s) changed, reviewing %d (mode: %s, effort: %s)", changed, reviewing, mode, effort)
	p.emit("token budget: %d", budget)
}

// GroupStart log một nhóm chuẩn bị được dispatch kèm ước lượng token.
func (p *Progress) GroupStart(idx, total, files int, estTokens int64) {
	p.emit("group %d/%d: %d file(s), ~%d tokens", idx, total, files, estTokens)
}

// RoundStart log bắt đầu một vòng review (hội thoại agent mới) của nhóm.
func (p *Progress) RoundStart(groupIdx, total, round, maxRounds int) {
	p.emit("group %d/%d round %d/%d", groupIdx, total, round, maxRounds)
}

// ToolStart log một tool call sắp thực thi kèm tóm tắt arguments ngắn.
func (p *Progress) ToolStart(groupLabel, tool, summary string) {
	p.emit("group %s %s %s %s", groupLabel, p.icon("▶", p.cyan), tool, summary)
}

// ToolDone log một tool call hoàn thành kèm thời gian thực thi.
func (p *Progress) ToolDone(groupLabel, tool string, d time.Duration) {
	p.emit("group %s %s %s (%s)", groupLabel, p.icon("✔", p.green), tool, d)
}

// ToolFail log một tool call thất bại; err đã được phân loại, không mang
// body lỗi thô.
func (p *Progress) ToolFail(groupLabel, tool string, err error) {
	p.emit("group %s %s %s failed: %v", groupLabel, p.icon("✘", p.red), tool, err)
}

// Infof log một dòng thông tin tuỳ ý (dừng sớm, vòng lỗi, cảnh báo mềm).
func (p *Progress) Infof(format string, args ...any) {
	p.emit(format, args...)
}

// Summary log dòng tổng kết cuối lần chạy.
func (p *Progress) Summary(status string, findings int, prompt, completion int64, elapsed time.Duration) {
	p.emit("summary: %s — %d finding(s), ~%d prompt + ~%d completion tokens, %s elapsed",
		status, findings, prompt, completion, elapsed)
}
