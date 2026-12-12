// Command devtools: định tuyến file vào class theo toolchain.yaml và chạy
// pipeline format/lint tương ứng, cài pinned toolchain binary, sync JSON
// Schema, đồng bộ cấu hình agent, cài shim git hook, chạy job hook qua
// subcommand githook, theo dõi CI và adjudicate review findings của PR.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"ecoma.io/tools/cli/devtools/internal/agentconfig"
	"ecoma.io/tools/cli/devtools/internal/ciwatch"
	"ecoma.io/tools/cli/devtools/internal/commitcheck"
	"ecoma.io/tools/cli/devtools/internal/engine"
	"ecoma.io/tools/cli/devtools/internal/githook"
	"ecoma.io/tools/cli/devtools/internal/gitrun"
	"ecoma.io/tools/cli/devtools/internal/manifest"
	"ecoma.io/tools/cli/devtools/internal/ownership"
	"ecoma.io/tools/cli/devtools/internal/prfindings"
	"ecoma.io/tools/cli/devtools/internal/schemas"
	"ecoma.io/tools/cli/devtools/internal/signing"
	"ecoma.io/tools/cli/devtools/internal/toolchain"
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
	case "install":
		return runInstall(args[1:])
	case "sign-check":
		return runSignCheck(args[1:])
	case "commit-check":
		return runCommitCheck(args[1:])
	case "githook":
		return runGithook(args[1:])
	case "check":
		return runCheck(args[1:])
	case "list":
		return runList(args[1:])
	case "which":
		return runWhich(args[1:])
	case "ci-watch":
		return ciwatch.RunWatchCommand(args[1:])
	case "pr-findings":
		return prfindings.RunReviewCommand(args[1:])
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
	if code, done := parseFlags(fs, args); done {
		return code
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
	if code, done := parseFlags(fs, args); done {
		return code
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
		// Job format của hook vẫn chạy khi {staged_files} rỗng: đầu vào trống là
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
	out, err := gitrun.Run(context.Background(), root, "ls-files", "-z", "--cached", "--others", "--exclude-standard")
	if err != nil {
		return nil, fmt.Errorf("list workspace files: %w", err)
	}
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

// parseFlags parse cờ của một subcommand; help tường minh (-h/--help) thoát 0
// theo quy ước CLI, lỗi parse còn lại là usage error exit 2.
func parseFlags(fs *flag.FlagSet, args []string) (int, bool) {
	err := fs.Parse(args)
	switch {
	case err == nil:
		return 0, false
	case errors.Is(err, flag.ErrHelp):
		return 0, true
	default:
		return usageError(err.Error()), true
	}
}

func usageError(message string) int {
	_, _ = fmt.Fprintf(os.Stderr, "devtools: %s\n", message)
	writeUsage(os.Stderr)
	return 2
}

func logf(format string, args ...any) {
	_, _ = fmt.Printf(format+"\n", args...)
}

func writeUsage(w *os.File) {
	_, _ = fmt.Fprint(w, `usage:
  devtools format --write|--check [--all] [--root DIR] [--result text|json] [files...]
  devtools lint --fix|--check [--project PROJECT] [--root DIR] [--result text|json] [files...]
  devtools install [--root DIR] [tools...]
  devtools sign-check <config|head|push|pr> [--base REF] [--head REF] [--root DIR]
  devtools commit-check <staged|pr> [--title TITLE] [--message FILE]
                        [--base REF] [--head REF] [--root DIR]
  devtools githook <hook> [--root DIR]
  devtools check [--root DIR] [tools...]
  devtools list [--json] [--root DIR]
  devtools which [--root DIR] <tool>
  devtools ci-watch [--once] <pr|run> [--run] [--pr] [--repo OWNER/NAME]
                    [--interval S] [--timeout S] [--no-checks-grace S]
  devtools pr-findings <pr> [--repo OWNER/NAME]
`)
}

// signCheckGates liệt kê gate commit signing của runSignCheck: config
// (pre-commit — cấu hình ký đủ), head (post-commit — HEAD có chữ ký), push
// (pre-push — mọi commit chưa lên remote có chữ ký), pr (CI — mọi commit của
// pull request có chữ ký). Gate fail exit 1; lỗi git cũng là gate fail vì
// gate phải fail closed.
var signCheckGates = []string{"config", "head", "push", "pr"}

// commitCheckGates liệt kê gate commit-message của runCommitCheck: staged
// (commit-msg — message vừa soạn phải conventional và staged diff phải thuộc
// đúng một Nx project khớp scope; merge commit được miễn kiểm project), pr
// (CI — aggregate commit type/breaking và chính sách một project của cả PR
// phải phản chiếu trong PR title). Gate fail exit 1; lỗi git cũng là gate
// fail vì gate phải fail closed.
var commitCheckGates = []string{"staged", "pr"}

// splitGate tách gate khỏi args bất kể vị trí: `pr --base X` và `--base X pr`
// đều hợp lệ — flag.Parse dừng ở positional đầu nên cờ viết sau gate cần gate
// được rút ra trước.
func splitGate(args []string, gates []string) (string, []string, bool) {
	for i, arg := range args {
		if slices.Contains(gates, arg) {
			return arg, slices.Delete(slices.Clone(args), i, i+1), true
		}
	}
	return "", args, false
}

func runSignCheck(args []string) int {
	gate, flagArgs, found := splitGate(args, signCheckGates)
	if !found {
		if slices.Contains(args, "-h") || slices.Contains(args, "--help") {
			writeUsage(os.Stdout)
			return 0
		}
		return usageError("exactly one gate is required: config, head, push or pr")
	}
	fs := flag.NewFlagSet("sign-check", flag.ContinueOnError)
	root := fs.String("root", ".", "workspace root")
	base := fs.String("base", "origin/main", "pr gate: base ref (exclusive)")
	head := fs.String("head", "HEAD", "pr gate: head ref (inclusive)")
	if code, done := parseFlags(fs, flagArgs); done {
		return code
	}
	if len(fs.Args()) > 0 {
		return usageError(fmt.Sprintf("unexpected argument %q (only one gate is accepted)", fs.Args()[0]))
	}
	workspaceRoot, err := filepath.Abs(*root)
	if err != nil {
		return usageError(err.Error())
	}
	var (
		checked  int
		problems []string
	)
	switch gate {
	case "config":
		problems = signing.CheckSigningConfig(signing.DefaultConfigReader(workspaceRoot))
		if len(problems) == 0 {
			logf("Commit signing check passed: signing config is complete.")
			return 0
		}
	case "head":
		checked, problems = signing.CheckHeadCommitSignature(context.Background(), workspaceRoot)
	case "push":
		checked, problems = signing.CheckPushedCommitSignatures(context.Background(), workspaceRoot)
	case "pr":
		checked, problems = signing.CheckPullRequestCommitSignatures(context.Background(), workspaceRoot, *base, *head)
	default:
		return usageError(fmt.Sprintf("unknown gate %q (config, head, push, pr)", gate))
	}
	if len(problems) > 0 {
		_, _ = fmt.Fprintln(os.Stderr, "Commit signing check failed:")
		for _, problem := range problems {
			_, _ = fmt.Fprintln(os.Stderr, problem)
		}
		return 1
	}
	// "0" là thông tin có giá trị: phân biệt "không có gì để kiểm" với "đã
	// kiểm và không thấy vấn đề".
	switch {
	case checked == 0:
		logf("Commit signing check passed: nothing to check.")
	case gate == "pr":
		logf("Commit signing check passed: %d pull request commit(s) are signed.", checked)
	default:
		logf("Commit signing check passed: %d unpushed commit(s) are signed.", checked)
	}
	return 0
}

// runCommitCheck chạy gate commit-message: staged đọc message file git truyền
// cho hook commit-msg, pr kiểm aggregate commit của pull request đối chiếu
// PR title. Lỗi git/filesystem cũng thoát 1 — gate phải fail closed.
func runCommitCheck(args []string) int {
	gate, flagArgs, found := splitGate(args, commitCheckGates)
	if !found {
		if slices.Contains(args, "-h") || slices.Contains(args, "--help") {
			writeUsage(os.Stdout)
			return 0
		}
		return usageError("exactly one gate is required: staged or pr")
	}
	fs := flag.NewFlagSet("commit-check", flag.ContinueOnError)
	root := fs.String("root", ".", "workspace root")
	title := fs.String("title", "", "pr gate: pull request title")
	message := fs.String("message", "", "staged gate: commit message file passed by git")
	base := fs.String("base", "origin/main", "pr gate: base ref (exclusive)")
	head := fs.String("head", "HEAD", "pr gate: head ref (inclusive)")
	if code, done := parseFlags(fs, flagArgs); done {
		return code
	}
	if len(fs.Args()) > 0 {
		return usageError(fmt.Sprintf("unexpected argument %q (only one gate is accepted)", fs.Args()[0]))
	}
	workspaceRoot, err := filepath.Abs(*root)
	if err != nil {
		return usageError(err.Error())
	}
	var problems []string
	switch gate {
	case "staged":
		if *message == "" {
			return usageError("--message is required for the staged gate")
		}
		problems, err = commitcheck.CheckStaged(context.Background(), workspaceRoot, *message)
	case "pr":
		if *title == "" {
			return usageError("--title is required for the pr gate")
		}
		problems, err = commitcheck.CheckPullRequest(context.Background(), workspaceRoot, *title, *base, *head)
	default:
		return usageError(fmt.Sprintf("unknown gate %q (staged, pr)", gate))
	}
	if err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "Commit message check failed: %v\n", err)
		return 1
	}
	if len(problems) > 0 {
		_, _ = fmt.Fprintln(os.Stderr, "Commit message check failed:")
		for _, problem := range problems {
			_, _ = fmt.Fprintln(os.Stderr, problem)
		}
		return 1
	}
	logf("Commit message check passed: %s gate found no problem.", gate)
	return 0
}

