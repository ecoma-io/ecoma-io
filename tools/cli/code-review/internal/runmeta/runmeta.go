// Package runmeta giữ các type thống kê dùng chung của một lần chạy
// review. Nó là package lá (không dependency nội) để llm, agent và
// report cùng tham chiếu mà không tạo chu trình import.
package runmeta

// Usage tổng hợp token đã tiêu tốn trong cả lần chạy.
type Usage struct {
	PromptTokens, CompletionTokens int64
}

// GroupStat thống kê review của một nhóm file. Failed ghi nhận nhóm
// review thất bại.
type GroupStat struct {
	Files    []string
	Rounds   int
	Findings int
	Failed   bool
}
