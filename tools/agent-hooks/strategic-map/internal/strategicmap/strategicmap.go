// Package strategicmap quét artifact canonical dưới know/artifacts của
// knowledge engine và render bản đồ chiến lược: một dòng mỗi subdomain với
// tier và các bounded context implements nó. Nguồn sự thật là YAML canonical,
// không qua knowledge CLI — cùng triết lý với projects-map (project.json là
// nguồn, không phải Nx).
//
// Fail-loud theo tiền lệ projects-map: YAML hỏng hoặc artifact thiếu id/kind
// phải trả lỗi thay vì im lặng thu nhỏ bản đồ; know validate (CI) là chủ ngữ
// nghĩa schema, hook chỉ parse ở mức cấu trúc và render defensive — tier lạ
// hoặc context thiếu edge được hiển thị thành nhóm riêng, không crash.
package strategicmap

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"

	"gopkg.in/yaml.v3"
)

// artifactDir là thư mục artifact canonical trong know/.
const artifactDir = "know/artifacts"

// tierOrder cố định thứ tự nhóm tier; tier ngoài danh sách (enum drift từ
// knowledge model) thành nhóm riêng sau generic, sort theo tên nhóm.
var tierOrder = []string{"core", "supporting", "generic"}

// artifact là subset artifact knowledge mà bản đồ cần; trường thiếu về zero
// và được kiểm tra tường minh sau khi parse.
type artifact struct {
	ID             string          `yaml:"id"`
	Kind           string          `yaml:"kind"`
	Title          string          `yaml:"title"`
	Context        string          `yaml:"context"`
	Status         string          `yaml:"status"`
	Relations      []relation      `yaml:"relations"`
	Classification *classification `yaml:"classification"`
}

type relation struct {
	Type   string `yaml:"type"`
	Target string `yaml:"target"`
}

type classification struct {
	Tier string `yaml:"tier"`
}

// Subdomain là một subdomain đã phân loại.
type Subdomain struct {
	ID    string
	Title string
	Tier  string
}

// Context là một bounded context; Slug là trường context của artifact —
// granularity của knowledge engine là một bounded context per context.
type Context struct {
	ID     string
	Slug   string
	Status string
}

// Model là dữ liệu bản đồ: subdomain theo id, danh sách bounded context và
// các edge implements (bounded context -> subdomain) nhóm theo target.
type Model struct {
	Subdomains map[string]Subdomain
	Contexts   []Context
	Edges      map[string][]string
}

// Scan đi từ know/artifacts của workspaceRoot, parse mọi file .yaml và gom
// subdomain, bounded context cùng edge implements tới subdomain. Lỗi đọc hoặc
// parse trả về kèm path; kind khác hai loại trên bị bỏ qua.
func Scan(workspaceRoot string) (Model, error) {
	dir := filepath.Join(workspaceRoot, artifactDir)
	model := Model{
		Subdomains: map[string]Subdomain{},
		Edges:      map[string][]string{},
	}
	walkErr := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() || filepath.Ext(entry.Name()) != ".yaml" {
			return nil
		}
		parsed, err := readArtifact(path)
		if err != nil {
			return err
		}
		switch parsed.Kind {
		case "subdomain":
			tier := ""
			if parsed.Classification != nil {
				tier = parsed.Classification.Tier
			}
			model.Subdomains[parsed.ID] = Subdomain{ID: parsed.ID, Title: parsed.Title, Tier: tier}
		case "bounded-context":
			model.Contexts = append(model.Contexts, Context{ID: parsed.ID, Slug: parsed.Context, Status: parsed.Status})
			for _, rel := range parsed.Relations {
				if rel.Type == "implements" && relationTargetKind(rel.Target) == "subdomain" {
					model.Edges[rel.Target] = append(model.Edges[rel.Target], parsed.Context)
				}
			}
		}
		return nil
	})
	if errors.Is(walkErr, fs.ErrNotExist) {
		return Model{}, fmt.Errorf("%s: %w", dir, walkErr)
	}
	if walkErr != nil {
		return Model{}, fmt.Errorf("scanning %s: %w", dir, walkErr)
	}
	return model, nil
}

// readArtifact đọc và parse một artifact YAML, bắt buộc có id và kind.
func readArtifact(path string) (artifact, error) {
	var parsed artifact
	// #nosec G304 -- path đến từ WalkDir trên know/artifacts, không phải
	// input người dùng.
	text, err := os.ReadFile(path)
	if err != nil {
		return parsed, fmt.Errorf("%s: %w", path, err)
	}
	if err := yaml.Unmarshal(text, &parsed); err != nil {
		return parsed, fmt.Errorf("%s: %w", path, err)
	}
	if parsed.ID == "" || parsed.Kind == "" {
		return parsed, fmt.Errorf("%s: artifact missing id or kind", path)
	}
	return parsed, nil
}

// relationTargetKind tách segment kind từ semantic id `context:kind:name`;
// id khác dạng này trả về rỗng.
func relationTargetKind(id string) string {
	parts := strings.Split(id, ":")
	if len(parts) != 3 {
		return ""
	}
	return parts[1]
}

