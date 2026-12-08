package release

import (
	"context"
	"errors"
	"fmt"
	"sort"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

// ResolveOptions cấu hình việc chọn baseline: ExplicitTag thắng mọi thứ;
// không có thì chọn stable cao nhất < CandidateVersion (nếu có) hoặc stable
// cao nhất nói chung.
type ResolveOptions struct {
	ExplicitTag      string
	CandidateVersion string
}

// ResolveBaseline chọn release baseline theo SemVer, không bao giờ dùng
// endpoint `latest` của GitHub; draft bị loại trừ, prerelease chỉ được nhận
// qua ExplicitTag.
func ResolveBaseline(releases []Release, opts ResolveOptions) (Release, error) {
	if opts.ExplicitTag != "" {
		for _, r := range releases {
			if r.Tag == opts.ExplicitTag {
				if r.Draft {
					return Release{}, fmt.Errorf("baseline %q is a draft release", opts.ExplicitTag)
				}
				return r, nil
			}
		}
		return Release{}, fmt.Errorf("baseline release %q not found in release listing", opts.ExplicitTag)
	}
	type stable struct {
		r Release
		v Version
	}
	var stables []stable
	for _, r := range releases {
		if r.Draft || r.Prerelease {
			continue
		}
		v, err := ParseVersion(r.Tag)
		if err != nil || !v.IsStable() {
			continue
		}
		stables = append(stables, stable{r: r, v: v})
	}
	if len(stables) == 0 {
		return Release{}, errors.New("no stable SemVer release available as baseline")
	}
	sort.SliceStable(stables, func(a, b int) bool { return stables[a].v.LessThan(stables[b].v) })
	if opts.CandidateVersion != "" {
		cand, err := ParseVersion(opts.CandidateVersion)
		if err != nil {
			return Release{}, fmt.Errorf("candidate version %q: %w", opts.CandidateVersion, err)
		}
		var prev []stable
		for _, s := range stables {
			if s.v.LessThan(cand) {
				prev = append(prev, s)
			}
		}
		if len(prev) == 0 {
			return Release{}, fmt.Errorf("no stable release below candidate version %s available as baseline", opts.CandidateVersion)
		}
		return prev[len(prev)-1].r, nil
	}
	return stables[len(stables)-1].r, nil
}

// FetchBaselineSystem liệt kê release qua store, chọn baseline rồi tải và
// xác minh cặp artifact trước khi parse; mọi lỗi đều được báo rõ ràng.
func FetchBaselineSystem(ctx context.Context, store Store, opts ResolveOptions) (schema.Schema, string, error) {
	releases, err := store.ListReleases(ctx)
	if err != nil {
		return schema.Schema{}, "", fmt.Errorf("list releases: %w", err)
	}
	rel, err := ResolveBaseline(releases, opts)
	if err != nil {
		return schema.Schema{}, "", fmt.Errorf("resolve baseline: %w", err)
	}
	asset, ok := rel.Asset(schema.ArtifactName)
	if !ok {
		return schema.Schema{}, "", fmt.Errorf("baseline release %s has no %s asset", rel.Tag, schema.ArtifactName)
	}
	sumAsset, ok := rel.Asset(schema.ChecksumFileName)
	if !ok {
		return schema.Schema{}, "", fmt.Errorf("baseline release %s has no %s asset", rel.Tag, schema.ChecksumFileName)
	}
	artifact, err := store.DownloadAsset(ctx, rel, asset)
	if err != nil {
		return schema.Schema{}, "", fmt.Errorf("download %s from %s: %w", asset.Name, rel.Tag, err)
	}
	sumBytes, err := store.DownloadAsset(ctx, rel, sumAsset)
	if err != nil {
		return schema.Schema{}, "", fmt.Errorf("download %s from %s: %w", sumAsset.Name, rel.Tag, err)
	}
	s, err := schema.VerifyArtifactPair(artifact, sumBytes)
	if err != nil {
		return schema.Schema{}, "", fmt.Errorf("verify baseline %s: %w", rel.Tag, err)
	}
	return s, rel.Tag, nil
}
