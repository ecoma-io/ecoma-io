// Suite bóc tách remote URL thành slug repo cho phần gate pull request.
package main

import "testing"

func TestSlugFromRemoteURL(t *testing.T) {
	for url, want := range map[string]string{
		"https://github.com/ecoma-io/ecoma-io.git":       "ecoma-io/ecoma-io",
		"https://github.com/ecoma-io/ecoma-io":           "ecoma-io/ecoma-io",
		"git@github.com:ecoma-io/ecoma-io.git":           "ecoma-io/ecoma-io",
		"ssh://git@github.com/ecoma-io/ecoma-io":         "ecoma-io/ecoma-io",
		"git@gitlab.com:owner/name.git":                  "owner/name",
		"https://user:token@github.com/owner/name.git":   "owner/name",
		"https://git.company.internal/team/repo":         "team/repo",
		"/srv/bare/repo.git":                             "",
		"git@github.com:only-owner":                      "",
		"file:///home/johnitvn/orca/workspaces/ecoma-io": "",
	} {
		if got := slugFromRemoteURL(url); got != want {
			t.Fatalf("slugFromRemoteURL(%q) = %q, want %q", url, got, want)
		}
	}
}
