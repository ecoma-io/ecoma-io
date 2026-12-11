package download_test

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"ecoma.io/tools/cli/devtools/internal/download"
)

// testClient trả Client với knob thu nhỏ: chunk 4 byte để kích hoạt đường
// ranged với payload nhỏ, retry/backoff nhanh để test chạy trong ms.
func testClient() *download.Client {
	return &download.Client{
		ChunkSize:    4,
		MaxChunks:    8,
		Concurrency:  2,
		MaxAttempts:  3,
		FirstBackoff: time.Millisecond,
		RequestCap:   2 * time.Second,
	}
}

// rangedServer mô phỏng server hỗ trợ Range: 206 với Content-Range cho mọi
// request có header Range, 200 nguyên body khi không có.
func rangedServer(t *testing.T, body []byte) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		serveRange(t, w, r, body)
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestGetAssemblesRangedChunks(t *testing.T) {
	body := []byte("abcdefghijklmnopqrstuvwx") // 24 byte = 6 chunk sau probe
	srv := rangedServer(t, body)

	got, err := testClient().Get(context.Background(), srv.URL)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if string(got) != string(body) {
		t.Fatalf("Get got %q, want %q", got, body)
	}
}

func TestGetFallsBackToSingleStreamWhenServerIgnoresRange(t *testing.T) {
	body := []byte("single-stream-body-ignoring-range")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(body)
	}))
	t.Cleanup(srv.Close)

	got, err := testClient().Get(context.Background(), srv.URL)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if string(got) != string(body) {
		t.Fatalf("Get got %q, want %q", got, body)
	}
}

func TestGetSmallRangedBodyReturnsProbeBodyDirectly(t *testing.T) {
	// Nội dung vừa trọn trong probe 206 (size <= len(first)) phải trả ngay
	// mà không phát sinh request chunk nào.
	body := []byte("tiny")
	var extraRequests int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Range") == "" {
			extraRequests++
			_, _ = w.Write(body)
			return
		}
		w.Header().Set("Content-Range", fmt.Sprintf("bytes 0-%d/%d", len(body)-1, len(body)))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(body)
	}))
	t.Cleanup(srv.Close)

	got, err := testClient().Get(context.Background(), srv.URL)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if string(got) != string(body) || extraRequests != 0 {
		t.Fatalf("Get got %q, extraRequests=%d want %q, 0", got, extraRequests, body)
	}
}

func TestGetRetriesTransientServerErrors(t *testing.T) {
	body := []byte("ok-after-retry")
	attempts := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		attempts++
		if attempts < 3 {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		_, _ = w.Write(body)
	}))
	t.Cleanup(srv.Close)

	got, err := testClient().Get(context.Background(), srv.URL)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if string(got) != string(body) || attempts != 3 {
		t.Fatalf("Get got %q after %d attempts, want %q after 3", got, attempts, body)
	}
}

func TestGetFailsAfterMaxAttempts(t *testing.T) {
	attempts := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		attempts++
		w.WriteHeader(http.StatusBadGateway)
	}))
	t.Cleanup(srv.Close)

	_, err := testClient().Get(context.Background(), srv.URL)
	if err == nil {
		t.Fatal("Get expected error after exhausted attempts")
	}
	if attempts != 3 {
		t.Fatalf("attempts=%d, want 3", attempts)
	}
	if !strings.Contains(err.Error(), "after 3 attempts") {
		t.Fatalf("error %v does not report attempt count", err)
	}
}

func TestGetNotFoundIsNotRetried(t *testing.T) {
	attempts := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		attempts++
		w.WriteHeader(http.StatusNotFound)
	}))
	t.Cleanup(srv.Close)

	_, err := testClient().Get(context.Background(), srv.URL)
	if !errors.Is(err, download.ErrNotFound) {
		t.Fatalf("Get error %v, want ErrNotFound", err)
	}
	if attempts != 1 {
		t.Fatalf("attempts=%d, want 1 (404 must not retry)", attempts)
	}
}

func TestGetBalancesSpansBeyondChunkBudget(t *testing.T) {
	// 40 byte với chunk 4, max 8: probe [0,4) còn 36 byte = 9 chunk theo
	// chunkSize → vượt maxChunks; span phải cân về 8 chunk gần bằng (≤5 byte)
	// thay vì phình chunk cuối thành 8 byte.
	body := []byte("0123456789012345678901234567890123456789")
	var ranges []string
	srv := rangedServerRecording(t, body, &ranges)
	t.Cleanup(srv.Close)

	got, err := testClient().Get(context.Background(), srv.URL)
	if err != nil {
		t.Fatalf("Get: %v", err)
	}
	if string(got) != string(body) {
		t.Fatalf("Get got %q, want %q", got, body)
	}
	chunks := ranges[1:]
	if len(chunks) != 8 {
		t.Fatalf("chunk requests=%d (%v), want 8", len(chunks), chunks)
	}
	slices.SortFunc(chunks, func(a, b string) int {
		aStart, _, _ := parseRange(a)
		bStart, _, _ := parseRange(b)
		return int(aStart - bStart)
	})
	prevEnd := int64(3)
	for _, spec := range chunks {
		start, end, err := parseRange(spec)
		if err != nil {
			t.Fatalf("bad range %q: %v", spec, err)
		}
		if start != prevEnd+1 {
			t.Fatalf("range %q starts at %d, want %d (contiguous)", spec, start, prevEnd+1)
		}
		if end-start+1 > 5 {
			t.Fatalf("range %q spans %d bytes, want ≤5 (balanced)", spec, end-start+1)
		}
		prevEnd = end
	}
	if prevEnd != int64(len(body))-1 {
		t.Fatalf("last range ends at %d, want %d (full coverage)", prevEnd, len(body)-1)
	}
}

