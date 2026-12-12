package commitcheck

import (
	"strings"
	"testing"
)

func TestParseHeaderReadsTypeScopeBreakingAndSubject(t *testing.T) {
	parsed, ok := ParseHeader("feat(console-site, home-site)!: subject line")
	if !ok {
		t.Fatal("header must parse")
	}
	if parsed.Type != "feat" || !parsed.Breaking || parsed.Subject != "subject line" {
		t.Fatalf("parsed = %+v", parsed)
	}
	if strings.Join(parsed.Scopes, "|") != "console-site|home-site" {
		t.Fatalf("scopes = %v", parsed.Scopes)
	}
}

func TestParseHeaderRejectsUnknownTypeEmptyScopeTokenAndMissingSubject(t *testing.T) {
	cases := []string{
		"ship(x): subject",
		"feat(a,,b): subject",
		"feat(x):",
		"feat x",
	}
	for _, header := range cases {
		if _, ok := ParseHeader(header); ok {
			t.Fatalf("header %q must not parse", header)
		}
	}
}

func TestParseHeaderAcceptsScopelessHeader(t *testing.T) {
	parsed, ok := ParseHeader("chore: release housekeeping")
	if !ok {
		t.Fatal("scopeless header must parse")
	}
	if parsed.Scopes != nil {
		t.Fatalf("scopes = %v, want nil", parsed.Scopes)
	}
}

func TestMessageReportsBreakingFooters(t *testing.T) {
	footer := "feat: subject\n\nBREAKING CHANGE: the flag is gone"
	if !MessageReportsBreaking(footer) {
		t.Fatal("BREAKING CHANGE footer must be detected")
	}

	dashed := "feat: subject\n\nBREAKING-CHANGE: the flag is gone"
	if !MessageReportsBreaking(dashed) {
		t.Fatal("BREAKING-CHANGE footer must be detected")
	}

	mention := "feat: subject\n\nsee BREAKING CHANGE notes elsewhere"
	if MessageReportsBreaking(mention) {
		t.Fatal("a mere mention must not count as a footer")
	}
}

func TestAggregateCommitsPicksHighestBumpLevel(t *testing.T) {
	parsed := func(messageType string, breaking bool) Parsed {
		return Parsed{Type: messageType, Breaking: breaking}
	}

	agg := AggregateCommits([]Parsed{parsed("fix", false), parsed("feat", false), parsed("perf", false)})
	if agg.Highest != "feat" || agg.Breaking {
		t.Fatalf("aggregate = %+v, want feat without breaking", agg)
	}

	agg = AggregateCommits([]Parsed{parsed("perf", false), parsed("fix", false)})
	if agg.Highest != "fix" {
		t.Fatalf("aggregate = %+v, want fix", agg)
	}

	agg = AggregateCommits([]Parsed{parsed("chore", false), parsed("docs", false)})
	if agg.Highest != "" {
		t.Fatalf("aggregate = %+v, want no bump type", agg)
	}

	agg = AggregateCommits([]Parsed{parsed("fix", true)})
	if !agg.Breaking || agg.Highest != "fix" {
		t.Fatalf("aggregate = %+v, want breaking fix", agg)
	}
}

func TestCheckTitleRequiresMatchingBreakingMarkAndType(t *testing.T) {
	agg := Aggregate{Breaking: true, Highest: "feat"}

	if problems := CheckTitle("fix(scope): subject", agg); len(problems) != 2 {
		t.Fatalf("problems = %v, want breaking mark and type mismatch", problems)
	}

	if problems := CheckTitle("feat(scope)!: subject", agg); len(problems) != 0 {
		t.Fatalf("problems = %v, want none", problems)
	}
}

func TestCheckTitleRejectsFalseBreakingClaim(t *testing.T) {
	agg := AggregateCommits([]Parsed{{Type: "fix"}})

	problems := CheckTitle("fix(scope)!: subject", agg)
	if len(problems) != 1 || !strings.Contains(problems[0], "claims breaking changes") {
		t.Fatalf("problems = %v, want a false-breaking finding", problems)
	}
}

func TestCheckTitleLeavesTypeFreeWithoutBumpCommits(t *testing.T) {
	agg := AggregateCommits([]Parsed{{Type: "chore"}, {Type: "docs"}})

	if problems := CheckTitle("docs: subject", agg); len(problems) != 0 {
		t.Fatalf("problems = %v, want none", problems)
	}
}

func TestCheckTitleRejectsNonConventionalTitle(t *testing.T) {
	problems := CheckTitle("updated some things", Aggregate{})
	if len(problems) != 1 || !strings.Contains(problems[0], "Conventional Commits") {
		t.Fatalf("problems = %v, want a format finding", problems)
	}
}

func TestSingleProjectProblemsAcceptsTheMatchingSingleScope(t *testing.T) {
	if problems := SingleProjectProblems("the commit", []string{"console-site"}, []string{"console-site"}, true); len(problems) != 0 {
		t.Fatalf("problems = %v, want none", problems)
	}

	if problems := SingleProjectProblems("the commit", []string{"deps"}, []string{"workspace"}, true); len(problems) != 0 {
		t.Fatalf("problems = %v, want none for the deps alias", problems)
	}

	if problems := SingleProjectProblems("the commit", nil, nil, false); len(problems) != 0 {
		t.Fatalf("problems = %v, want none without files", problems)
	}
}

func TestSingleProjectProblemsRejectsWrongMissingAndMultiTokenScope(t *testing.T) {
	problems := SingleProjectProblems("the commit", []string{"workspace"}, []string{"console-site"}, true)
	if len(problems) != 1 || !strings.Contains(problems[0], "must use scope `console-site`") {
		t.Fatalf("problems = %v, want a wrong-scope finding", problems)
	}

	problems = SingleProjectProblems("the commit", nil, []string{"console-site"}, true)
	if len(problems) != 1 || !strings.Contains(problems[0], "exactly one project scope") {
		t.Fatalf("problems = %v, want a missing-scope finding", problems)
	}

	problems = SingleProjectProblems("the commit", []string{"console-site", "workspace"}, []string{"console-site"}, true)
	if len(problems) != 1 || !strings.Contains(problems[0], "exactly one project scope") {
		t.Fatalf("problems = %v, want a multi-token finding", problems)
	}
}

func TestSingleProjectProblemsRejectsMultipleProjects(t *testing.T) {
	problems := SingleProjectProblems("the pull request", []string{"console-site"}, []string{"console-site", "workspace"}, true)
	if len(problems) != 1 || !strings.Contains(problems[0], "exactly one Nx project") || !strings.Contains(problems[0], "console-site, workspace") {
		t.Fatalf("problems = %v, want a multi-project finding", problems)
	}
}

func TestSingleProjectProblemsAllowsWorkspaceAndDepsWithoutRelevantProjects(t *testing.T) {
	if problems := SingleProjectProblems("the commit", []string{"workspace"}, nil, true); len(problems) != 0 {
		t.Fatalf("problems = %v, want none", problems)
	}

	if problems := SingleProjectProblems("the commit", []string{"deps"}, nil, true); len(problems) != 0 {
		t.Fatalf("problems = %v, want none for deps", problems)
	}

	problems := SingleProjectProblems("the commit", []string{"console-site"}, nil, true)
	if len(problems) != 1 || !strings.Contains(problems[0], "`deps` or `workspace`") {
		t.Fatalf("problems = %v, want a carve-out-only finding", problems)
	}
}