// runGithook chạy job của một git hook khai báo trong manifest; shim trong
// thư mục hooks gọi lại lệnh này với đúng tham số git truyền thêm (commit-msg
// nhận đường dẫn file message làm tham số vị trí đầu).
func runGithook(args []string) int {
	if len(args) == 1 && (args[0] == "-h" || args[0] == "--help") {
		writeUsage(os.Stdout)
		return 0
	}
	if len(args) == 0 || strings.HasPrefix(args[0], "-") {
		return usageError("a hook name defined in toolchain.yaml githooks is required")
	}
	hook := args[0]
	fs := flag.NewFlagSet("githook", flag.ContinueOnError)
	root := fs.String("root", ".", "workspace root")
	if code, done := parseFlags(fs, args[1:]); done {
		return code
	}
	workspaceRoot, err := filepath.Abs(*root)
	if err != nil {
		return usageError(err.Error())
	}
	m, err := manifest.Load(workspaceRoot)
	if err != nil {
		return usageError(err.Error())
	}
	def, ok := m.GitHooks[hook]
	if !ok {
		return usageError(fmt.Sprintf("unknown hook %q (defined: %s)", hook, strings.Join(slices.Sorted(maps.Keys(m.GitHooks)), ", ")))
	}
	return githook.Run(context.Background(), def, workspaceRoot, hook, fs.Args())
}

