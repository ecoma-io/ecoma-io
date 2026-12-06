package llm_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"ecoma.io/tools/cli/code-review/internal/llm"
)

// reqLog là bản chụp một request đến fake server (http.Request không giữ
// được sau khi handler trả về).
type reqLog struct {
	Method, Path, Auth, CT, Body string
}

// fakeServer ghi lại mọi request rồi chuyển tiếp cho handler theo số thứ tự.
type fakeServer struct {
	mu      sync.Mutex
	logs    []reqLog
	handler func(n int, w http.ResponseWriter, r *http.Request)
	srv     *httptest.Server
}

func startServer(t *testing.T, h func(n int, w http.ResponseWriter, r *http.Request)) *fakeServer {
	t.Helper()
	fs := &fakeServer{handler: h}
	fs.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		fs.mu.Lock()
		n := len(fs.logs)
		fs.logs = append(fs.logs, reqLog{
			Method: r.Method, Path: r.URL.Path,
			Auth: r.Header.Get("Authorization"), CT: r.Header.Get("Content-Type"),
			Body: string(body),
		})
		fs.mu.Unlock()
		fs.handler(n, w, r)
	}))
	t.Cleanup(fs.srv.Close)
	return fs
}

func (fs *fakeServer) count() int {
	fs.mu.Lock()
	defer fs.mu.Unlock()
	return len(fs.logs)
}

func (fs *fakeServer) log(n int) reqLog {
	fs.mu.Lock()
	defer fs.mu.Unlock()
	return fs.logs[n]
}

// okBody trả content kèm một tool_call có arguments null (bug gateway thật).
const okBody = `{"choices":[{"message":{"role":"assistant","content":"hi",` +
	`"tool_calls":[{"id":"c1","type":"function","function":{"name":"file_read","arguments":null}}]},` +
	`"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":11,"completion_tokens":7}}`

func writeBody(w http.ResponseWriter, status int, body string, hdr map[string]string) {
	for k, v := range hdr {
		w.Header().Set(k, v)
	}
	w.WriteHeader(status)
	_, _ = io.WriteString(w, body)
}

func TestChatRequestShapeAndResponse(t *testing.T) {
	fs := startServer(t, func(_ int, w http.ResponseWriter, _ *http.Request) {
		writeBody(w, http.StatusOK, okBody, nil)
	})
	c := llm.NewClient(fs.srv.URL+"/v1", "secret-key", 5*time.Second, 3)

	resp, err := c.Chat(context.Background(), llm.Request{
		Model:     "m1",
		Messages:  []llm.Message{{Role: "user", Content: "hello"}, {Role: "tool", Content: "result", ToolCallID: "c0"}},
		Tools:     []llm.Tool{{Name: "file_read", Description: "read", Parameters: map[string]any{"type": "object"}}},
		MaxTokens: 123,
	})
	if err != nil {
		t.Fatalf("Chat error: %v", err)
	}
	if resp.Content != "hi" || resp.FinishReason != "tool_calls" {
		t.Fatalf("unexpected response: %+v", resp)
	}
	if len(resp.ToolCalls) != 1 || resp.ToolCalls[0].ID != "c1" ||
		resp.ToolCalls[0].Name != "file_read" || resp.ToolCalls[0].Arguments != "" {
		t.Fatalf("tool calls not parsed, arguments null must become empty string: %+v", resp.ToolCalls)
	}
	if resp.Usage.PromptTokens != 11 || resp.Usage.CompletionTokens != 7 {
		t.Fatalf("usage not parsed: %+v", resp.Usage)
	}

	l := fs.log(0)
	if l.Method != http.MethodPost {
		t.Errorf("method = %q, want POST", l.Method)
	}
	if l.Path != "/v1/chat/completions" {
		t.Errorf("path = %q, want /v1/chat/completions", l.Path)
	}
	if l.Auth != "Bearer secret-key" {
		t.Errorf("authorization = %q", l.Auth)
	}
	if l.CT != "application/json" {
		t.Errorf("content-type = %q", l.CT)
	}
	var body map[string]any
	if err := json.Unmarshal([]byte(l.Body), &body); err != nil {
		t.Fatalf("request body is not JSON: %v", err)
	}
	if body["model"] != "m1" {
		t.Errorf("model = %v", body["model"])
	}
	if body["max_tokens"] != float64(123) {
		t.Errorf("max_tokens = %v", body["max_tokens"])
	}
	if body["tool_choice"] != "auto" {
		t.Errorf("tool_choice = %v, want auto", body["tool_choice"])
	}
	for _, forbidden := range []string{"temperature", "stream"} {
		if _, ok := body[forbidden]; ok {
			t.Errorf("request must not contain %q", forbidden)
		}
	}
	msgs := body["messages"].([]any)
	if len(msgs) != 2 {
		t.Fatalf("messages len = %d", len(msgs))
	}
	if msgs[1].(map[string]any)["tool_call_id"] != "c0" {
		t.Errorf("tool_call_id not sent back: %v", msgs[1])
	}
	tools := body["tools"].([]any)
	fn := tools[0].(map[string]any)
	if fn["type"] != "function" || fn["function"].(map[string]any)["name"] != "file_read" {
		t.Errorf("tools shape wrong: %v", fn)
	}
}

