// Suite thuần logic cho Plan: argv tổng hợp không qua parser shell, token
// truyền thẳng để không phụ thuộc quy tắc quoting của shell.
package prgate_test

import (
	"reflect"
	"strings"
	"testing"

	"ecoma.io/tools/agent-hooks/git-guard/internal/ir"
	"ecoma.io/tools/agent-hooks/git-guard/internal/prgate"
)

func plan(t *testing.T, argv []string, thisRepo, ambientRepo string) []prgate.Action {
	t.Helper()
	return prgate.Plan([]ir.SimpleCommand{{Argv: argv}}, thisRepo, ambientRepo)
}

func wantBlock(t *testing.T, argv []string, fragment string) {
	t.Helper()
	actions := plan(t, argv, "ecoma-io/ecoma-io", "")
	if len(actions) != 1 || actions[0].Block == "" || !strings.Contains(actions[0].Block, fragment) {
		t.Fatalf("argv %v: actions = %+v, want one block containing %q", argv, actions, fragment)
	}
}

func wantCheck(t *testing.T, argv []string, want prgate.Request) {
	t.Helper()
	actions := plan(t, argv, "ecoma-io/ecoma-io", "")
	if len(actions) != 1 || actions[0].Block != "" || actions[0].Check == nil {
		t.Fatalf("argv %v: actions = %+v, want one check", argv, actions)
	}
	if !reflect.DeepEqual(*actions[0].Check, want) {
		t.Fatalf("argv %v: request = %+v, want %+v", argv, *actions[0].Check, want)
	}
}

func wantUngated(t *testing.T, argv []string) {
	t.Helper()
	if actions := plan(t, argv, "ecoma-io/ecoma-io", ""); len(actions) != 0 {
		t.Fatalf("argv %v: actions = %+v, want none", argv, actions)
	}
}

func TestGatedCreateShapesRequestTheBodyCheck(t *testing.T) {
	wantCheck(t, []string{"gh", "pr", "create", "--title", "feat: gate", "--body-file", "/tmp/pr-body.md"},
		prgate.Request{File: "/tmp/pr-body.md"})
	wantCheck(t, []string{"gh", "pr", "create", "--body-file=/tmp/pr-body.md"},
		prgate.Request{File: "/tmp/pr-body.md"})
	wantCheck(t, []string{"gh", "pr", "create", "-F", "/tmp/pr-body.md"},
		prgate.Request{File: "/tmp/pr-body.md"})
	wantCheck(t, []string{"gh", "pr", "create", "--body", "Nội dung mô tả merge queue"},
		prgate.Request{Stdin: "Nội dung mô tả merge queue"})
	wantCheck(t, []string{"gh", "pr", "create", "-b=Nội dung"},
		prgate.Request{Stdin: "Nội dung"})
	wantCheck(t, []string{"timeout", "30", "gh", "pr", "create", "--body-file", "/tmp/pr-body.md"},
		prgate.Request{File: "/tmp/pr-body.md"})
	wantCheck(t, []string{"env", "gh", "pr", "create", "--body-file", "/tmp/pr-body.md"},
		prgate.Request{File: "/tmp/pr-body.md"})
	wantCheck(t, []string{"gh", "pr", "edit", "5", "--body", "Nội dung mới"},
		prgate.Request{Stdin: "Nội dung mới"})
}

func TestEmptyInlineBodyStillGoesThroughValidation(t *testing.T) {
	argv := []string{"gh", "pr", "create", "--body", ""}
	actions := plan(t, argv, "ecoma-io/ecoma-io", "")
	if len(actions) != 1 || actions[0].Check == nil || actions[0].Check.Stdin != "" {
		t.Fatalf("actions = %+v, want one empty stdin request", actions)
	}
}

func TestUngovernedGhShapesAreNotGated(t *testing.T) {
	for _, argv := range [][]string{
		{"gh", "pr", "view", "5"},
		{"gh", "pr", "list", "--state", "open"},
		{"gh", "pr", "checks", "5"},
		{"gh", "pr", "merge", "5", "--auto"},
		{"gh", "pr", "comment", "5", "--body", "Nội dung comment"},
		{"gh", "issue", "create", "--body", "Nội dung issue"},
		{"gh", "pr", "edit", "5", "--title", "fix: title only"},
		{"gh", "pr", "create", "--web"},
		{"gh", "pr", "create", "-w"},
		{"gh", "pr"},
		{"git", "commit", "-m", "fix: parser"},
		{"ls", "-la"},
	} {
		wantUngated(t, argv)
	}
}

