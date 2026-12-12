// repo-map là hook SessionStart của agent (Claude Code, OpenCode qua
// cc-hooks-adapter): in cây thư mục workspace vào context của agent, thư mục
// project kèm description từ project.json trực tiếp.
//
// Lỗi đọc directory hoặc project.json hỏng thì in stderr và exit 1 — giống
// hành vi của các hook bản đồ khác: manifest hỏng không được phép làm bản đồ
// im lặng cũ.
package main

import (
	"fmt"
	"os"

	"ecoma.io/tools/agent-hooks/repo-map/internal/repomap"
	"ecoma.io/tools/agent-hooks/repo-map/internal/root"
)

func main() {
	workspaceRoot := root.Resolve(".")

	tree, err := repomap.Scan(workspaceRoot)
	if err != nil {
		fmt.Fprintf(os.Stderr, "repo-map: %v\n", err)
		os.Exit(1)
	}

	for _, line := range repomap.RenderLines(tree) {
		fmt.Println(line)
	}
}
