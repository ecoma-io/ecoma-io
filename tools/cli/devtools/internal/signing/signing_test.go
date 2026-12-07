package signing

import (
	"bytes"
	"context"
	"errors"
	"strconv"
	"strings"
	"testing"
)

func TestHeaderHasSignatureDetectsGpgsig(t *testing.T) {
	object := strings.Join([]string{
		"tree 35dd59a5ff087f95771648f651da6c42a463c1c",
		"parent 2d3f5d09699c9125c62fe2cc8806ee6875b7279e",
		"author dx <dx@example.com> 1791825252 +0700",
		"committer dx <dx@example.com> 1791825252 +0700",
		"gpgsig -----BEGIN PGP SIGNATURE-----",
		" ",
		" iQEzBAABCgAdFiEE0000",
		" -----END PGP SIGNATURE-----",
		"",
		"the message",
	}, "\n")
	if !HeaderHasSignature(object) {
		t.Fatal("gpgsig header must be detected")
	}
}

func TestHeaderHasSignatureDetectsGpgsigSha256(t *testing.T) {
	object := "committer dx <dx@example.com> 1791825252 +0700\ngpgsig-sha256 -----BEGIN SIGNATURE-----\n"
	if !HeaderHasSignature(object) {
		t.Fatal("gpgsig-sha256 header must be detected")
	}
}

func TestHeaderHasSignatureIgnoresMessageLines(t *testing.T) {
	// Message được git cho phép chứa dòng bất kỳ; quét cả object thay vì chỉ
	// header sẽ coi commit không hề có chữ ký là đã ký.
	spoofed := strings.Join([]string{
		"committer dx <dx@example.com> 1791825252 +0700",
		"",
		"spoof attempt",
		"",
		"gpgsig FAKE not a real signature",
	}, "\n")
	if HeaderHasSignature(spoofed) {
		t.Fatal("gpgsig line inside the message must be ignored")
	}

	mentioned := "committer dx <dx@example.com> 1791825252 +0700\n\nsee gpgsig for details"
	if HeaderHasSignature(mentioned) {
		t.Fatal("gpgsig mention not at line start must be ignored")
	}

	plain := "committer dx <dx@example.com> 1791825252 +0700\n\nthe message"
	if HeaderHasSignature(plain) {
		t.Fatal("plain commit must report no signature")
	}
}

// batchEntry dựng đúng format git cam kết: descriptor `<sha> commit <size>`,
// `size` byte object, một newline phân cách.
func batchEntry(buf *bytes.Buffer, sha, object string) {
	buf.WriteString(sha + " commit " + strconv.Itoa(len(object)) + "\n")
	buf.WriteString(object)
	buf.WriteString("\n")
}

func TestParseCatFileBatchSplitsSignedAndUnsigned(t *testing.T) {
	signed := "tree a\ngpgsig -----BEGIN PGP SIGNATURE-----\n\nmsg"
	unsigned := "tree a\n\nmsg"
	sha1, sha2 := strings.Repeat("a", 40), strings.Repeat("b", 40)
	var buf bytes.Buffer
	batchEntry(&buf, sha1, signed)
	batchEntry(&buf, sha2, unsigned)

	unsignedList, err := ParseCatFileBatch([]string{sha1, sha2}, buf.Bytes())
	if err != nil {
		t.Fatalf("ParseCatFileBatch: %v", err)
	}
	if len(unsignedList) != 1 || unsignedList[0] != sha2 {
		t.Fatalf("unsigned = %v, want [%s]", unsignedList, sha2)
	}
}

func TestParseCatFileBatchHandlesSha256Ids(t *testing.T) {
	signed := "tree a\ngpgsig -----BEGIN PGP SIGNATURE-----\n\nmsg"
	unsigned := "tree a\n\nmsg"
	id1, id2 := strings.Repeat("a", 64), strings.Repeat("b", 64)
	var buf bytes.Buffer
	batchEntry(&buf, id1, signed)
	batchEntry(&buf, id2, unsigned)

	unsignedList, err := ParseCatFileBatch([]string{id1, id2}, buf.Bytes())
	if err != nil {
		t.Fatalf("ParseCatFileBatch: %v", err)
	}
	if len(unsignedList) != 1 || unsignedList[0] != id2 {
		t.Fatalf("unsigned = %v, want [%s]", unsignedList, id2)
	}
}