// installOutcome là kết cục một nhánh install: detail để in trong dòng tóm
// tắt, err để tổng hợp exit code.
type installOutcome struct {
	detail string
	err    error
}

// installStep là một nhánh song song của install.
type installStep struct {
	label string
	fn    func() installOutcome
}

// runInstall chuẩn bị repository: năm nhánh chạy song song — cài toolchain
// (download song song per-tool, multiparts + retry), sync schema, sync agent
// config, cài shim git hook theo bảng githooks của manifest, chạy các target
// `prepare` của workspace qua nx (nuxt prepare sinh `.nuxt/` cho typecheck).
// Agent config và git hook chỉ có ý nghĩa ở môi trường dev nên bị bỏ qua khi
// CI env bật; schema sync và nx prepare vẫn chạy ở CI vì `.schemas/` bị
// gitignore và typecheck phụ thuộc artifact prepare (lỗi mạng → exit 1, đúng
// ý thiết kế).
func runInstall(args []string) int {
	fs := flag.NewFlagSet("install", flag.ContinueOnError)
	root := fs.String("root", ".", "workspace root")
	if code, done := parseFlags(fs, args); done {
		return code
	}
	workspaceRoot, err := filepath.Abs(*root)
	if err != nil {
		return usageError(err.Error())
	}
	m, err := manifest.Load(workspaceRoot)
	if err != nil {
		return usageError(err.Error())
	}
	dirs := toolchain.ResolveDirs(workspaceRoot)
	ci := ciEnabled()
	names := fs.Args()

	steps := []installStep{
		{
			label: "toolchain",
			fn: func() installOutcome {
				installed, downloadErrs := toolchain.InstallAll(context.Background(), m, dirs, names, func(name string, result toolchain.InstallResult, err error) {
					if err != nil {
						logf("[devtools] %s: failed: %v", name, err)
						return
					}
					logf("[devtools] %s: %s", name, result)
				})
				if len(downloadErrs) > 0 {
					return installOutcome{err: errors.Join(downloadErrs...)}
				}
				return installOutcome{detail: fmt.Sprintf("%d tools", len(installed))}
			},
		},
		{
			label: "schemas",
			fn: func() installOutcome {
				return syncSchemasStep(context.Background(), m, workspaceRoot, ci)
			},
		},
		{
			label: "agent config",
			fn: func() installOutcome {
				if ci {
					return installOutcome{detail: "skipped (CI)"}
				}
				if err := agentconfig.Sync(workspaceRoot); err != nil {
					return installOutcome{err: err}
				}
				return installOutcome{detail: "skills + agents synced"}
			},
		},
		{
			label: "git hooks",
			fn: func() installOutcome {
				if ci {
					return installOutcome{detail: "skipped (CI)"}
				}
				installed, err := githook.Install(context.Background(), m, workspaceRoot)
				if err != nil {
					return installOutcome{err: err}
				}
				return installOutcome{detail: fmt.Sprintf("%d hooks installed", installed)}
			},
		},
		{
			label: "nx prepare",
			fn: func() installOutcome {
				return runNxPrepare(workspaceRoot)
			},
		},
	}

	start := time.Now()
	logf("[devtools] installing (root %s, %d parallel steps)...", workspaceRoot, len(steps))
	outcomes := runParallelSteps(steps)
	failed := 0
	for i, step := range steps {
		outcome := outcomes[i]
		if outcome.err != nil {
			failed++
			logf("[devtools] ✘ %s: %v", step.label, outcome.err)
			continue
		}
		logf("[devtools] ✔ %s (%s)", step.label, outcome.detail)
	}
	if failed > 0 {
		logf("[devtools] install failed after %.1fs", time.Since(start).Seconds())
		return 1
	}
	logf("[devtools] install completed in %.1fs", time.Since(start).Seconds())
	return 0
}

