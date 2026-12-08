// Package cli cung cấp entry point dòng lệnh của dbmigrate: build artifact
// schema, lint lifecycle, plan migration, migrate forward-only và status.
package cli

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"ecoma.io/tools/cli/db-migrator/internal/lifecycle"
	"ecoma.io/tools/cli/db-migrator/internal/migration"
	"ecoma.io/tools/cli/db-migrator/internal/release"
	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

const (
	defaultDBPath        = ".dbmigrate/state.json"
	defaultMigrations    = "./migrations"
	defaultGitHubAPI     = "https://api.github.com/"
	defaultGitHubBin     = "gh"
	slugPatternHint      = "^[a-z0-9][a-z0-9-]*$"
	failOnPatternHint    = "<seq>:<op-index>"
	artifactFileName     = "schema.json"
	artifactChecksumName = "schema.sha256"
)

type usageError struct{ msg string }

func (e usageError) Error() string { return e.msg }

func printfw(w io.Writer, format string, a ...any) {
	_, _ = fmt.Fprintf(w, format, a...)
}

func printlinew(w io.Writer, a ...any) {
	_, _ = fmt.Fprintln(w, a...)
}

type commonOpts struct {
	dbPath     string
	migrations string
}

func (o *commonOpts) register(fs *flag.FlagSet) {
	fs.StringVar(&o.dbPath, "db", defaultDBPath, "database state file path")
	fs.StringVar(&o.migrations, "migrations", defaultMigrations, "migrations directory")
}

type baselineOpts struct {
	baseDir          string
	baseRelease      string
	noBaseline       bool
	repo             string
	adapter          string
	githubAPIBase    string
	candidateVersion string
}

func (o *baselineOpts) register(fs *flag.FlagSet) {
	fs.StringVar(&o.baseDir, "base", "", "baseline schema artifact directory (contains schema.json + schema.sha256)")
	fs.StringVar(&o.baseRelease, "base-release", "", "explicit baseline release tag, e.g. v1.2.3")
	fs.BoolVar(&o.noBaseline, "no-baseline", false, "skip the baseline gate (plan enforces empty history for this)")
	fs.StringVar(&o.repo, "repo", "", "GitHub repository as owner/name (required for release-based baselines)")
	fs.StringVar(&o.adapter, "adapter", "rest", "GitHub adapter: rest or gh")
	fs.StringVar(&o.githubAPIBase, "github-api-base", defaultGitHubAPI, "GitHub REST API base URL")
	fs.StringVar(&o.candidateVersion, "candidate-version", "", "candidate version for automatic baseline selection, e.g. v1.3.0 (selects the greatest stable release below it)")
}

func (o *baselineOpts) chosen() int {
	n := 0
	if o.baseDir != "" {
		n++
	}
	if o.baseRelease != "" {
		n++
	}
	if o.noBaseline {
		n++
	}
	return n
}

func (o *baselineOpts) resolve(ctx context.Context) (*schema.Schema, error) {
	if o.adapter != "rest" && o.adapter != "gh" {
		return nil, usageError{msg: fmt.Sprintf("unknown adapter %q (want rest or gh)", o.adapter)}
	}
	if o.candidateVersion != "" {
		if _, err := release.ParseVersion(o.candidateVersion); err != nil {
			return nil, usageError{msg: "--candidate-version must be a valid SemVer tag: " + err.Error()}
		}
		if o.chosen() > 0 {
			return nil, usageError{msg: "--candidate-version applies to automatic baseline selection and cannot be combined with --base, --base-release or --no-baseline"}
		}
	}
	switch o.chosen() {
	case 1:
	case 0:
		if o.repo == "" {
			return nil, usageError{msg: "exactly one of --base, --base-release or --no-baseline is required, or pass --repo for automatic baseline selection"}
		}
		return o.fetchBaseline(ctx, release.ResolveOptions{CandidateVersion: o.candidateVersion})
	default:
		return nil, usageError{msg: "exactly one of --base, --base-release or --no-baseline is required"}
	}
	switch {
	case o.baseDir != "":
		s, err := schema.ReadArtifacts(o.baseDir)
		if err != nil {
			return nil, fmt.Errorf("read baseline artifacts: %w", err)
		}
		return &s, nil
	case o.baseRelease != "":
		if o.repo == "" {
			return nil, usageError{msg: "--repo owner/name is required with --base-release"}
		}
		return o.fetchBaseline(ctx, release.ResolveOptions{ExplicitTag: o.baseRelease})
	default:
		return nil, nil
	}
}

