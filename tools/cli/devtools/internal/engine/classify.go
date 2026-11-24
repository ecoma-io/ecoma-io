package engine

import "strings"

// classify phân loại kết quả spawn theo tool, giữ nguyên chính sách exit
// code từng tool từ agent-hooks trước khi delegate:
//   - formatter: mọi non-zero là StatusFormatterFailed (report-only ở mode
//     lint; chặn ở mode format qua ExitCode).
//   - eslint / golangci-lint: exit 1 = còn findings (files-failed); non-zero
//     khác là lỗi tool crash (tool-error, không chặn agent).
//   - còn lại (sqlfluff, hadolint, zizmor exit 12/14, jactionlint, cargo
//     clippy không phân biệt được lỗi lint vs toolchain): mọi non-zero là
//     files-failed.
func classify(tool string, formatter, listOutput bool, exit int, stdout string) Status {
	if exit == 0 {
		if listOutput && strings.TrimSpace(stdout) != "" {
			return StatusFilesFailed
		}
		return StatusOK
	}
	if formatter {
		return StatusFormatterFailed
	}
	switch tool {
	case "eslint", "golangci-lint":
		if exit == 1 {
			return StatusFilesFailed
		}
		return StatusToolError
	default:
		return StatusFilesFailed
	}
}
