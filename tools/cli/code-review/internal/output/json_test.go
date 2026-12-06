package output_test

import (
	"encoding/json"
	"strings"
	"testing"
)

// TestJSONRenderEmptyArraysNotNull kiểm tra mảng rỗng in [] chứ không phải
// null khi không có finding, warning và group.
func TestJSONRenderEmptyArraysNotNull(t *testing.T) {
	got := renderToString(t, "json", emptyResult())
	var doc map[string]any
	if err := json.Unmarshal([]byte(got), &doc); err != nil {
		t.Fatalf("decode JSON output: %v", err)
	}
	for _, key := range []string{"findings", "warnings", "groups"} {
		v, ok := doc[key].([]any)
		if !ok || len(v) != 0 {
			t.Errorf("JSON field %q = %#v, want []", key, doc[key])
		}
	}
}

// TestJSONRenderStableFieldOrder đảm bảo thứ tự field snake_case cố định
// (không phụ thuộc bản build); snapshot test đã so sánh toàn bộ văn bản.
func TestJSONRenderStableFieldOrder(t *testing.T) {
	got := renderToString(t, "json", fullResult())
	if strings.Index(got, `"groups":`) < strings.Index(got, `"tool_calls":`) {
		t.Errorf("field order changed — groups before tool_calls:\n%s", got)
	}
}