func TestRepoOverridesOutOfWorkspacePassThrough(t *testing.T) {
	wantUngated(t, []string{"gh", "pr", "create", "-R", "owner/other", "--body-file", "/tmp/x.md"})
	wantUngated(t, []string{"gh", "pr", "create", "--repo", "owner/other", "--body-file", "/tmp/x.md"})
	wantUngated(t, []string{"gh", "pr", "create", "-R", "ECOMA-IO/OTHER", "--body-file", "/tmp/x.md"})
	wantCheck(t, []string{"gh", "pr", "create", "-R", "ecoma-io/ecoma-io", "--body-file", "/tmp/x.md"},
		prgate.Request{File: "/tmp/x.md"})
}

func TestGhRepoAssignmentAndAmbientEnvScoping(t *testing.T) {
	// Gán GH_REPO=owner/other ngay trước lệnh: target khác workspace.
	wantUngated(t, []string{"GH_REPO=owner/other", "gh", "pr", "create", "--body-file", "/tmp/x.md"})
	// GH_REPO trỏ đúng workspace: vẫn gate.
	wantCheck(t, []string{"GH_REPO=ecoma-io/ecoma-io", "gh", "pr", "create", "--body-file", "/tmp/x.md"},
		prgate.Request{File: "/tmp/x.md"})
	// ambientRepo của tiến trình hook khác workspace: lệnh không -R nằm ngoài gate.
	if actions := plan(t, []string{"gh", "pr", "create", "--body-file", "/tmp/x.md"}, "ecoma-io/ecoma-io", "owner/other"); len(actions) != 0 {
		t.Fatalf("actions = %+v, want none", actions)
	}
	// ambientRepo đúng workspace: gate như thường.
	wantCheckPlan(t, []string{"gh", "pr", "create", "--body-file", "/tmp/x.md"},
		"ecoma-io/ecoma-io", "ecoma-io/ecoma-io", prgate.Request{File: "/tmp/x.md"})
}

func wantCheckPlan(t *testing.T, argv []string, thisRepo, ambientRepo string, want prgate.Request) {
	t.Helper()
	actions := plan(t, argv, thisRepo, ambientRepo)
	if len(actions) != 1 || actions[0].Check == nil || !reflect.DeepEqual(*actions[0].Check, want) {
		t.Fatalf("argv %v: actions = %+v, want request %+v", argv, actions, want)
	}
}

func TestForbiddenBodyShapesBlockWithRitual(t *testing.T) {
	wantBlock(t, []string{"gh", "pr", "create"}, "hangs on interactive prompts")
	wantBlock(t, []string{"gh", "pr", "create", "--fill"}, "--fill derives")
	wantBlock(t, []string{"gh", "pr", "create", "--fill-first"}, "--fill derives")
	wantBlock(t, []string{"gh", "pr", "create", "--fill-verbose"}, "--fill derives")
	wantBlock(t, []string{"gh", "pr", "create", "--body-file", "-"}, "cannot inspect")
	wantBlock(t, []string{"gh", "pr", "create", "--body", "x", "--body-file", "y.md"}, "only one")
	wantBlock(t, []string{"gh", "pr", "create", "--body-file"}, "requires a value")
}

func TestTitleFlagValueIsNeverMistakenForABodyFlag(t *testing.T) {
	wantCheck(t, []string{"gh", "pr", "create", "--title", "--body-file fake", "--body-file", "/tmp/pr-body.md"},
		prgate.Request{File: "/tmp/pr-body.md"})
	wantCheck(t, []string{"gh", "pr", "create", "-t", "--body-file later", "--body-file", "/tmp/pr-body.md"},
		prgate.Request{File: "/tmp/pr-body.md"})
}

func TestIndirectGhShapesAreBlockedAsHidden(t *testing.T) {
	wantBlock(t, []string{"xargs", "gh", "pr", "create"}, "hidden behind xargs")
	wantBlock(t, []string{"bash", "-c", "gh pr create --body-file /tmp/x.md"}, "hidden behind bash")
	wantBlock(t, []string{"zsh", "-c", "gh pr edit 5 --body x"}, "hidden behind zsh")
	wantUngated(t, []string{"xargs", "gh", "pr", "view", "5"})
}

func TestNormalizeSlug(t *testing.T) {
	for slug, want := range map[string]string{
		"ecoma-io/ecoma-io": "ecoma-io/ecoma-io",
		"ECOMA-IO/Ecoma-IO": "ecoma-io/ecoma-io",
		"owner/name.git":    "owner/name",
		"  owner/name  ":    "owner/name",
		"owner":             "",
		"owner/name/extra":  "",
		"owner/":            "",
		"":                  "",
	} {
		if got := prgate.NormalizeSlug(slug); got != want {
			t.Fatalf("NormalizeSlug(%q) = %q, want %q", slug, got, want)
		}
	}
}

