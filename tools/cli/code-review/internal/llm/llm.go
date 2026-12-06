// Package llm hiện thực client Chat Completions tương thích OpenAI: một
// protocol duy nhất, bearer auth, không stream, có retry. Client an
// toàn khi dùng đồng thời (các group review chạy song song).
package llm

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"ecoma.io/tools/cli/code-review/internal/runmeta"
)

// ToolCall là một lời gọi tool do model trả về; Arguments là chuỗi JSON.
type ToolCall struct {
	ID, Name, Arguments string
}

// Message là một tin nhắn trong hội thoại.
type Message struct {
	Role, Content string
	ToolCalls     []ToolCall
	ToolCallID    string
}

// Tool khai báo một tool khả dụng cho model.
type Tool struct {
	Name, Description string
	Parameters        map[string]any
}

// Request là một yêu cầu chat.
type Request struct {
	Model     string
	Messages  []Message
	Tools     []Tool
	MaxTokens int
}

// Response là kết quả một lượt chat.
type Response struct {
	Content      string
	ToolCalls    []ToolCall
	FinishReason string
	Usage        runmeta.Usage
}

// Client là contract gọi API chat của LLM.
type Client interface {
	Chat(ctx context.Context, req Request) (Response, error)
}

// client là hiện thực HTTP của Client; mọi trạng thái immutable sau khi dựng.
type client struct {
	baseURL    string
	apiKey     string
	timeout    time.Duration
	maxRetries int
	hc         *http.Client
}

// NewClient dựng Client HTTP cho endpoint Chat Completions.
func NewClient(baseURL, apiKey string, timeout time.Duration, maxRetries int) Client {
	return &client{
		baseURL:    baseURL,
		apiKey:     apiKey,
		timeout:    timeout,
		maxRetries: maxRetries,
		hc:         &http.Client{},
	}
}

// chatError phân loại lỗi để quyết định retry: transport luôn retry, HTTP theo
// status, lỗi hình thức response không retry.
type chatError struct {
	err       error
	retryable bool
	after     time.Duration
}

func (e *chatError) Error() string { return e.err.Error() }
func (e *chatError) Unwrap() error { return e.err }

// apiError là lỗi HTTP từ model API; chuỗi lỗi chỉ mang status và phân loại
// ngắn, không bao giờ body do endpoint kiểm soát, không header (đặc biệt
// Authorization) hay API key.
type apiError struct {
	status int
}

func (e *apiError) Error() string {
	return fmt.Sprintf("model API error: status %d (%s)", e.status, classifyStatus(e.status))
}

// classifyStatus rút gọn status thành nhãn ngắn cho chuỗi lỗi.
func classifyStatus(code int) string {
	switch code {
	case http.StatusUnauthorized:
		return "unauthorized"
	case http.StatusForbidden:
		return "forbidden"
	case http.StatusRequestTimeout:
		return "request timeout"
	case http.StatusTooManyRequests:
		return "rate limited"
	}
	if code >= 500 {
		return "server error"
	}
	return "client error"
}

// MaxResponseBytes là trần đọc body response; var để test hạ nhỏ.
var MaxResponseBytes int64 = 64 << 20

// Chat gửi một request Chat Completions, retry theo maxRetries với backoff
// luỹ thừa 1s/2s/4s cố định (không jitter) và tôn trọng Retry-After.
func (c *client) Chat(ctx context.Context, req Request) (Response, error) {
	body, err := json.Marshal(newWireRequest(req))
	if err != nil {
		return Response{}, fmt.Errorf("cannot encode request: %w", err)
	}
	attempts := max(c.maxRetries, 1)
	var lastErr error
	for attempt := 1; attempt <= attempts; attempt++ {
		resp, err := c.attempt(ctx, body)
		if err == nil {
			return resp, nil
		}
		lastErr = err
		var ce *chatError
		if !errors.As(err, &ce) || !ce.retryable || attempt == attempts {
			break
		}
		if err := sleepCtx(ctx, backoffFor(attempt, ce.after)); err != nil {
			return Response{}, err
		}
	}
	return Response{}, lastErr
}

