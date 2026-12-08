// Package release cung cấp ReleaseStore abstraction, hai adapter (GitHub REST
// và gh CLI), SemVer và logic chọn baseline release.
package release

import (
	"fmt"
	"regexp"
	"strconv"
)

var semverRe = regexp.MustCompile(`^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$`)

// Version là SemVer tối giản cho PoC: major.minor.patch, prerelease suffix
// chỉ dùng để loại release khỏi tập stable.
type Version struct {
	Major, Minor, Patch int
	Prerelease          bool
}

// ParseVersion parse tag dạng v?MAJOR.MINOR.PATCH(-prerelease)?
func ParseVersion(tag string) (Version, error) {
	m := semverRe.FindStringSubmatch(tag)
	if m == nil {
		return Version{}, fmt.Errorf("tag %q is not a valid SemVer (want v?MAJOR.MINOR.PATCH)", tag)
	}
	major, err1 := strconv.Atoi(m[1])
	minor, err2 := strconv.Atoi(m[2])
	patch, err3 := strconv.Atoi(m[3])
	if err1 != nil || err2 != nil || err3 != nil {
		return Version{}, fmt.Errorf("tag %q has unparsable version components", tag)
	}
	return Version{Major: major, Minor: minor, Patch: patch, Prerelease: m[4] != ""}, nil
}

// IsStable báo cáo version không phải prerelease theo tag; metadata của
// release được kiểm tra riêng ở tầng chọn baseline.
func (v Version) IsStable() bool {
	return !v.Prerelease
}

// Compare trả về -1/0/1 theo thứ tự SemVer.
func (v Version) Compare(o Version) int {
	if v.Major != o.Major {
		return cmpInt(v.Major, o.Major)
	}
	if v.Minor != o.Minor {
		return cmpInt(v.Minor, o.Minor)
	}
	return cmpInt(v.Patch, o.Patch)
}

func cmpInt(a, b int) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	}
	return 0
}

// LessThan báo cáo v đứng trước o theo SemVer.
func (v Version) LessThan(o Version) bool {
	return v.Compare(o) < 0
}
