// git-guard là hook PreToolUse của agent (Claude Code, OpenCode) chặn lệnh
// git mutation không tuân thủ chính sách.
//
// Đọc payload JSON từ stdin, lấy `tool_input.command`, parse bằng
// mvdan.cc/sh và đánh giá policy. Exit code: 0 = cho phép; 2 = chặn (stderr
// mang lý do). Payload JSON hỏng hoặc rỗng coi như không có gì để kiểm tra
// và bị chặn fail-closed.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"

	"ecoma.io/tools/agent-hooks/git-guard/internal/guard"
)

func main() {
	payload := readPayload(os.Stdin)
	decision := guard.Evaluate(payload, func(message string) {
		fmt.Fprintln(os.Stderr, message)
	})

	if decision.Action == guard.Block {
		fmt.Fprintln(os.Stderr, decision.Reason)
		os.Exit(2)
	}
}

// readPayload đọc payload JSON từ stdin; JSON hỏng hoặc rỗng coi như payload
// trống (guard sẽ chặn fail-closed).
func readPayload(reader io.Reader) guard.Payload {
	text, err := io.ReadAll(reader)
	if err != nil {
		return guard.Payload{}
	}

	var payload guard.Payload
	if err := json.Unmarshal(text, &payload); err != nil {
		return guard.Payload{}
	}
	return payload
}
