package rules

import (
	"embed"
	"strings"
)

// embed toàn bộ tài liệu rule dựng sẵn: các file trùng tên ngôn ngữ
// (go.md, rust.md, ...) là bộ nền tảng theo ngôn ngữ, khởi nguồn từ
// alibaba/open-code-review (Apache-2.0 — attribution xem NOTICE.md cùng
// thư mục) nhưng do dự án tuỳ biến và maintain, các file local-*.md do
// dự án tự viết theo nguyên tắc precision-over-recall. Nội dung tiếng
// Anh vì đi thẳng vào prompt LLM.
//
//go:embed docs/*.md
var docsFS embed.FS

// builtinDocs ánh xạ pattern → các file doc ghép nối (theo thứ tự) cho
// path khớp; pattern khớp đầu tiên thắng, không pattern nào khớp thì dùng
// local-default.md. Thứ tự các pattern lấy từ mapping gốc của upstream
// (cụ thể trước chung) — đừng sắp xếp lại tùy hứng.
var builtinDocs = []struct {
	pattern string
	files   []string
}{
	{"**/*.properties", []string{"properties.md"}},
	{"**/*{mapper,dao}*.xml", []string{"mapper_dao_xml.md"}},
	{"**/pom.xml", []string{"pom_xml.md"}},
	{"**/build.gradle", []string{"build_gradle.md"}},
	{"**/package.json", []string{"package_json.md"}},
	{"**/Cargo.toml", []string{"cargo_toml.md"}},
	{"**/Move.toml", []string{"move_toml.md"}},
	{"**/*.move", []string{"move.md"}},
	{"**/composer.json", []string{"composer_json.md"}},
	{"**/*.{json,json5,jsonc}", []string{"json.md"}},
	{".github/workflows/**/*.{yaml,yml}", []string{"github_workflows.md"}},
	{".github/**/*.{yaml,yml}", []string{"github_config.md"}},
	{"**/*.java", []string{"java.md"}},
	{"**/*.go", []string{"go.md", "local-go.md"}},
	{"**/*.{ftl,ftlh,ftlx}", []string{"freemarker.md"}},
	{"**/*.{hbs,mustache}", []string{"handlebars_mustache.md"}},
	{"**/*.{jinja2,j2}", []string{"jinja.md"}},
	{"**/*.pug", []string{"pug.md"}},
	{"**/*.{ejs,liquid,njk}", []string{"ejs_liquid_njk.md"}},
	{"**/*.{haml,slim}", []string{"haml_slim.md"}},
	{"**/*.erb", []string{"erb.md"}},
	{"**/*.ets", []string{"arkts.md"}},
	{"**/*.astro", []string{"astro.md"}},
	{"**/*.{kt,kts}", []string{"kotlin.md"}},
	{"**/*.scala", []string{"scala.md"}},
	{"**/*.{fs,fsi,fsx}", []string{"fsharp.md"}},
	{"**/*.cs", []string{"csharp.md"}},
	{"**/*.rs", []string{"rust.md"}},
	{"**/*.{cpp,cc,cxx,hpp,hxx}", []string{"cpp.md"}},
	{"**/*.c", []string{"c.md"}},
	{"**/*.{cu,cuh}", []string{"cuda_hip.md"}},
	{"**/*.hip", []string{"cuda_hip.md"}},
	{"**/*.{py,pyi,ipynb}", []string{"python.md"}},
	{"**/*.{rb,rake}", []string{"ruby.md"}},
	{"**/*.gemspec", []string{"ruby.md"}},
	{"**/{Gemfile,Rakefile}", []string{"ruby.md"}},
	{"**/*.{php,phtml}", []string{"php.md"}},
	{"**/*.proto", []string{"protobuf.md"}},
	{"**/*.po", []string{"po.md"}},
	{"**/*.pot", []string{"pot.md"}},
	{"**/*.{graphql,gql}", []string{"graphql.md"}},
	{"**/*.prisma", []string{"prisma.md"}},
	{"**/*.jl", []string{"julia.md"}},
	{"**/*.R", []string{"r.md"}},
	{"**/*.{tf,tofu,hcl,tfvars}", []string{"terraform.md"}},
	{"**/*.bicep", []string{"bicep.md"}},
	{"**/*.dhall", []string{"dhall.md"}},
	{"**/*.nix", []string{"nix.md"}},
	{"**/*.{hs,lhs}", []string{"haskell.md"}},
	{"**/*.{nim,nims,nimble}", []string{"nim.md"}},
	{"**/*.swift", []string{"swift.md"}},
	{"**/*.nu", []string{"nushell.md"}},
	{"**/*.elm", []string{"elm.md"}},
	{"**/*.{jsonnet,libsonnet}", []string{"jsonnet.md"}},
	{"**/*.zig", []string{"zig.md"}},
	{"**/*.thrift", []string{"thrift.md"}},
	{"**/*.{bzl,bazel,star}", []string{"starlark.md"}},
	{"**/{BUILD,WORKSPACE}", []string{"starlark.md"}},
	{"**/*.capnp", []string{"capnp.md"}},
	{"**/*.{ml,mli}", []string{"ocaml.md"}},
	{"**/*.{re,rei}", []string{"ocaml.md"}},
	{"**/*.{v,sv,vh}", []string{"verilog.md"}},
	{"**/*.{vhd,vhdl}", []string{"vhdl.md"}},
	{"**/*.m", []string{"matlab.md"}},
	{"**/*.mm", []string{"objc.md"}},
	{"**/*.sol", []string{"solidity.md"}},
	{"**/*.vy", []string{"vyper.md"}},
	{"**/*.rego", []string{"rego.md"}},
	{"**/*.{glsl,hlsl,wgsl,metal}", []string{"shader.md"}},
	{"**/*.{ps1,psm1,psd1}", []string{"powershell.md"}},
	{"**/*.{clj,cljs,cljc,edn}", []string{"clojure.md"}},
	{"**/*.sql", []string{"sql.md"}},
	{"**/*.{yaml,yml}", []string{"local-yaml.md", "yaml.md"}},
	{"**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,vue}", []string{"local-ts_js.md"}},
}

// docText đọc file doc nhúng; tên file chỉ đến từ bảng builtinDocs và
// local-default.md nên lỗi chỉ có thể do sai tại build-time, trả rỗng cho
// an toàn.
func docText(file string) string {
	data, err := docsFS.ReadFile("docs/" + file)
	if err != nil {
		return ""
	}
	return string(data)
}

// builtinDoc trả văn bản rule dựng sẵn cho path: ghép các file của entry
// builtinDocs khớp đầu tiên, mặc định là local-default.md.
func builtinDoc(p string) string {
	for _, d := range builtinDocs {
		if MatchGlob(d.pattern, p) {
			docs := make([]string, 0, len(d.files))
			for _, f := range d.files {
				if t := docText(f); t != "" {
					docs = append(docs, t)
				}
			}
			return strings.Join(docs, "\n\n")
		}
	}
	return docText("local-default.md")
}
