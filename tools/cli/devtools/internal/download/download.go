// Package download tải artifact HTTP với ba thuộc tính: chunk song song theo
// Range khi server hỗ trợ, retry mỗi request (lỗi mạng, 429, 5xx) với backoff
// exponential, và fallback single-stream khi server không hỗ trợ Range. Nội
// dung trả về nguyên trong bộ nhớ; checksum do caller verify (ranh giới tin
// cậy thuộc installer).
package download

import (
	"context"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Tham số mặc định: chunk 8 MiB, tối đa 16 chunk (256 MiB) — vượt ngưỡng thì
// tăng chunk size thay vì tăng số chunk; concurrency 4 là đủ cho băng thông
// cá nhân mà không chọc nghịch CDN.
const (
	defaultChunkSize    = 8 << 20
	defaultMaxChunks    = 16
	defaultConcurrency  = 4
	defaultMaxAttempts  = 4
	defaultFirstBackoff = 500 * time.Millisecond
	defaultRequestCap   = 600 * time.Second
)

// ErrNotFound là lỗi khi server trả 404 — caller phân biệt với lỗi mạng có
// retry được.
var ErrNotFound = errors.New("http 404")

// Client tải nội dung URL về bộ nhớ. Các trường knob nil/0 hợp lệ: dùng giá
// trị mặc định; test thu nhỏ để chạy nhanh.
type Client struct {
	// HTTP nil hợp lệ: dùng http.Client mặc định.
	HTTP *http.Client
	// ChunkSize byte mỗi Range chunk; MaxChunks chặn số chunk (chunk cuối
	// gộp phần còn lại); Concurrency worker tải song song.
	ChunkSize   int
	MaxChunks   int
	Concurrency int
	// MaxAttempts số lần thử mỗi request; FirstBackoff delay retry đầu;
	// RequestCap deadline mỗi lần thử.
	MaxAttempts  int
	FirstBackoff time.Duration
	RequestCap   time.Duration
}

func (c *Client) chunkSize() int {
	if c.ChunkSize > 0 {
		return c.ChunkSize
	}
	return defaultChunkSize
}

func (c *Client) maxChunks() int {
	if c.MaxChunks > 0 {
		return c.MaxChunks
	}
	return defaultMaxChunks
}

func (c *Client) concurrency() int {
	if c.Concurrency > 0 {
		return c.Concurrency
	}
	return defaultConcurrency
}

func (c *Client) maxAttempts() int {
	if c.MaxAttempts > 0 {
		return c.MaxAttempts
	}
	return defaultMaxAttempts
}

func (c *Client) firstBackoff() time.Duration {
	if c.FirstBackoff > 0 {
		return c.FirstBackoff
	}
	return defaultFirstBackoff
}

func (c *Client) requestCap() time.Duration {
	if c.RequestCap > 0 {
		return c.RequestCap
	}
	return defaultRequestCap
}

// chunk là một khoảng byte cần tải; index là vị trí trong danh sách job, dùng
// chốt lỗi về đúng phần tử.
type chunk struct {
	index      int
	start, end int64
}

// Fetch GET url với headers tùy ý (conditional GET của schema sync), retry
// như mọi request khác; trả status cuối, body và headers. Lỗi transport trả
// error; status 4xx/5xx trả qua status để caller tự phân loại.
func (c *Client) Fetch(ctx context.Context, url string, headers map[string]string) (int, []byte, http.Header, error) {
	var (
		status int
		body   []byte
		header http.Header
	)
	err := c.retry(ctx, func(actx context.Context) error {
		req, reqErr := http.NewRequestWithContext(actx, http.MethodGet, url, nil)
		if reqErr != nil {
			return fmt.Errorf("build request: %w", reqErr)
		}
		for key, value := range headers {
			req.Header.Set(key, value)
		}
		resp, reqErr := c.http().Do(req)
		if reqErr != nil {
			return fmt.Errorf("get %s: %w", url, reqErr)
		}
		defer func() { _ = resp.Body.Close() }()
		read, readErr := io.ReadAll(resp.Body)
		if readErr != nil {
			return fmt.Errorf("read body: %w", readErr)
		}
		// Body của lỗi đọc đứt cũng không dùng được; chỉ chốt khi đọc trọn.
		status, body, header = resp.StatusCode, read, resp.Header
		return nil
	})
	if err != nil {
		return 0, nil, nil, err
	}
	return status, body, header, nil
}

// Get tải toàn bộ nội dung url. Probe đầu tiên lấy đúng chunk đầu
// (bytes=0-<chunkSize-1>): 206 cho biết server hỗ trợ Range kèm tổng size
// trong Content-Range → phần còn lại tải theo chunk song song; 200 nghĩa là
// server bỏ qua Range → single-stream. Mọi request được retry riêng; lỗi sau
// maxAttempts trả về error cuối.
func (c *Client) Get(ctx context.Context, url string) ([]byte, error) {
	var first []byte
	ranges := false
	var size int64

	err := c.retry(ctx, func(actx context.Context) error {
		req, reqErr := http.NewRequestWithContext(actx, http.MethodGet, url, nil)
		if reqErr != nil {
			return fmt.Errorf("build request: %w", reqErr)
		}
		req.Header.Set("Range", fmt.Sprintf("bytes=0-%d", c.chunkSize()-1))
		resp, reqErr := c.http().Do(req)
		if reqErr != nil {
			return fmt.Errorf("get %s: %w", url, reqErr)
		}
		defer func() { _ = resp.Body.Close() }()

		switch resp.StatusCode {
		case http.StatusNotFound:
			return fmt.Errorf("%w: %s", ErrNotFound, url)
		case http.StatusPartialContent:
			// 206 cho probe chunk đầu: server hỗ trợ Range; Content-Range khai
			// tổng size ("bytes 0-<end>/<total>", total có thể '*').
			ranges = true
			size = contentRangeTotal(resp.Header.Get("Content-Range"))
			body, readErr := io.ReadAll(resp.Body)
			if readErr != nil {
				return fmt.Errorf("read body: %w", readErr)
			}
			first = body
			return nil
		case http.StatusOK:
			// 200 thay vì 206: server bỏ qua Range → single-stream.
			ranges = false
			body, readErr := io.ReadAll(resp.Body)
			if readErr != nil {
				return fmt.Errorf("read body: %w", readErr)
			}
			first = body
			size = int64(len(body))
			return nil
		default:
			return &statusError{code: resp.StatusCode}
		}
	})
	if err != nil {
		return nil, err
	}
	if !ranges || size <= int64(len(first)) {
		return first, nil
	}
	if size <= 0 {
		return nil, fmt.Errorf("server declared no total size in Content-Range for %s", url)
	}
	return c.getRanged(ctx, url, first, size)
}

// getRanged tải phần còn lại [len(first), size) theo chunk song song vào
// buffer đã cấp phát; retry mỗi chunk độc lập, một chunk hỏng hủy kết quả.
// Số chunk = min(maxChunks, ceil(remaining/chunkSize)); vượt ngân sách chunk
// thì cân lại size sao cho mọi chunk gần bằng nhau thay vì phình chunk cuối.
func (c *Client) getRanged(ctx context.Context, url string, first []byte, size int64) ([]byte, error) {
	buf := make([]byte, size)
	copy(buf, first)

	remaining := size - int64(len(first))
	count := int(min(int64(c.maxChunks()), (remaining+int64(c.chunkSize())-1)/int64(c.chunkSize())))
	spanSize := (remaining + int64(count) - 1) / int64(count)

	var spans []chunk
	start := int64(len(first))
	for range count {
		end := min(start+spanSize, size) - 1
		spans = append(spans, chunk{index: len(spans), start: start, end: end})
		start = end + 1
	}

	jobs := make(chan chunk)
	errs := make([]error, len(spans))
	var wg sync.WaitGroup
	worker := func() {
		defer wg.Done()
		for s := range jobs {
			errs[s.index] = c.fetchChunk(ctx, url, s, buf)
		}
	}
	for range min(c.concurrency(), len(spans)) {
		wg.Add(1)
		go worker()
	}
	for _, s := range spans {
		jobs <- s
	}
	close(jobs)
	wg.Wait()
	for _, err := range errs {
		if err != nil {
			return nil, err
		}
	}
	return buf, nil
}

func (c *Client) fetchChunk(ctx context.Context, url string, s chunk, buf []byte) error {
	var body []byte
	err := c.retry(ctx, func(actx context.Context) error {
		req, reqErr := http.NewRequestWithContext(actx, http.MethodGet, url, nil)
		if reqErr != nil {
			return fmt.Errorf("build request: %w", reqErr)
		}
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", s.start, s.end))
		resp, reqErr := c.http().Do(req)
		if reqErr != nil {
			return fmt.Errorf("get chunk %d-%d: %w", s.start, s.end, reqErr)
		}
		defer func() { _ = resp.Body.Close() }()
		if resp.StatusCode != http.StatusPartialContent {
			return &statusError{code: resp.StatusCode}
		}
		body, reqErr = io.ReadAll(resp.Body)
		if reqErr != nil {
			return fmt.Errorf("read chunk %d-%d: %w", s.start, s.end, reqErr)
		}
		return nil
	})
	if err != nil {
		return err
	}
	if int64(len(body)) != s.end-s.start+1 {
		return fmt.Errorf("chunk %d-%d: got %d bytes, want %d", s.start, s.end, len(body), s.end-s.start+1)
	}
	copy(buf[s.start:], body)
	return nil
}

func (c *Client) http() *http.Client {
	if c.HTTP != nil {
		return c.HTTP
	}
	return http.DefaultClient
}

// retry chạy fn tối đa maxAttempts lần; mỗi lần thử nhận một ctx với deadline
// requestCap (download stream multi-MB cần ngân sách lớn, nhưng không có cap
// thì server đình trệ treo install). Backoff exponential có jitter; retry
// được trên lỗi mạng/timeout, 429 và 5xx. Context hủy dừng ngay.
func (c *Client) retry(ctx context.Context, fn func(actx context.Context) error) error {
	var last error
	for attempt := range c.maxAttempts() {
		actx, cancel := context.WithTimeout(ctx, c.requestCap())
		err := fn(actx)
		cancel()
		if err == nil {
			return nil
		}
		if ctx.Err() != nil {
			return fmt.Errorf("context done: %w", ctx.Err())
		}
		if !retryable(err) {
			return err
		}
		last = err
		delay := c.firstBackoff() << attempt
		//nolint:gosec // Why: jitter backoff cho retry mạng, không phải mục
		// đích bảo mật. Safety: độ trễ retry không ảnh hưởng tính đúng đắn
		// hay an ninh của nội dung tải (checksum vẫn verify ở caller). Scope:
		// một dòng, không thể hẹp hơn.
		delay += time.Duration(rand.Int64N(int64(delay / 2)))
		select {
		case <-ctx.Done():
			return fmt.Errorf("context done: %w", ctx.Err())
		case <-time.After(delay):
		}
	}
	return fmt.Errorf("after %d attempts: %w", c.maxAttempts(), last)
}

func retryable(err error) bool {
	if errors.Is(err, ErrNotFound) {
		return false
	}
	if serr, ok := errors.AsType[*statusError](err); ok {
		return serr.code == http.StatusTooManyRequests || serr.code >= 500
	}
	// Lỗi transport (DNS, reset, timeout) đều retry được.
	return true
}

type statusError struct{ code int }

func (e *statusError) Error() string { return fmt.Sprintf("http %d", e.code) }

// contentRangeTotal bóc total từ header Content-Range ("bytes 0-99/1000");
// trả 0 khi header thiếu hoặc total là '*'.
func contentRangeTotal(header string) int64 {
	_, total, found := strings.Cut(header, "/")
	if !found {
		return 0
	}
	size, err := strconv.ParseInt(strings.TrimSpace(total), 10, 64)
	if err != nil {
		return 0
	}
	return size
}