func TestParseCatFileBatchKeepsByteBoundariesWithMultibyteMessages(t *testing.T) {
	// Thân message chứa ký tự nhiều byte: cắt theo ký tự thay vì byte sẽ lệch
	// ranh giới của object kế tiếp.
	object := "tree a\n\nhéllo — ěěěěě"
	sha := strings.Repeat("a", 40)
	var buf bytes.Buffer
	batchEntry(&buf, sha, object)
	batchEntry(&buf, sha, object)

	unsignedList, err := ParseCatFileBatch([]string{sha, sha}, buf.Bytes())
	if err != nil {
		t.Fatalf("ParseCatFileBatch: %v", err)
	}
	if len(unsignedList) != 2 {
		t.Fatalf("unsigned = %v, want both entries", unsignedList)
	}
}

func TestParseCatFileBatchFailsClosedOnMalformedOutput(t *testing.T) {
	sha := strings.Repeat("a", 40)
	if _, err := ParseCatFileBatch([]string{sha}, nil); err == nil || !strings.Contains(err.Error(), "ended before describing "+sha) {
		t.Fatalf("err = %v, want truncated output", err)
	}

	// `cat-file --batch` trả "<id> missing" cho id không tồn tại.
	if _, err := ParseCatFileBatch([]string{sha}, []byte(sha+" missing\n")); err == nil || !strings.Contains(err.Error(), "did not return the commit object") {
		t.Fatalf("err = %v, want missing descriptor", err)
	}

	other := strings.Repeat("b", 40)
	var buf bytes.Buffer
	batchEntry(&buf, other, "tree a\n\nmsg")
	if _, err := ParseCatFileBatch([]string{sha}, buf.Bytes()); err == nil || !strings.Contains(err.Error(), "did not return the commit object") {
		t.Fatalf("err = %v, want descriptor mismatch", err)
	}

	// Descriptor cam kết size lớn hơn số byte thực có: không đọc đủ object thì
	// không được phán quyết chữ ký.
	if _, err := ParseCatFileBatch([]string{sha}, []byte(sha+" commit 1000\nshort\n")); err == nil || !strings.Contains(err.Error(), "truncated") {
		t.Fatalf("err = %v, want truncation", err)
	}
}

func TestCheckSigningConfigReportsEveryProblem(t *testing.T) {
	problems := CheckSigningConfig(func(_ context.Context, key string) (string, bool) {
		config := map[string]string{"commit.gpgsign": "false", "gpg.format": "nope"}
		value, ok := config[key]
		return value, ok
	})
	if len(problems) != 2 {
		t.Fatalf("problems = %v, want two", problems)
	}
	if !strings.Contains(problems[0], "commit.gpgsign must be \"true\" (current: \"false\")") {
		t.Fatalf("problems[0] = %q", problems[0])
	}
	if !strings.Contains(problems[1], "gpg.format must be one of openpgp, x509, ssh (current: \"nope\")") {
		t.Fatalf("problems[1] = %q", problems[1])
	}
}

func TestCheckSigningConfigTreatsUnsetGpgsignAsMissing(t *testing.T) {
	problems := CheckSigningConfig(func(_ context.Context, _ string) (string, bool) { return "", false })
	if len(problems) != 1 || !strings.Contains(problems[0], "(current: unset)") {
		t.Fatalf("problems = %v", problems)
	}
}

func TestCheckSigningConfigAcceptsSupportedFormats(t *testing.T) {
	for _, format := range signingFormats {
		problems := CheckSigningConfig(func(_ context.Context, key string) (string, bool) {
			config := map[string]string{"commit.gpgsign": "true", "gpg.format": format}
			value, ok := config[key]
			return value, ok
		})
		// Ở ssh gate còn một rule riêng về user.signingkey, thuộc phạm vi case
		// khác; ở đây chỉ khẳng định rule format không vi phạm.
		for _, problem := range problems {
			if strings.HasPrefix(problem, "gpg.format must be one of") {
				t.Fatalf("format %s: %q", format, problem)
			}
		}
	}

	// gpg.format unset là hợp lệ: git mặc định openpgp.
	problems := CheckSigningConfig(func(_ context.Context, key string) (string, bool) {
		if key == "commit.gpgsign" {
			return "true", true
		}
		return "", false
	})
	if len(problems) != 0 {
		t.Fatalf("problems = %v", problems)
	}
}