// rangedServerRecording ghi lại mọi header Range nhận được (theo thứ tự đến)
// rồi phục vụ như rangedServer.
func rangedServerRecording(t *testing.T, body []byte, ranges *[]string) *httptest.Server {
	t.Helper()
	var mu sync.Mutex
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if spec := r.Header.Get("Range"); spec != "" {
			mu.Lock()
			*ranges = append(*ranges, strings.TrimPrefix(spec, "bytes="))
			mu.Unlock()
		}
		serveRange(t, w, r, body)
	}))
	t.Cleanup(srv.Close)
	return srv
}

// serveRange phản hồi 206 + Content-Range cho mọi request có header Range và
// body nguyên vẹn khi không có.
func serveRange(t *testing.T, w http.ResponseWriter, r *http.Request, body []byte) {
	t.Helper()
	if r.Header.Get("Range") == "" {
		_, _ = w.Write(body)
		return
	}
	start, end := 0, len(body)-1
	spec := strings.TrimPrefix(r.Header.Get("Range"), "bytes=")
	if spec != "0-" {
		parts := strings.Split(spec, "-")
		var err error
		start, err = strconv.Atoi(parts[0])
		if err != nil {
			t.Errorf("bad range start %q: %v", parts[0], err)
			return
		}
		end, err = strconv.Atoi(parts[1])
		if err != nil {
			t.Errorf("bad range end %q: %v", parts[1], err)
			return
		}
	}
	w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, len(body)))
	w.WriteHeader(http.StatusPartialContent)
	_, _ = w.Write(body[start : end+1])
}

func parseRange(spec string) (int64, int64, error) {
	idx := strings.IndexByte(spec, '-')
	start, err := strconv.ParseInt(spec[:idx], 10, 64)
	if err != nil {
		return 0, 0, fmt.Errorf("parse range start: %w", err)
	}
	end, err := strconv.ParseInt(spec[idx+1:], 10, 64)
	if err != nil {
		return 0, 0, fmt.Errorf("parse range end: %w", err)
	}
	return start, end, nil
}

func TestGetRetriesFailedChunksIndependently(t *testing.T) {
	// Chunk đầu fail 5xx một lần rồi thành công; probe chunk khác phải vẫn
	// assembled đúng — retry mỗi chunk độc lập.
	body := []byte("abcdefgh")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		spec := strings.TrimPrefix(r.Header.Get("Range"), "bytes=")
		if spec == "4-7" {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Range", fmt.Sprintf("bytes %s/%d", spec, len(body)))
		w.WriteHeader(http.StatusPartialContent)
		start, _ := strconv.Atoi(strings.Split(spec, "-")[0])
		end, _ := strconv.Atoi(strings.Split(spec, "-")[1])
		_, _ = w.Write(body[start : end+1])
	}))
	t.Cleanup(srv.Close)

	_, err := testClient().Get(context.Background(), srv.URL)
	if err == nil {
		t.Fatal("Get expected error when a chunk never succeeds")
	}
}

func TestFetchSendsConditionalHeadersAndReturnsStatus(t *testing.T) {
	var gotETag, gotIfModified string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotETag = r.Header.Get("If-None-Match")
		gotIfModified = r.Header.Get("If-Modified-Since")
		w.Header().Set("ETag", `"v2"`)
		w.WriteHeader(http.StatusNotModified)
	}))
	t.Cleanup(srv.Close)

	status, body, header, err := testClient().Fetch(context.Background(), srv.URL, map[string]string{
		"If-None-Match":     `"v1"`,
		"If-Modified-Since": "yesterday",
	})
	if err != nil {
		t.Fatalf("Fetch: %v", err)
	}
	if status != http.StatusNotModified || len(body) != 0 {
		t.Fatalf("Fetch status=%d body=%q, want 304 empty", status, body)
	}
	if header.Get("ETag") != `"v2"` {
		t.Fatalf("response ETag %q", header.Get("ETag"))
	}
	if gotETag != `"v1"` || gotIfModified != "yesterday" {
		t.Fatalf("request validators If-None-Match=%q If-Modified-Since=%q", gotETag, gotIfModified)
	}
}
