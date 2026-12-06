package llm_test

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"ecoma.io/tools/cli/code-review/internal/llm"
)

// TestChatContextCancelledMidFlightAborts khoá hành vi SIGINT ở mức đơn vị:
// context bị huỷ KHI response đang chờ (server chưa trả) phải làm Chat trả
// về ngay với context.Canceled, không đợi hết response cũng như per-request
// timeout. Test hiện tại TestChatContextCancelledAborts chỉ huỷ TRƯỚC khi
// gọi Chat, nên đường này trước giờ chưa có phủ.
func TestChatContextCancelledMidFlightAborts(t *testing.T) {
	fs := startServer(t, func(_ int, w http.ResponseWriter, _ *http.Request) {
		// Giữ response treo giữa đường; per-request timeout 30s dài hơn
		// ngưỡng abort nên chỉ ctx huỷ mới có thể giải phóng Chat.
		time.Sleep(3 * time.Second)
		writeBody(w, http.StatusOK, okBody, nil)
	})
	c := llm.NewClient(fs.srv.URL, "k", 30*time.Second, 3)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	done := make(chan error, 1)
	t0 := time.Now()
	go func() {
		_, err := c.Chat(ctx, llm.Request{Model: "m", Messages: []llm.Message{{Role: "user", Content: "x"}}, MaxTokens: 8})
		done <- err
	}()
	time.Sleep(200 * time.Millisecond)
	cancel()

	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("error = %v, want context.Canceled", err)
		}
		if d := time.Since(t0); d > 2*time.Second {
			t.Fatalf("Chat took %v to return after mid-flight cancel, want < 2s", d)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("Chat did not return within 10s of mid-flight context cancel")
	}
}