func TestCheckSigningConfigSshKeyRules(t *testing.T) {
	missingKey := t.TempDir() + "/no-such-key.pub"
	problems := CheckSigningConfig(func(_ context.Context, key string) (string, bool) {
		config := map[string]string{"commit.gpgsign": "true", "gpg.format": "ssh", "user.signingkey": missingKey}
		value, ok := config[key]
		return value, ok
	})
	if len(problems) != 1 || problems[0] != "user.signingkey points at a missing file: "+missingKey {
		t.Fatalf("problems = %v", problems)
	}

	problems = CheckSigningConfig(func(_ context.Context, key string) (string, bool) {
		config := map[string]string{"commit.gpgsign": "true", "gpg.format": "ssh"}
		value, ok := config[key]
		return value, ok
	})
	if len(problems) != 1 || problems[0] != "gpg.format is \"ssh\" but user.signingkey is not set." {
		t.Fatalf("problems = %v", problems)
	}

	// user.signingkey chỉ là đường dẫn file ở format ssh; ở openpgp nó là key ID
	// nên không được kiểm tồn tại.
	problems = CheckSigningConfig(func(_ context.Context, key string) (string, bool) {
		config := map[string]string{"commit.gpgsign": "true", "gpg.format": "openpgp", "user.signingkey": "ABC1234567"}
		value, ok := config[key]
		return value, ok
	})
	if len(problems) != 0 {
		t.Fatalf("problems = %v", problems)
	}
}

func TestCheckPushedCommitSignaturesFailClosedOnReaderErrors(t *testing.T) {
	checked, problems := checkPushed(context.Background(), deps{
		listCommits: func(context.Context) ([]string, error) { return nil, errors.New("git broke") },
	}.withDefaults())
	if checked != 0 || len(problems) != 1 || problems[0] != "git broke" {
		t.Fatalf("checked = %d, problems = %v", checked, problems)
	}

	checked, problems = checkPushed(context.Background(), deps{
		listCommits: func(context.Context) ([]string, error) { return []string{strings.Repeat("a", 40)}, nil },
		readObjects: func(context.Context, []string) ([]string, error) { return nil, errors.New("cat-file broke") },
	}.withDefaults())
	if checked != 0 || len(problems) != 1 || problems[0] != "cat-file broke" {
		t.Fatalf("checked = %d, problems = %v", checked, problems)
	}
}

func TestCheckHeadCommitSignatureFailClosedAndCounts(t *testing.T) {
	checked, problems := checkHead(context.Background(), deps{
		head: func(context.Context) (string, bool, error) { return "", false, errors.New("git died") },
	}.withDefaults())
	if checked != 0 || len(problems) != 1 || problems[0] != "git died" {
		t.Fatalf("checked = %d, problems = %v", checked, problems)
	}

	checked, problems = checkHead(context.Background(), deps{
		head:        func(context.Context) (string, bool, error) { return strings.Repeat("b", 40), true, nil },
		readObjects: func(context.Context, []string) ([]string, error) { return nil, nil },
	}.withDefaults())
	if checked != 1 || len(problems) != 0 {
		t.Fatalf("checked = %d, problems = %v, want one signed commit", checked, problems)
	}
}

func TestPrGateWordingNamesThePullRequestAndItsOwnFix(t *testing.T) {
	sha := strings.Repeat("a", 40)
	checked, problems := checkPushed(context.Background(), deps{
		noun:        "pull request",
		fix:         "FIX",
		listCommits: func(context.Context) ([]string, error) { return []string{sha}, nil },
		readObjects: func(context.Context, []string) ([]string, error) { return []string{sha}, nil },
	}.withDefaults())
	if checked != 1 || len(problems) != 3 {
		t.Fatalf("checked = %d, problems = %v", checked, problems)
	}
	if problems[0] != "1 of 1 pull request commit(s) are not signed:" {
		t.Fatalf("problems[0] = %q", problems[0])
	}
	if problems[len(problems)-1] != "FIX" {
		t.Fatalf("problems[2] = %q", problems[len(problems)-1])
	}
}