func TestChatURLJoinVariants(t *testing.T) {
	fs := startServer(t, func(_ int, w http.ResponseWriter, _ *http.Request) {
		writeBody(w, http.StatusOK, okBody, nil)
	})
	for _, tc := range []struct{ base, wantPath string }{
		{fs.srv.URL, "/chat/completions"},
		{fs.srv.URL + "/", "/chat/completions"},
		{fs.srv.URL + "/v1", "/v1/chat/completions"},
		{fs.srv.URL + "/v1/", "/v1/chat/completions"},
		{fs.srv.URL + "/v1/chat/completions", "/v1/chat/completions"},
	} {
		c := llm.NewClient(tc.base, "k", 5*time.Second, 1)
		if _, err := c.Chat(context.Background(), llm.Request{Model: "m", Messages: []llm.Message{{Role: "user", Content: "x"}}, MaxTokens: 8}); err != nil {
			t.Fatalf("Chat(%q) error: %v", tc.base, err)
		}
		if got := fs.log(fs.count() - 1).Path; got != tc.wantPath {
			t.Errorf("base %q hit path %q, want %q", tc.base, got, tc.wantPath)
		}
	}
}

func TestChatNoToolsOmitsToolFields(t *testing.T) {
	fs := startServer(t, func(_ int, w http.ResponseWriter, _ *http.Request) {
		writeBody(w, http.StatusOK, okBody, nil)
	})
	c := llm.NewClient(fs.srv.URL, "k", 5*time.Second, 1)
	if _, err := c.Chat(context.Background(), llm.Request{Model: "m", Messages: []llm.Message{{Role: "user", Content: "x"}}, MaxTokens: 8}); err != nil {
		t.Fatalf("Chat error: %v", err)
	}
	var body map[string]any
	if err := json.Unmarshal([]byte(fs.log(0).Body), &body); err != nil {
		t.Fatal(err)
	}
	for _, forbidden := range []string{"tools", "tool_choice", "temperature", "stream"} {
		if _, ok := body[forbidden]; ok {
			t.Errorf("request without tools must omit %q", forbidden)
		}
	}
}

func TestChatUnauthorizedFailsFast(t *testing.T) {
	fs := startServer(t, func(_ int, w http.ResponseWriter, _ *http.Request) {
		writeBody(w, http.StatusUnauthorized, "bad key", nil)
	})
	c := llm.NewClient(fs.srv.URL, "secret-key", 5*time.Second, 3)
	_, err := c.Chat(context.Background(), llm.Request{Model: "m", Messages: []llm.Message{{Role: "user", Content: "x"}}, MaxTokens: 8})
	if err == nil {
		t.Fatal("want error for 401")
	}
	if !strings.Contains(err.Error(), "status 401") {
		t.Errorf("error = %q, want status 401", err)
	}
	if strings.Contains(err.Error(), "secret-key") {
		t.Error("error must never leak the API key")
	}
	// F5: body do endpoint kiểm soát không được vào chuỗi lỗi.
	if strings.Contains(err.Error(), "bad key") {
		t.Error("error must not embed response body text")
	}
	if n := fs.count(); n != 1 {
		t.Errorf("got %d requests, want 1 (no retry on 401)", n)
	}
}