func (o *baselineOpts) fetchBaseline(ctx context.Context, opts release.ResolveOptions) (*schema.Schema, error) {
	store, err := o.newStore()
	if err != nil {
		return nil, err
	}
	s, _, err := release.FetchBaselineSystem(ctx, store, opts)
	if err != nil {
		return nil, fmt.Errorf("resolve baseline release: %w", err)
	}
	return &s, nil
}

func (o *baselineOpts) newStore() (release.Store, error) {
	switch o.adapter {
	case "rest":
		return release.NewRESTStore(o.githubAPIBase, o.repo, os.Getenv("GITHUB_TOKEN"), nil), nil
	case "gh":
		return release.NewGHStore(defaultGitHubBin, 0), nil
	default:
		return nil, usageError{msg: fmt.Sprintf("unknown adapter %q (want rest or gh)", o.adapter)}
	}
}

func validSlug(s string) bool {
	if len(s) == 0 {
		return true
	}
	for i, r := range s {
		if (r < 'a' || r > 'z') && (r < '0' || r > '9') && r != '-' {
			return false
		}
		if i == 0 && r == '-' {
			return false
		}
	}
	return true
}

func newFlagSet(name string, stderr io.Writer) *flag.FlagSet {
	fs := flag.NewFlagSet(name, flag.ContinueOnError)
	fs.SetOutput(stderr)
	return fs
}

func loadCandidate(path string) (schema.Schema, error) {
	// #nosec G304 -- Why: đường dẫn candidate schema là flag --schema do
	// caller cung cấp, đọc đúng path đó là chức năng của CLI; Safety: file chỉ
	// được parse JSON, không được thực thi; Scope: đúng một lời gọi ReadFile.
	raw, err := os.ReadFile(path)
	if err != nil {
		return schema.Schema{}, fmt.Errorf("read candidate schema: %w", err)
	}
	s, err := schema.Parse(raw)
	if err != nil {
		return schema.Schema{}, fmt.Errorf("candidate schema %s: %w", path, err)
	}
	return s, nil
}

func printFindings(out io.Writer, findings []lifecycle.Finding) {
	for _, f := range findings {
		printfw(out, "%s %s %s: %s\n", strings.ToUpper(string(f.Severity)), f.Rule, f.Object, f.Message)
	}
}

func exitCodeForFindings(out io.Writer, findings []lifecycle.Finding, allowBreaking bool) int {
	if len(findings) == 0 {
		printlinew(out, "no lifecycle findings")
		return 0
	}
	if allowBreaking {
		blocking, warnings := lifecycle.AllowBreaking(findings)
		printFindings(out, warnings)
		if len(warnings) > 0 {
			printfw(out, "%d breaking finding(s) downgraded by --allow-breaking; decompose into lifecycle stages before the next release\n", len(warnings))
		}
		if len(blocking) == 0 {
			return 0
		}
		printFindings(out, blocking)
		return 1
	}
	printFindings(out, findings)
	for _, f := range findings {
		if f.Severity == lifecycle.SeverityBreaking {
			printlinew(out, "re-run with --allow-breaking to downgrade breaking findings, or decompose the change into lifecycle stages")
			break
		}
	}
	return 1
}

func usageExit(err error) int {
	if _, ok := errors.AsType[usageError](err); ok {
		return 2
	}
	return 1
}

func runBuild(stdout, stderr io.Writer, args []string) int {
	fs := newFlagSet("build", stderr)
	schemaPath := fs.String("schema", "", "candidate schema JSON file")
	outDir := fs.String("out", ".", "output directory for schema.json and schema.sha256")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if *schemaPath == "" {
		printlinew(stderr, "build: --schema is required")
		return 2
	}
	cand, err := loadCandidate(*schemaPath)
	if err != nil {
		printfw(stderr, "build: %v\n", err)
		return 1
	}
	sum, err := schema.WriteArtifacts(cand, *outDir)
	if err != nil {
		printfw(stderr, "build: %v\n", err)
		return 1
	}
	printfw(stdout, "wrote %s\nwrote %s\nchecksum %s\n", filepath.Join(*outDir, artifactFileName), filepath.Join(*outDir, artifactChecksumName), sum)
	return 0
}

