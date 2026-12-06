// Command devtools định tuyến file vào class theo lint-format.json và chạy
// pipeline format/lint tương ứng, thay bảng glob khai báo tay trong từng
// consumer (lefthook, lint-hook, nx-plugin-lint).
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"

	"ecoma.io/tools/cli/devtools/internal/engine"
	"ecoma.io/tools/cli/devtools/internal/manifest"
	"ecoma.io/tools/cli/devtools/internal/ownership"
)

func main() {
	os.Exit(run(os.Args[1:]))
}

func run(args []string) int {
	if len(args) == 0 {
		return usageError("missing subcommand")
	}
	switch args[0] {
	case "format":
		return runFormat(args[1:])
	case "lint":
		return runLint(args[1:])
	case "--help", "-h":
		writeUsage(os.Stdout)
		return 0
	default:
		return usageError(fmt.Sprintf("unknown subcommand %q", args[0]))
	}
}

func runFormat(args []string) int {
	fs := flag.NewFlagSet("format", flag.ContinueOnError)
	write := fs.Bool("write", false, "format files in place")
	check := fs.Bool("check", false, "verify formatting without writing")
	all := fs.Bool("all", false, "operate on all workspace files from git")
	root := fs.String("root", ".", "workspace root")
	resultFmt := fs.String("result", "text", "output format: text|json")
	if err := fs.Parse(args); err != nil {
		return usageError(err.Error())
	}
	if *write == *check {
		return usageError("exactly one of --write or --check is required")
	}
	mode := engine.ModeFormatCheck
	if *write {
		mode = engine.ModeFormatWrite
	}
	files, code := collectFiles(*root, *all, fs.Args())
	if code != 0 {
		return code
	}
	return executePipeline(mode, *root, files, *resultFmt)
}

func runLint(args []string) int {
	fs := flag.NewFlagSet("lint", flag.ContinueOnError)
	fix := fs.Bool("fix", false, "auto-fix findings where the tool supports it")
	check := fs.Bool("check", false, "verify findings without writing")
	project := fs.String("project", "", "lint every file owned by this Nx project root instead of positional files")
	root := fs.String("root", ".", "workspace root")
	resultFmt := fs.String("result", "text", "output format: text|json")
	if err := fs.Parse(args); err != nil {
		return usageError(err.Error())
	}
	if *fix == *check {
		return usageError("exactly one of --fix or --check is required")
	}
	if *project != "" && len(fs.Args()) > 0 {
		return usageError("pass either --project or file arguments, not both")
	}
	mode := engine.ModeLintCheck
	if *fix {
		mode = engine.ModeLintFix
	}
	files, code := collectLintFiles(*root, *project, fs.Args())
	if code != 0 {
		return code
	}
	return executePipeline(mode, *root, files, *resultFmt)
}

// collectLintFiles lấy file list cho pipeline lint: theo --project (quy ước
// sở hữu file của workspace) hoặc positional. Project không tồn tại là lỗi
// thay vì no-op im lặng — target Nx gọi nhầm tên phải hỏng rõ ràng.
func collectLintFiles(root, project string, positional []string) ([]string, int) {
	if project == "" {
		return collectFiles(root, false, positional)
	}
	all, err := gitFiles(root)
	if err != nil {
		return nil, usageError(err.Error())
	}
	attr := ownership.Attribute(all)
	if !slices.Contains(attr.Known(), project) {
		return nil, usageError(fmt.Sprintf("unknown project %q (no project.json there)", project))
	}
	return attr.FilesByRoot[project], 0
}

// collectFiles lấy danh sách file từ positional args hoặc --all (git
// ls-files: tracked + untracked chưa ignore — cùng tập file với format gate
// của hook pre-push).
func collectFiles(root string, all bool, positional []string) ([]string, int) {
	if all {
		files, err := gitFiles(root)
		if err != nil {
			return nil, usageError(err.Error())
		}
		return files, 0
	}
	if len(positional) == 0 {
		// Lefthook vẫn chạy job khi {staged_files} rỗng: đầu vào trống là
		// no-op thoát 0, không phải lỗi.
		return nil, 0
	}
	return positional, 0
}

func gitFiles(root string) ([]string, error) {
	out, err := gitLsFiles(root)
	if err != nil {
		return nil, err
	}
	var files []string
	for _, f := range out {
		// File đã xóa trong worktree nhưng chưa stage vẫn được ls-files liệt kê
		// (index cũ); bỏ thay vì để formatter/linter lstat lỗi.
		if f == "" {
			continue
		}
		if info, err := os.Stat(filepath.Join(root, filepath.FromSlash(f))); err != nil || info.IsDir() {
			continue
		}
		files = append(files, f)
	}
	return files, nil
}

// gitLsFiles trả danh sách file từ git ls-files -z (tracked + untracked chưa
// ignore), chạy trong root; -z để tên file an toàn với mọi ký tự.
func gitLsFiles(root string) ([]string, error) {
	cmd := exec.CommandContext(context.Background(), "git", "ls-files", "-z", "--cached", "--others", "--exclude-standard")
	cmd.Dir = root
	var buf bytes.Buffer
	cmd.Stdout = &buf
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("git ls-files: %w", err)
	}
	out := buf.String()
	out = strings.TrimSuffix(out, "\x00")
	if out == "" {
		return nil, nil
	}
	return strings.Split(out, "\x00"), nil
}

func executePipeline(mode engine.Mode, root string, files []string, resultFmt string) int {
	manifestData, err := manifest.Load(root)
	if err != nil {
		return usageError(err.Error())
	}
	result, err := engine.Execute(manifestData, mode, root, files, os.Environ(), engine.DefaultSpawn)
	if err != nil {
		return usageError(err.Error())
	}

	switch resultFmt {
	case "json":
		encoder := json.NewEncoder(os.Stdout)
		if err := encoder.Encode(result); err != nil {
			return usageError(err.Error())
		}
	default:
		writeText(os.Stderr, result)
	}
	return result.ExitCode(mode)
}

func writeText(fs *os.File, result *engine.Result) {
	for _, run := range result.Runs {
		if run.Status == engine.StatusOK {
			continue
		}
		_, _ = fmt.Fprintf(fs, "[devtools] %s (%s) %s exit=%d:\n%s\n",
			run.Tool, run.Class, run.Status, run.Exit, run.Output)
	}
}

func usageError(message string) int {
	_, _ = fmt.Fprintf(os.Stderr, "devtools: %s\n", message)
	writeUsage(os.Stderr)
	return 2
}

func writeUsage(w *os.File) {
	_, _ = fmt.Fprint(w, `usage:
  devtools format --write|--check [--all] [--root DIR] [--result text|json] [files...]
  devtools lint --fix|--check [--project PROJECT] [--root DIR] [--result text|json] [files...]
`)
}
