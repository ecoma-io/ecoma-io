package release

import (
	"strings"
	"testing"
)

func TestParseVersion(t *testing.T) {
	v, err := ParseVersion("v1.2.3")
	if err != nil || v.Major != 1 || v.Minor != 2 || v.Patch != 3 || v.Prerelease {
		t.Fatalf("v1.2.3: %+v %v", v, err)
	}
	v, err = ParseVersion("0.10.1")
	if err != nil || v.Major != 0 || v.Minor != 10 || v.Patch != 1 {
		t.Fatalf("0.10.1: %+v %v", v, err)
	}
	v, err = ParseVersion("v2.0.0-rc.1")
	if err != nil || !v.Prerelease || v.IsStable() {
		t.Fatalf("prerelease tag: %+v %v", v, err)
	}
	for _, bad := range []string{"", "latest", "v1", "1.2", "v1.2.x", "release-1", "v1.2.3.4"} {
		if _, err := ParseVersion(bad); err == nil {
			t.Errorf("ParseVersion(%q): want error", bad)
		}
	}
	if _, err := ParseVersion("v99999999999999999999.1.2"); err == nil || !strings.Contains(err.Error(), "unparsable") {
		t.Errorf("version component overflow must be reported: %v", err)
	}
}

func TestVersionCompare(t *testing.T) {
	a, _ := ParseVersion("v1.2.3")
	b, _ := ParseVersion("v1.10.0")
	c, _ := ParseVersion("1.2.3")
	if !a.LessThan(b) {
		t.Fatal("1.2.3 must be below 1.10.0")
	}
	if a.Compare(c) != 0 {
		t.Fatal("v-prefix must not affect comparison")
	}
	if b.LessThan(a) || a.LessThan(c) {
		t.Fatal("comparison is wrong")
	}
}

func rel(tag string, draft, pre bool) Release {
	return Release{Tag: tag, Draft: draft, Prerelease: pre}
}

func TestResolveBaselineSelectionRules(t *testing.T) {
	releases := []Release{
		rel("v1.0.0", false, false),
		rel("v1.1.0", false, false),
		rel("v1.2.0-rc.1", false, true),
		rel("v1.2.0", true, false),
		rel("v2.0.0", false, false),
		rel("not-semver", false, false),
	}

	t.Run("greatest stable overall when no candidate version", func(t *testing.T) {
		got, err := ResolveBaseline(releases, ResolveOptions{})
		if err != nil || got.Tag != "v2.0.0" {
			t.Fatalf("want v2.0.0, got %+v %v", got, err)
		}
	})

	t.Run("greatest stable strictly below candidate version", func(t *testing.T) {
		got, err := ResolveBaseline(releases, ResolveOptions{CandidateVersion: "v1.2.0"})
		if err != nil || got.Tag != "v1.1.0" {
			t.Fatalf("want v1.1.0, got %+v %v", got, err)
		}
	})

	t.Run("no stable below candidate fails clearly", func(t *testing.T) {
		_, err := ResolveBaseline(releases, ResolveOptions{CandidateVersion: "v1.0.0"})
		if err == nil || !strings.Contains(err.Error(), "no stable release below") {
			t.Fatalf("want missing-baseline error, got %v", err)
		}
	})

	t.Run("drafts and prereleases are never selected", func(t *testing.T) {
		got, err := ResolveBaseline([]Release{rel("v1.0.0", true, false), rel("v1.1.0-rc.1", false, true)}, ResolveOptions{})
		if err == nil {
			t.Fatalf("want error, got %+v", got)
		}
	})

	t.Run("explicit tag override accepts prerelease but not draft", func(t *testing.T) {
		got, err := ResolveBaseline([]Release{rel("v1.0.0-rc.1", false, true)}, ResolveOptions{ExplicitTag: "v1.0.0-rc.1"})
		if err != nil || got.Tag != "v1.0.0-rc.1" {
			t.Fatalf("explicit prerelease override: %+v %v", got, err)
		}
		if _, err := ResolveBaseline([]Release{rel("v1.0.0", true, false)}, ResolveOptions{ExplicitTag: "v1.0.0"}); err == nil {
			t.Fatal("draft must not be selectable")
		}
	})

	t.Run("explicit tag must exist", func(t *testing.T) {
		if _, err := ResolveBaseline(releases, ResolveOptions{ExplicitTag: "v9.9.9"}); err == nil {
			t.Fatal("want not-found error")
		}
	})

	t.Run("latest endpoint semantics are never used", func(t *testing.T) {
		got, err := ResolveBaseline([]Release{
			rel("v0.9.0", false, false),
			rel("v2.0.0-rc.1", false, true),
		}, ResolveOptions{})
		if err != nil || got.Tag != "v0.9.0" {
			t.Fatalf("prerelease must not act as latest: %+v %v", got, err)
		}
	})
}