func runLint(stdout, stderr io.Writer, args []string) int {
	fs := newFlagSet("lint", stderr)
	schemaPath := fs.String("schema", "", "candidate schema JSON file")
	var base baselineOpts
	base.register(fs)
	allowBreaking := fs.Bool("allow-breaking", false, "downgrade breaking findings to warnings; violations always fail")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if *schemaPath == "" {
		printlinew(stderr, "lint: --schema is required")
		return 2
	}
	ctx := context.Background()
	baseSchema, err := base.resolve(ctx)
	if err != nil {
		printfw(stderr, "lint: %v\n", err)
		return usageExit(err)
	}
	cand, err := loadCandidate(*schemaPath)
	if err != nil {
		printfw(stderr, "lint: %v\n", err)
		return 1
	}
	if baseSchema == nil {
		printlinew(stdout, "baseline gate skipped (--no-baseline)")
		return 0
	}
	findings := lifecycle.Lint(*baseSchema, cand)
	return exitCodeForFindings(stdout, findings, *allowBreaking)
}

func runPlan(stdout, stderr io.Writer, args []string) int {
	fs := newFlagSet("plan", stderr)
	var common commonOpts
	var base baselineOpts
	common.register(fs)
	base.register(fs)
	schemaPath := fs.String("schema", "", "candidate schema JSON file")
	slug := fs.String("slug", "", "migration slug (default derived from the first operation)")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if *schemaPath == "" {
		printlinew(stderr, "plan: --schema is required")
		return 2
	}
	if !validSlug(*slug) {
		printfw(stderr, "plan: --slug must match %s\n", slugPatternHint)
		return 2
	}
	ctx := context.Background()
	baseSchema, err := base.resolve(ctx)
	if err != nil {
		printfw(stderr, "plan: %v\n", err)
		return usageExit(err)
	}
	cand, err := loadCandidate(*schemaPath)
	if err != nil {
		printfw(stderr, "plan: %v\n", err)
		return 1
	}
	db, err := migration.OpenFileDB(common.dbPath)
	if err != nil {
		printfw(stderr, "plan: %v\n", err)
		return 1
	}
	result, err := migration.Plan(ctx, db, migration.PlanInput{Dir: common.migrations, Candidate: cand, Base: baseSchema, Slug: *slug})
	if err != nil {
		if len(result.Findings) > 0 {
			printFindings(stdout, result.Findings)
		}
		printfw(stderr, "plan: %v\n", err)
		return 1
	}
	if !result.Created {
		printlinew(stdout, "no schema difference; no migration planned")
		return 0
	}
	printfw(stdout, "planned %s_%s (%d ops)\n", result.Migration.ID, result.Migration.Slug, len(result.Migration.Ops))
	return 0
}

func parseFailOn(v string) (migration.FailOn, error) {
	parts := strings.Split(v, ":")
	if len(parts) != 2 {
		return migration.FailOn{}, usageError{msg: "--fail-on must match " + failOnPatternHint}
	}
	seq, err := strconv.Atoi(parts[0])
	if err != nil || seq <= 0 || seq > 9999 {
		return migration.FailOn{}, usageError{msg: "--fail-on sequence must be 1..9999 in " + failOnPatternHint}
	}
	idx, err := strconv.Atoi(parts[1])
	if err != nil || idx < 1 {
		return migration.FailOn{}, usageError{msg: "--fail-on op index must be >= 1 in " + failOnPatternHint}
	}
	return migration.FailOn{MigrationID: fmt.Sprintf("%04d", seq), OpIndex: idx}, nil
}

func parseAckSeq(v string) (string, error) {
	n, err := strconv.Atoi(v)
	if err != nil || n <= 0 || n > 9999 {
		return "", usageError{msg: "--acknowledge-partial must be a migration sequence 1..9999"}
	}
	return fmt.Sprintf("%04d", n), nil
}