func TestChatRetryOn429ThenSuccess(t *testing.T) {
	fs := startServer(t, func(n int, w http.ResponseWriter, _ *http.Request) {
		if n == 0 {
			writeBody(w, http.StatusTooManyRequests, "slow down", map[string]string{"Retry-After": "0"})
			return
		}
		writeBody(w, http.StatusOK, okBody, nil)
	})
	c := llm.NewClient(fs.srv.URL, "k", 5*time.Second, 3)
	resp, err := c.Chat(context.Background(), llm.Request{Model: "m", Messages: []llm.Message{{Role: "user", Content: "x"}}, MaxTokens: 8})
	if err != nil {
		t.Fatalf("Chat error: %v", err)
	}
	if resp.Content != "hi" {
		t.Fatalf("resp = %+v", resp)
	}
	if n := fs.count(); n != 2 {
		t.Errorf("got %d requests, want 2", n)
	}
}

func TestChatRetryOn500ThenSuccess(t *testing.T) {
	fs := startServer(t, func(n int, w http.ResponseWriter, _ *http.Request) {
		if n == 0 {
			writeBody(w, http.StatusInternalServerError, "boom", nil)
			return
		}
		writeBody(w, http.StatusOK, okBody, nil)
	})
	c := llm.NewClient(fs.srv.URL, "k", 5*time.Second, 3)
	if _, err := c.Chat(context.Background(), llm.Request{Model: "m", Messages: []llm.Message{{Role: "user", Content: "x"}}, MaxTokens: 8}); err != nil {
		t.Fatalf("Chat error: %v", err)
	}
	if n := fs.count(); n != 2 {
		t.Errorf("got %d requests, want 2", n)
	}
}

func TestChatRetryAfterMsHonored(t *testing.T) {
	fs := startServer(t, func(n int, w http.ResponseWriter, _ *http.Request) {
		if n == 0 {
			writeBody(w, http.StatusTooManyRequests, "slow down", map[string]string{"Retry-After-Ms": "1100"})
			return
		}
		writeBody(w, http.StatusOK, okBody, nil)
	})
	c := llm.NewClient(fs.srv.URL, "k", 5*time.Second, 2)
	if _, err := c.Chat(context.Background(), llm.Request{Model: "m", Messages: []llm.Message{{Role: "user", Content: "x"}}, MaxTokens: 8}); err != nil {
		t.Fatalf("Chat error: %v", err)
	}
	if n := fs.count(); n != 2 {
		t.Errorf("got %d requests, want 2", n)
	}
}

func TestChatRetriesExhausted(t *testing.T) {
	fs := startServer(t, func(_ int, w http.ResponseWriter, _ *http.Request) {
		writeBody(w, http.StatusServiceUnavailable, "SECRET-INTERNAL-DETAILS-12345", nil)
	})
	c := llm.NewClient(fs.srv.URL, "k", 5*time.Second, 2)
	_, err := c.Chat(context.Background(), llm.Request{Model: "m", Messages: []llm.Message{{Role: "user", Content: "x"}}, MaxTokens: 8})
	if err == nil || !strings.Contains(err.Error(), "status 503") {
		t.Fatalf("error = %v, want status 503", err)
	}
	// F5: không body, chỉ status + phân loại.
	if strings.Contains(err.Error(), "SECRET-INTERNAL-DETAILS-12345") {
		t.Error("error must not embed response body text")
	}
	if n := fs.count(); n != 2 {
		t.Errorf("got %d requests, want 2 (maxRetries exhausted)", n)
	}
}

