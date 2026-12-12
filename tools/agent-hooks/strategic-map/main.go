// strategic-map là hook SessionStart của agent (Claude Code và OpenCode qua
// cc-hooks-adapter): in bản đồ chiến lược vào context của agent — một dòng
// mỗi subdomain với tier và các bounded context implements nó — bằng cách
// quét trực tiếp know/artifacts của knowledge engine; know/ là nguồn sự thật
// về strategic layer, không phải knowledge CLI.
//
// Lỗi đọc directory hoặc artifact YAML hỏng thì in stderr và exit 1 — giống
// hành vi của projects-map: dữ liệu hỏng không được phép làm bản đồ im lặng
// cũ. know validate (CI) là chủ ngữ nghĩa schema; hook chỉ parse ở mức cấu
// trúc và render defensive với tier lạ.
package main

import (
	"fmt"
	"os"

	"ecoma.io/tools/agent-hooks/strategic-map/internal/root"
	"ecoma.io/tools/agent-hooks/strategic-map/internal/strategicmap"
)

func main() {
	workspaceRoot := root.Resolve(".")

	model, err := strategicmap.Scan(workspaceRoot)
	if err != nil {
		fmt.Fprintf(os.Stderr, "strategic-map: %v\n", err)
		os.Exit(1)
	}

	for _, line := range strategicmap.RenderLines(model) {
		fmt.Println(line)
	}
}