// prepareBudget là ngân sách một lần chạy nx prepare (nuxt prepare lần đầu
// trên workspace lạnh có thể mất vài phút).
const prepareBudget = 10 * time.Minute

// runNxPrepare chạy nhánh nx prepare: spawn trực tiếp binary nx của
// node_modules với Dir = workspace root, tương đương `pnpm exec nx run-many
// -t prepare --parallel=6` của script prepare cũ nhưng song song với các
// nhánh install khác. Nhánh bỏ qua khi node_modules chưa có — devtools
// install có thể được chạy trực tiếp trước pnpm install trên clone mới.
func runNxPrepare(workspaceRoot string) installOutcome {
	nxBin := filepath.Join(workspaceRoot, "node_modules", ".bin", "nx")
	if _, err := os.Stat(nxBin); err != nil {
		return installOutcome{detail: "skipped (nx not installed)"}
	}
	ctx, cancel := context.WithTimeout(context.Background(), prepareBudget)
	defer cancel()
	// #nosec G204 -- Why: nxBin ghép từ workspace root do cờ --root của
	// devtools chọn, argv còn lại là hằng số của CLI. Safety: exec trực tiếp
	// không qua shell, ngân sách thời gian giới hạn process treo. Scope: một
	// spawn duy nhất của nhánh nx prepare.
	cmd := exec.CommandContext(ctx, nxBin, "run-many", "-t", "prepare", "--parallel=6")
	cmd.Dir = workspaceRoot
	if out, err := cmd.CombinedOutput(); err != nil {
		return installOutcome{err: fmt.Errorf("nx prepare: %s: %w", strings.TrimSpace(string(out)), err)}
	}
	return installOutcome{detail: "prepare targets ran"}
}