func TestChatOversizedResponseError(t *testing.T) {
	// F1: body vượt trần đọc phải lỗi "model response too large", không retry.
	old := llm.MaxResponseBytes
	llm.MaxResponseBytes = 512
	defer func() { llm.MaxResponseBytes = old }()
	fs := startServer(t, func(_ int, w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, strings.Repeat("a", 2048))
	})
	c := llm.NewClient(fs.srv.URL, "k", 5*time.Second, 3)
	_, err := c.Chat(context.Background(), llm.Request{Model: "m", Messages: []llm.Message{{Role: "user", Content: "x"}}, MaxTokens: 8})
	if err == nil || err.Error() != "model response too large" {
		t.Fatalf("error = %v, want model response too large", err)
	}
	if n := fs.count(); n != 1 {
		t.Errorf("got %d requests, want 1 (protocol errors do not retry)", n)
	}
}

func TestChatContextCancelledAborts(t *testing.T) {
	fs := startServer(t, func(_ int, w http.ResponseWriter, _ *http.Request) {
		writeBody(w, http.StatusOK, okBody, nil)
	})
	c := llm.NewClient(fs.srv.URL, "k", 5*time.Second, 3)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := c.Chat(ctx, llm.Request{Model: "m", Messages: []llm.Message{{Role: "user", Content: "x"}}, MaxTokens: 8})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("error = %v, want context.Canceled", err)
	}
	if n := fs.count(); n > 1 {
		t.Errorf("got %d requests after cancel, want <= 1", n)
	}
}

func TestChatEmptyChoicesError(t *testing.T) {
	fs := startServer(t, func(_ int, w http.ResponseWriter, _ *http.Request) {
		writeBody(w, http.StatusOK, `{"choices":[]}`, nil)
	})
	c := llm.NewClient(fs.srv.URL, "k", 5*time.Second, 3)
	_, err := c.Chat(context.Background(), llm.Request{Model: "m", Messages: []llm.Message{{Role: "user", Content: "x"}}, MaxTokens: 8})
	if err == nil || err.Error() != "empty response from model" {
		t.Fatalf("error = %v, want empty response from model", err)
	}
	if n := fs.count(); n != 1 {
		t.Errorf("got %d requests, want 1 (protocol errors do not retry)", n)
	}
}

func TestChatToolCallsRoundTrip(t *testing.T) {
	// Assistant message mang tool_calls phải được marshal lại nguyên trạng.
	fs := startServer(t, func(_ int, w http.ResponseWriter, _ *http.Request) {
		writeBody(w, http.StatusOK, okBody, nil)
	})
	c := llm.NewClient(fs.srv.URL, "k", 5*time.Second, 1)
	_, err := c.Chat(context.Background(), llm.Request{
		Model: "m",
		Messages: []llm.Message{{Role: "assistant", Content: "", ToolCalls: []llm.ToolCall{
			{ID: "t9", Name: "code_comment", Arguments: `{"comments":[]}`},
		}}},
		MaxTokens: 8,
	})
	if err != nil {
		t.Fatalf("Chat error: %v", err)
	}
	var body struct {
		Messages []struct {
			Role      string `json:"role"`
			Content   string `json:"content"`
			ToolCalls []struct {
				ID       string `json:"id"`
				Type     string `json:"type"`
				Function struct {
					Name      string `json:"name"`
					Arguments string `json:"arguments"`
				} `json:"function"`
			} `json:"tool_calls"`
		} `json:"messages"`
	}
	if err := json.Unmarshal([]byte(fs.log(0).Body), &body); err != nil {
		t.Fatal(err)
	}
	tc := body.Messages[0].ToolCalls[0]
	if tc.ID != "t9" || tc.Type != "function" || tc.Function.Name != "code_comment" ||
		tc.Function.Arguments != `{"comments":[]}` {
		t.Errorf("tool_calls not marshaled back verbatim: %+v", tc)
	}
}
