// Suite ManifestDates chạy git thật trên repo tạm (test-utils-go) để kiểm
// chứng parse đầu ra `git log` và các đường thoát khi không đọc được lịch sử.
package gitdate_test

import (
	"reflect"
	"testing"
	"time"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/agent-hooks/projects-map/internal/gitdate"
)

// commitAt commit toàn bộ repo tại mốc author time chỉ định (%at của commit
// theo đúng env đặt).
func commitAt(t *testing.T, repo *testutils.GitRepo, authorDate time.Time, msg string) {
	t.Helper()
	t.Setenv("GIT_AUTHOR_DATE", authorDate.Format(time.RFC3339))
	repo.Commit(msg)
}

func epoch(year int) time.Time {
	return time.Date(year, 1, 2, 3, 4, 5, 0, time.UTC)
}

func TestManifestDatesReturnsEarliestAuthorDatePerProjectRoot(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)

	repo.Write("project.json", "{}")
	repo.Write("libs/old/project.json", "{}")
	commitAt(t, repo, epoch(2021), "init")
	repo.Write("apps/new/project.json", "{}")
	commitAt(t, repo, epoch(2022), "add apps/new")
	repo.Write("libs/old/project.json", `{"edited":true}`)
	commitAt(t, repo, epoch(2023), "edit libs/old")

	dates := gitdate.ManifestDates(repo.Dir)

	want := map[string]int64{
		".":        epoch(2021).Unix(),
		"libs/old": epoch(2021).Unix(),
		"apps/new": epoch(2022).Unix(),
	}
	if !reflect.DeepEqual(dates, want) {
		t.Fatalf("dates = %v, want %v (libs/old phải giữ date commit đầu, không phải lần sửa sau)", dates, want)
	}
}

func TestManifestDatesOmitsUncommittedManifests(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	repo.Write("project.json", "{}")
	commitAt(t, repo, epoch(2021), "init")
	repo.Write("apps/new/project.json", "{}")

	dates := gitdate.ManifestDates(repo.Dir)

	want := map[string]int64{".": epoch(2021).Unix()}
	if !reflect.DeepEqual(dates, want) {
		t.Fatalf("dates = %v, want %v", dates, want)
	}
}

func TestManifestDatesReturnsNilOutsideGitRepository(t *testing.T) {
	testutils.ScrubGitEnv()
	// GIT_CEILING_DIRECTORIES chặn walk ngược lên ancestor: test vẫn đúng kể
	// cả khi TMPDIR nằm bên trong một git repo.
	dir := t.TempDir()
	t.Setenv("GIT_CEILING_DIRECTORIES", dir)

	if dates := gitdate.ManifestDates(dir); dates != nil {
		t.Fatalf("dates = %v, want nil", dates)
	}
}

func TestManifestDatesReturnsNilWithoutGitBinary(t *testing.T) {
	t.Setenv("PATH", t.TempDir())

	if dates := gitdate.ManifestDates(t.TempDir()); dates != nil {
		t.Fatalf("dates = %v, want nil", dates)
	}
}
