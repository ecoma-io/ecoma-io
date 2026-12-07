package diff

import (
	"context"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
)

func TestRefQueriesAcceptSha256CommitIds(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t, "sha256")
	repo.Write("a.txt", "one\n")
	base := repo.Commit("init")
	repo.Write("a.txt", "two\n")
	head := repo.Commit("two")

	if len(base) != 64 {
		t.Fatalf("base sha = %q, want a full sha-256 id", base)
	}

	eng := &engine{root: repo.Dir}
	ctx := context.Background()

	sealed, err := eng.sealRef(ctx, head)
	if err != nil {
		t.Fatalf("sealRef(sha-256 id): %v", err)
	}
	if sealed != head {
		t.Fatalf("sealRef(sha-256 id) = %q, want %q", sealed, head)
	}

	sealedHead, err := eng.sealRef(ctx, "HEAD")
	if err != nil {
		t.Fatalf("sealRef(HEAD): %v", err)
	}
	if sealedHead != head {
		t.Fatalf("sealRef(HEAD) = %q, want %q", sealedHead, head)
	}

	parent, err := eng.firstParentOf(ctx, head)
	if err != nil {
		t.Fatalf("firstParentOf(sha-256 id): %v", err)
	}
	if parent != base {
		t.Fatalf("firstParentOf(head) = %q, want %q", parent, base)
	}

	merged, err := eng.mergeBase(ctx, base, head)
	if err != nil {
		t.Fatalf("mergeBase(sha-256 ids): %v", err)
	}
	if merged != base {
		t.Fatalf("mergeBase(base, head) = %q, want %q", merged, base)
	}
}