// attempt thực hiện đúng một HTTP request với per-request timeout.
func (c *client) attempt(ctx context.Context, body []byte) (Response, error) {
	reqCtx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	hreq, err := http.NewRequestWithContext(reqCtx, http.MethodPost, c.url(), bytes.NewReader(body))
	if err != nil {
		// URL hỏng là lỗi setup, không retry.
		return Response{}, &chatError{err: err}
	}
	hreq.Header.Set("Authorization", "Bearer "+c.apiKey)
	hreq.Header.Set("Content-Type", "application/json")
	hresp, err := c.hc.Do(hreq)
	if err != nil {
		return Response{}, &chatError{err: err, retryable: true}
	}
	// Đọc body có trần: quá 64 MiB là lỗi protocol, không retry.
	raw, readErr := io.ReadAll(io.LimitReader(hresp.Body, MaxResponseBytes+1))
	_ = hresp.Body.Close()
	if readErr != nil {
		return Response{}, &chatError{err: fmt.Errorf("read response body: %w", readErr)}
	}
	if int64(len(raw)) > MaxResponseBytes {
		return Response{}, &chatError{err: errors.New("model response too large")}
	}
	if hresp.StatusCode < 200 || hresp.StatusCode > 299 {
		return Response{}, &chatError{
			err:       &apiError{status: hresp.StatusCode},
			retryable: retryableStatus(hresp.StatusCode),
			after:     parseRetryAfter(hresp.Header),
		}
	}
	var wr wireResponse
	if err := json.Unmarshal(raw, &wr); err != nil {
		return Response{}, &chatError{err: fmt.Errorf("invalid response body: %w", err)}
	}
	if len(wr.Choices) == 0 {
		return Response{}, &chatError{err: errors.New("empty response from model")}
	}
	return wr.toResponse(), nil
}

// url ghép endpoint: giữ nguyên base nếu đã trọn /chat/completions.
func (c *client) url() string {
	if strings.HasSuffix(c.baseURL, "/chat/completions") {
		return c.baseURL
	}
	return strings.TrimRight(c.baseURL, "/") + "/chat/completions"
}

func retryableStatus(code int) bool {
	switch code {
	case http.StatusTooManyRequests, http.StatusRequestTimeout,
		http.StatusInternalServerError, http.StatusBadGateway,
		http.StatusServiceUnavailable, http.StatusGatewayTimeout, 529:
		return true
	}
	return false
}

// backoffFor lấy max của backoff luỹ thừa (1s, 2s, 4s, ...) và Retry-After.
func backoffFor(attempt int, after time.Duration) time.Duration {
	d := time.Duration(1<<(attempt-1)) * time.Second
	if after > d {
		return after
	}
	return d
}

// parseRetryAfter đọc Retry-After (giây nguyên hoặc http-date) và header phi
// chuẩn Retry-After-Ms; header hỏng bị bỏ qua.
func parseRetryAfter(h http.Header) time.Duration {
	best := time.Duration(0)
	if v := h.Get("Retry-After"); v != "" {
		if secs, err := strconv.Atoi(v); err == nil {
			best = time.Duration(secs) * time.Second
		} else if t, err := http.ParseTime(v); err == nil {
			if d := time.Until(t); d > best {
				best = d
			}
		}
	}
	if v := h.Get("Retry-After-Ms"); v != "" {
		if ms, err := strconv.Atoi(v); err == nil {
			if d := time.Duration(ms) * time.Millisecond; d > best {
				best = d
			}
		}
	}
	if best < 0 {
		return 0
	}
	return best
}

// sleepCtx đợi d nhưng trả lỗi ngay khi ctx bị hủy giữa hai lần retry.
func sleepCtx(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return wrapCtxErr(ctx)
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return wrapCtxErr(ctx)
	case <-t.C:
		return nil
	}
}

// wrapCtxErr bọc lỗi ctx để caller phân biệt lỗi sleep với lỗi HTTP retry.
func wrapCtxErr(ctx context.Context) error {
	return fmt.Errorf("retry interrupted: %w", ctx.Err())
}
