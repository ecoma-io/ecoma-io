// Package schema mô hình hoá schema declarative, parse/validate nghiêm ngặt,
// canonical serialization và artifact checksum cho dbmigrate.
package schema

import (
	"fmt"
	"regexp"
	"strings"
)

// FormatVersion là phiên bản schema format duy nhất mà PoC hỗ trợ.
const FormatVersion = 1

// ShadowPrefix đánh dấu object đang trong giai đoạn shadow delete.
const ShadowPrefix = "___"

// identifierRe: tên gốc không được bắt đầu bằng `_` để prefix `___` không mơ hồ.
var identifierRe = regexp.MustCompile(`^[a-z][a-z0-9_]*$`)

// ClosedTypeSet giới hạn tập kiểu cột của PoC.
var ClosedTypeSet = map[string]bool{
	"uuid": true, "text": true, "int": true, "bigint": true,
	"bool": true, "timestamptz": true, "jsonb": true,
}

// Column là định dạng một cột trong schema.
type Column struct {
	Name       string `json:"name"`
	Type       string `json:"type"`
	Nullable   bool   `json:"nullable"`
	PrimaryKey bool   `json:"primaryKey"`
	Unique     bool   `json:"unique"`
}

// Table là định dạng một bảng trong schema.
type Table struct {
	Name    string   `json:"name"`
	Columns []Column `json:"columns"`
}

// Schema là dạng đã parse và validate; không chứa metadata (được bỏ khi parse).
type Schema struct {
	FormatVersion int     `json:"formatVersion"`
	Tables        []Table `json:"tables"`
}

// IsShadow báo cáo tên có đang ở trạng thái shadow delete hay không.
func IsShadow(name string) bool {
	return strings.HasPrefix(name, ShadowPrefix)
}

// ShadowName tạo tên shadow từ tên gốc.
func ShadowName(original string) string {
	return ShadowPrefix + original
}

// OriginalName tách tên gốc từ tên shadow; lỗi nếu remainder không hợp lệ.
func OriginalName(shadow string) (string, error) {
	rest := strings.TrimPrefix(shadow, ShadowPrefix)
	if rest == shadow || !identifierRe.MatchString(rest) {
		return "", fmt.Errorf("invalid shadow name %q: must be %q + a valid identifier", shadow, ShadowPrefix)
	}
	return rest, nil
}

// LogicalID chuẩn hoá tên về định danh logic (bỏ shadow prefix nếu có).
func LogicalID(name string) string {
	return strings.TrimPrefix(name, ShadowPrefix)
}

func validName(name string) error {
	if IsShadow(name) {
		_, err := OriginalName(name)
		return err
	}
	if !identifierRe.MatchString(name) {
		return fmt.Errorf("invalid identifier %q: must match ^[a-z][a-z0-9_]*$", name)
	}
	return nil
}

// Validate kiểm tra toàn bộ invariant cấu trúc của schema.
func Validate(s Schema) error {
	if s.FormatVersion != FormatVersion {
		return fmt.Errorf("unsupported schema format version %d (want %d)", s.FormatVersion, FormatVersion)
	}
	seenTableLogical := map[string]bool{}
	for i, t := range s.Tables {
		if err := validName(t.Name); err != nil {
			return fmt.Errorf("table %d: %w", i, err)
		}
		lid := LogicalID(t.Name)
		if seenTableLogical[lid] {
			return fmt.Errorf("duplicate logical table %q (%s)", lid, t.Name)
		}
		seenTableLogical[lid] = true
		if len(t.Columns) == 0 {
			return fmt.Errorf("table %q has no columns", t.Name)
		}
		seenColLogical := map[string]bool{}
		for j, c := range t.Columns {
			if err := validName(c.Name); err != nil {
				return fmt.Errorf("table %q column %d: %w", t.Name, j, err)
			}
			clid := LogicalID(c.Name)
			if seenColLogical[clid] {
				return fmt.Errorf("table %q: duplicate logical column %q (%s)", t.Name, clid, c.Name)
			}
			seenColLogical[clid] = true
			if !ClosedTypeSet[c.Type] {
				return fmt.Errorf("table %q column %q: unsupported type %q (closed set: uuid, text, int, bigint, bool, timestamptz, jsonb)", t.Name, c.Name, c.Type)
			}
		}
	}
	return nil
}
