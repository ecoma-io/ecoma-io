// wire.go định nghĩa hình dạng JSON của protocol Chat Completions: request
// chỉ mang đúng model/messages/tools/tool_choice/max_tokens, không kèm
// temperature hay stream.

package llm

import "ecoma.io/tools/cli/code-review/internal/runmeta"

// wireFunction là phần function của một tool call; arguments luôn là chuỗi
// JSON (null ở response được dung thành chuỗi rỗng vì gateway thật từng
// crash khi nhận null).
type wireFunction struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}

type wireToolCall struct {
	ID       string       `json:"id"`
	Type     string       `json:"type"`
	Function wireFunction `json:"function"`
}

type wireMessage struct {
	Role       string         `json:"role"`
	Content    string         `json:"content"`
	ToolCalls  []wireToolCall `json:"tool_calls,omitempty"`
	ToolCallID string         `json:"tool_call_id,omitempty"`
}

type wireToolFunction struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Parameters  map[string]any `json:"parameters"`
}

type wireTool struct {
	Type     string           `json:"type"`
	Function wireToolFunction `json:"function"`
}

type wireRequest struct {
	Model      string        `json:"model"`
	Messages   []wireMessage `json:"messages"`
	Tools      []wireTool    `json:"tools,omitempty"`
	ToolChoice string        `json:"tool_choice,omitempty"`
	MaxTokens  int           `json:"max_tokens"`
}

type wireChoice struct {
	Message      wireMessage `json:"message"`
	FinishReason string      `json:"finish_reason"`
}

type wireUsage struct {
	PromptTokens     int64 `json:"prompt_tokens"`
	CompletionTokens int64 `json:"completion_tokens"`
}

type wireResponse struct {
	Choices []wireChoice `json:"choices"`
	Usage   wireUsage    `json:"usage"`
}

// newWireRequest chuyển Request sang wire: marshal lại tool_calls của
// assistant nguyên trạng như đã nhận.
func newWireRequest(req Request) wireRequest {
	msgs := make([]wireMessage, len(req.Messages))
	for i, m := range req.Messages {
		msgs[i] = wireMessage{Role: m.Role, Content: m.Content, ToolCallID: m.ToolCallID}
		for _, tc := range m.ToolCalls {
			msgs[i].ToolCalls = append(msgs[i].ToolCalls, wireToolCall{
				ID:       tc.ID,
				Type:     "function",
				Function: wireFunction{Name: tc.Name, Arguments: tc.Arguments},
			})
		}
	}
	wr := wireRequest{Model: req.Model, Messages: msgs, MaxTokens: req.MaxTokens}
	if len(req.Tools) > 0 {
		wr.ToolChoice = "auto"
		for _, t := range req.Tools {
			wr.Tools = append(wr.Tools, wireTool{
				Type:     "function",
				Function: wireToolFunction(t),
			})
		}
	}
	return wr
}

func (w wireResponse) toResponse() Response {
	ch := w.Choices[0]
	resp := Response{
		Content:      ch.Message.Content,
		FinishReason: ch.FinishReason,
		Usage:        runmeta.Usage{PromptTokens: w.Usage.PromptTokens, CompletionTokens: w.Usage.CompletionTokens},
	}
	for _, tc := range ch.Message.ToolCalls {
		resp.ToolCalls = append(resp.ToolCalls, ToolCall{ID: tc.ID, Name: tc.Function.Name, Arguments: tc.Function.Arguments})
	}
	return resp
}