// ciEnabled nhận diện môi trường CI: các CI provider lớn đặt "true"; chữ
// "false"/"0" là opt-out tường minh của developer cục bộ, chỉ env rỗng mới
// tính là không-CI.
func ciEnabled() bool {
	switch ci := os.Getenv("CI"); ci {
	case "", "false", "0":
		return false
	default:
		return true
	}
}

// syncSchemasStep chạy nhánh schema sync; CI bật Revalidate (mọi lần chạy đều
// hỏi server), cục bộ áp fresh-TTL bỏ qua mạng trên entry còn tươi. Entry
// stale (mạng lỗi và không có bản cache nào) là lỗi để CI exit khác 0 — file
// .schemas cũ vẫn được giữ nguyên cho lint offline.
func syncSchemasStep(ctx context.Context, m *manifest.Manifest, workspaceRoot string, ci bool) installOutcome {
	result, err := schemas.Sync(ctx, m, workspaceRoot, schemas.Options{Revalidate: ci})
	if err != nil {
		return installOutcome{err: err}
	}
	var stale []string
	for _, entry := range result.Entries {
		if entry.Status == schemas.Stale {
			stale = append(stale, entry.File)
		}
	}
	if len(stale) > 0 {
		return installOutcome{err: fmt.Errorf("network failed for %d schema(s): %s", len(stale), strings.Join(stale, ", "))}
	}
	detail := fmt.Sprintf("%d schemas", len(result.Entries))
	if len(result.Pruned) > 0 {
		detail += fmt.Sprintf(", %d pruned", len(result.Pruned))
	}
	if result.PruneSkipped {
		detail += ", prune skipped for stale entries"
	}
	return installOutcome{detail: detail}
}

// runParallelSteps chạy mọi step song song; trả outcome theo vị trí step.
func runParallelSteps(steps []installStep) []installOutcome {
	var (
		wg       sync.WaitGroup
		outcomes = make([]installOutcome, len(steps))
	)
	for i, step := range steps {
		wg.Add(1)
		go func(i int, step installStep) {
			defer wg.Done()
			outcomes[i] = step.fn()
		}(i, step)
	}
	wg.Wait()
	return outcomes
}