func TestNormalizeTargetStripsHostForms(t *testing.T) {
	for target, want := range map[string]string{
		"ecoma-io/ecoma-io":                    "ecoma-io/ecoma-io",
		"github.com/ecoma-io/ecoma-io":         "ecoma-io/ecoma-io",
		"github.com/ECOMA-IO/Ecoma-IO.git":     "ecoma-io/ecoma-io",
		"https://github.com/ecoma-io/ecoma-io": "ecoma-io/ecoma-io",
		"git@github.com:ecoma-io/ecoma-io.git": "ecoma-io/ecoma-io",
		"owner/other":                          "owner/other",
		"not-a-slug":                           "",
		"ecoma-io/ecoma-io/extra":              "",
		"":                                     "",
	} {
		if got := prgate.NormalizeTarget(target); got != want {
			t.Fatalf("NormalizeTarget(%q) = %q, want %q", target, got, want)
		}
	}
}

func TestCreateAliasNewIsGatedLikeCreate(t *testing.T) {
	wantCheck(t, []string{"gh", "pr", "new", "--title", "feat: gate", "--body-file", "/tmp/pr-body.md"},
		prgate.Request{File: "/tmp/pr-body.md"})
	wantBlock(t, []string{"gh", "pr", "new"}, "hangs on interactive prompts")
	wantBlock(t, []string{"gh", "pr", "new", "--fill"}, "--fill derives")
}

func TestExplicitFalseBooleanFlagsDoNotChangeTheGate(t *testing.T) {
	wantCheck(t, []string{"gh", "pr", "create", "--body-file", "/tmp/pr-body.md", "--web=false"},
		prgate.Request{File: "/tmp/pr-body.md"})
	wantCheck(t, []string{"gh", "pr", "create", "--body-file", "/tmp/pr-body.md", "-w=false"},
		prgate.Request{File: "/tmp/pr-body.md"})
	wantCheck(t, []string{"gh", "pr", "create", "--body-file", "/tmp/pr-body.md", "--fill=false"},
		prgate.Request{File: "/tmp/pr-body.md"})
}

func TestHelpFlagsAreNeverGated(t *testing.T) {
	wantUngated(t, []string{"gh", "pr", "create", "--help"})
	wantUngated(t, []string{"gh", "pr", "create", "-h"})
	wantUngated(t, []string{"gh", "pr", "new", "--help"})
}

func TestHostQualifiedTargetsResolveAgainstThisWorkspace(t *testing.T) {
	wantCheck(t, []string{"gh", "pr", "create", "-R", "github.com/ecoma-io/ecoma-io", "--body-file", "/tmp/x.md"},
		prgate.Request{File: "/tmp/x.md"})
	wantCheck(t, []string{"gh", "pr", "create", "-R", "git@github.com:ecoma-io/ecoma-io.git", "--body-file", "/tmp/x.md"},
		prgate.Request{File: "/tmp/x.md"})
	wantCheck(t, []string{"gh", "pr", "create", "-R", "https://github.com/ecoma-io/ecoma-io", "--body-file", "/tmp/x.md"},
		prgate.Request{File: "/tmp/x.md"})
	wantUngated(t, []string{"gh", "pr", "create", "-R", "github.com/owner/other", "--body-file", "/tmp/x.md"})
}

func TestUnparseableTargetsFailClosed(t *testing.T) {
	wantBlock(t, []string{"gh", "pr", "create", "-R", "not-a-slug"}, "hangs on interactive prompts")
}

func TestAttachedShorthandValuesAreDecoded(t *testing.T) {
	wantCheck(t, []string{"gh", "pr", "create", "-F/tmp/pr-body.md"},
		prgate.Request{File: "/tmp/pr-body.md"})
	wantCheck(t, []string{"gh", "pr", "create", "-Recoma-io/ecoma-io", "--body-file", "/tmp/x.md"},
		prgate.Request{File: "/tmp/x.md"})
	wantUngated(t, []string{"gh", "pr", "create", "-Rowner/other", "--body-file", "/tmp/x.md"})
	wantCheck(t, []string{"gh", "pr", "create", "-bNội dung mô tả merge queue"},
		prgate.Request{Stdin: "Nội dung mô tả merge queue"})
}

func TestPureStringPrintingIsNotGatedAsHiddenGh(t *testing.T) {
	wantUngated(t, []string{"printf", "%s", "gh pr create --body-file /tmp/x.md"})
	wantUngated(t, []string{"echo", "gh pr create"})
	wantBlock(t, []string{"xargs", "gh", "pr", "create"}, "hidden behind xargs")
}