func runMigrate(stdout, stderr io.Writer, args []string) int {
	fs := newFlagSet("migrate", stderr)
	var common commonOpts
	common.register(fs)
	failOnFlag := fs.String("fail-on", "", "inject a deterministic failure once <op-index> ops have executed in "+failOnPatternHint)
	ackFlag := fs.String("acknowledge-partial", "", "acknowledge the partial migration with this sequence and retire its file")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if *ackFlag != "" && *failOnFlag != "" {
		printlinew(stderr, "migrate: --acknowledge-partial and --fail-on are mutually exclusive")
		return 2
	}
	ctx := context.Background()
	db, err := migration.OpenFileDB(common.dbPath)
	if err != nil {
		printfw(stderr, "migrate: %v\n", err)
		return 1
	}
	ex := &migration.Executor{DB: db}
	if *ackFlag != "" {
		return runAcknowledge(ctx, stdout, stderr, ex, common.migrations, *ackFlag)
	}
	var failOn *migration.FailOn
	if *failOnFlag != "" {
		fo, err := parseFailOn(*failOnFlag)
		if err != nil {
			printfw(stderr, "migrate: %v\n", err)
			return usageExit(err)
		}
		failOn = &fo
	}
	applied, err := ex.Migrate(ctx, common.migrations, failOn)
	for _, id := range applied {
		printfw(stdout, "applied %s\n", id)
	}
	if err != nil {
		printfw(stderr, "migrate: %v\n", err)
		return 1
	}
	if len(applied) == 0 {
		printlinew(stdout, "no pending migration")
	}
	return 0
}

func runAcknowledge(ctx context.Context, stdout, stderr io.Writer, ex *migration.Executor, mdir, ackFlag string) int {
	wantID, err := parseAckSeq(ackFlag)
	if err != nil {
		printfw(stderr, "migrate: %v\n", err)
		return 2
	}
	p, err := ex.DB.Partial(ctx)
	if err != nil {
		printfw(stderr, "migrate: %v\n", err)
		return 1
	}
	if p == nil {
		printlinew(stderr, "migrate: no partial execution recorded; nothing to acknowledge")
		return 1
	}
	if p.MigrationID != wantID {
		printfw(stderr, "migrate: partial state belongs to migration %s, not %s\n", p.MigrationID, wantID)
		return 1
	}
	id, err := ex.AcknowledgePartial(ctx, mdir)
	if err != nil {
		printfw(stderr, "migrate: %v\n", err)
		return 1
	}
	printlinew(stdout, fmt.Sprintf("acknowledged partial migration %s; the migration file was retired and can be re-planned", id))
	return 0
}

func runStatus(stdout, stderr io.Writer, args []string) int {
	fs := newFlagSet("status", stderr)
	var common commonOpts
	common.register(fs)
	if err := fs.Parse(args); err != nil {
		return 2
	}
	ctx := context.Background()
	db, err := migration.OpenFileDB(common.dbPath)
	if err != nil {
		printfw(stderr, "status: %v\n", err)
		return 1
	}
	rep, err := (&migration.Executor{DB: db}).Status(ctx, common.migrations)
	if err != nil {
		printfw(stderr, "status: %v\n", err)
		return 1
	}
	for _, e := range rep.Entries {
		printfw(stdout, "%s_%s %s\n", e.ID, e.Slug, e.State)
	}
	for _, a := range rep.Anomalies {
		printfw(stdout, "anomaly: %s\n", a)
	}
	if !rep.Clean() {
		return 1
	}
	printlinew(stdout, "clean")
	return 0
}

// Run thực thi CLI dbmigrate và trả về exit code: 0 thành công, 1 lỗi runtime,
// 2 lỗi usage.
func Run(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		printlinew(stderr, "usage: dbmigrate <build|lint|plan|migrate|status> [flags]")
		return 2
	}
	cmd, rest := args[0], args[1:]
	switch cmd {
	case "build":
		return runBuild(stdout, stderr, rest)
	case "lint":
		return runLint(stdout, stderr, rest)
	case "plan":
		return runPlan(stdout, stderr, rest)
	case "migrate":
		return runMigrate(stdout, stderr, rest)
	case "status":
		return runStatus(stdout, stderr, rest)
	default:
		printfw(stderr, "dbmigrate: unknown command %q\n", cmd)
		return 2
	}
}