// runCheck verify trạng thái cài của tool installable; exit 1 khi có tool
// chưa healthy — CI và hook dùng lệnh này làm gate.
func runCheck(args []string) int {
	fs := flag.NewFlagSet("check", flag.ContinueOnError)
	root := fs.String("root", ".", "workspace root")
	if code, done := parseFlags(fs, args); done {
		return code
	}
	m, dirs, code := loadManifestAndDirs(*root)
	if code != 0 {
		return code
	}
	statuses, err := toolchain.CheckAll(m, dirs, fs.Args())
	if err != nil {
		return usageError(err.Error())
	}
	healthy := 0
	for _, status := range statuses {
		if status.Installed {
			healthy++
			logf("✔ %s %s", status.Name, status.Version)
			continue
		}
		logf("✘ %s %s: %s", status.Name, status.Version, *status.Problem)
	}
	if healthy < len(statuses) {
		logf("%d/%d tools healthy; run `devtools install` to fix", healthy, len(statuses))
		return 1
	}
	return 0
}

// listEntry là một dòng của list.
type listEntry struct {
	Name      string `json:"name"`
	Version   string `json:"version,omitempty"`
	Kind      string `json:"kind"`
	Source    string `json:"source,omitempty"`
	Installed bool   `json:"installed"`
	Problem   string `json:"problem,omitempty"`
}

// runList liệt kê tool trong manifest: installable kèm trạng thái cài, tool
// còn lại theo nguồn (pnpm, PATH). --json cho consumer.
func runList(args []string) int {
	fs := flag.NewFlagSet("list", flag.ContinueOnError)
	root := fs.String("root", ".", "workspace root")
	jsonOut := fs.Bool("json", false, "print JSON")
	if code, done := parseFlags(fs, args); done {
		return code
	}
	m, dirs, code := loadManifestAndDirs(*root)
	if code != 0 {
		return code
	}
	names := slices.Sorted(maps.Keys(m.Tools))
	entries := make([]listEntry, 0, len(names))
	for _, name := range names {
		tool := m.Tools[name]
		entry := listEntry{Name: name, Version: tool.Version, Kind: "managed"}
		switch {
		case !tool.Installable():
			entry.Kind = "path"
			if tool.PathTool {
				entry.Kind = "path-tool"
			}
			entry.Source = tool.Path
		case tool.IsVenv():
			entry.Source = tool.Package
		default:
			entry.Source = tool.Repository
		}
		if tool.Installable() {
			status := toolchain.Check(m, dirs, name)
			entry.Installed = status.Installed
			if status.Problem != nil {
				entry.Problem = *status.Problem
			}
		} else {
			entry.Installed = true
		}
		entries = append(entries, entry)
	}
	if *jsonOut {
		encoder := json.NewEncoder(os.Stdout)
		if err := encoder.Encode(entries); err != nil {
			return usageError(err.Error())
		}
		return 0
	}
	for _, entry := range entries {
		line := fmt.Sprintf("%-16s %-10s %-9s %s", entry.Name, entry.Version, entry.Kind, entry.Source)
		if !entry.Installed {
			line += fmt.Sprintf(" (not installed: %s)", entry.Problem)
		}
		logf("%s", line)
	}
	return 0
}

// runWhich in đường dẫn binary trong cache của một tool installable; không
// fallback PATH — tool ngoài devtools không phải đối tượng của lệnh này.
func runWhich(args []string) int {
	fs := flag.NewFlagSet("which", flag.ContinueOnError)
	root := fs.String("root", ".", "workspace root")
	if code, done := parseFlags(fs, args); done {
		return code
	}
	if len(fs.Args()) != 1 {
		return usageError("exactly one tool name is required")
	}
	m, dirs, code := loadManifestAndDirs(*root)
	if code != 0 {
		return code
	}
	path, err := toolchain.Which(m, dirs, fs.Args()[0])
	if err != nil {
		return usageError(err.Error())
	}
	logf("%s", path)
	return 0
}

func loadManifestAndDirs(root string) (*manifest.Manifest, toolchain.Dirs, int) {
	workspaceRoot, err := filepath.Abs(root)
	if err != nil {
		return nil, toolchain.Dirs{}, usageError(err.Error())
	}
	m, err := manifest.Load(workspaceRoot)
	if err != nil {
		return nil, toolchain.Dirs{}, usageError(err.Error())
	}
	return m, toolchain.ResolveDirs(workspaceRoot), 0
}
