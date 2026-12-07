package engine

import "strings"

// classify phân loại kết quả spawn theo tool, giữ nguyên chính sách exit
// code từng tool từ lint-hook trước khi delegate:
//   - formatter: mọi non-zero là StatusFormatterFailed (report-only ở mode
//     lint; chặn ở mode format qua ExitCode).
//   - eslint / golangci-lint / opengrep / language-policy: exit 1 = còn
//     findings (files-failed); non-zero khác là lỗi tool hoặc config
//     (tool-error, không chặn agent; opengrep --strict lỗi config/target →
//     exit 2; language-policy exit 2 = file không đọc được hoặc usage).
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
	case "eslint", "golangci-lint", "opengrep", "language-policy":
		if exit == 1 {
			return StatusFilesFailed
		}
		return StatusToolError
	default:
		return StatusFilesFailed
	}
}