// RenderLines xuất bản đồ: header đếm tổng, một dòng mỗi nhóm tier với các
// subdomain alphabet theo id, context alphabet theo slug; context không có
// edge implements vào nhóm `unclassified contexts`, subdomain không có context
// nào vào `unimplemented subdomains` — cả hai chỉ xuất khi có nội dung.
// Thứ tự output tất định để prompt cache không bị xé giữa các phiên.
func RenderLines(model Model) []string {
	contextsBySubdomain, classifiedSlugs := assignContexts(model)
	lines := []string{renderHeader(model)}
	lines = append(lines, renderTierGroups(model, contextsBySubdomain)...)
	if line := renderUnclassified(model, classifiedSlugs); line != "" {
		lines = append(lines, line)
	}
	if line := renderUnimplemented(model, contextsBySubdomain); line != "" {
		lines = append(lines, line)
	}
	return lines
}

// renderHeader đếm tổng subdomain và bounded context; context chưa approved
// được đếm tường minh thay vì bị lọc im lặng khỏi bản đồ.
func renderHeader(model Model) string {
	header := fmt.Sprintf("strategic-map (know/): %d subdomains, %d bounded contexts", len(model.Subdomains), len(model.Contexts))
	notApproved := 0
	for _, context := range model.Contexts {
		if context.Status != "approved" {
			notApproved++
		}
	}
	if notApproved > 0 {
		header += fmt.Sprintf(", %d not approved", notApproved)
	}
	return header
}

// assignContexts nhóm context slug theo target implements và đánh dấu slug
// đã được phân loại; slug trùng lặp được khử để output tất định.
func assignContexts(model Model) (map[string][]string, map[string]bool) {
	contextsBySubdomain := make(map[string][]string, len(model.Edges))
	classifiedSlugs := map[string]bool{}
	for target, slugs := range model.Edges {
		unique := sortedUnique(slugs)
		contextsBySubdomain[target] = unique
		for _, slug := range unique {
			classifiedSlugs[slug] = true
		}
	}
	return contextsBySubdomain, classifiedSlugs
}

// renderTierGroups render các nhóm tier theo thứ tự cố định, tier lạ (enum
// drift từ knowledge model) thành nhóm riêng alphabet sau generic.
func renderTierGroups(model Model, contextsBySubdomain map[string][]string) []string {
	tiers := append([]string{}, tierOrder...)
	tiers = append(tiers, unknownTiers(model)...)
	var lines []string
	for _, tier := range tiers {
		lines = append(lines, renderTier(model, tier, contextsBySubdomain)...)
	}
	return lines
}

// unknownTiers gom tier không nằm trong thứ tự hiển thị, sort theo tên.
func unknownTiers(model Model) []string {
	var tiers []string
	seen := map[string]bool{}
	for _, subdomain := range model.Subdomains {
		if !slices.Contains(tierOrder, subdomain.Tier) && !seen[subdomain.Tier] {
			tiers = append(tiers, subdomain.Tier)
			seen[subdomain.Tier] = true
		}
	}
	sort.Strings(tiers)
	return tiers
}

// renderTier render một nhóm tier: subdomain alphabet theo id, mỗi dòng là
// subdomain kèm context alphabet theo slug; subdomain không có context nào
// thuộc dòng unimplemented, không render ở đây.
func renderTier(model Model, tier string, contextsBySubdomain map[string][]string) []string {
	var ids []string
	for id, subdomain := range model.Subdomains {
		if subdomain.Tier == tier {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	var lines []string
	for _, id := range ids {
		contexts := contextsBySubdomain[id]
		if len(contexts) == 0 {
			continue
		}
		lines = append(lines, tier+": "+displaySubdomain(model.Subdomains[id])+": "+strings.Join(contexts, ", "))
	}
	return lines
}

// renderUnclassified liệt kê context không có edge implements nào tới
// subdomain; trả rỗng khi mọi context đều đã phân loại.
func renderUnclassified(model Model, classifiedSlugs map[string]bool) string {
	var slugs []string
	for _, context := range model.Contexts {
		if !classifiedSlugs[context.Slug] {
			slugs = append(slugs, context.Slug)
		}
	}
	if slugs = sortedUnique(slugs); len(slugs) == 0 {
		return ""
	}
	return "unclassified contexts: " + strings.Join(slugs, ", ")
}

// renderUnimplemented liệt kê subdomain không có bounded context nào
// implements; trả rỗng khi mọi subdomain đều có context.
func renderUnimplemented(model Model, contextsBySubdomain map[string][]string) string {
	var titles []string
	for id, subdomain := range model.Subdomains {
		if len(contextsBySubdomain[id]) == 0 {
			titles = append(titles, displaySubdomain(subdomain))
		}
	}
	if titles = sortedUnique(titles); len(titles) == 0 {
		return ""
	}
	return "unimplemented subdomains: " + strings.Join(titles, ", ")
}

// displaySubdomain ưu tiên title, fallback về id khi title rỗng.
func displaySubdomain(subdomain Subdomain) string {
	if subdomain.Title == "" {
		return subdomain.ID
	}
	return subdomain.Title
}

// sortedUnique sort và khử trùng lặp để output tất định.
func sortedUnique(values []string) []string {
	seen := make(map[string]bool, len(values))
	unique := make([]string, 0, len(values))
	for _, value := range values {
		if !seen[value] {
			seen[value] = true
			unique = append(unique, value)
		}
	}
	sort.Strings(unique)
	return unique
}
