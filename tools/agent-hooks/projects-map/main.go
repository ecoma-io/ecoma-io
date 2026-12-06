// projects-map là hook SessionStart của agent (Claude Code, OpenCode): in
// một dòng mỗi Nx project `name (root): description` vào context của agent
// bằng cách quét trực tiếp project.json; root project ở đầu, các project
// còn lại theo ngày commit đầu tiên (gitdate) để project mới append vào cuối
// cho cache prefix của agent không bị xé giữa.
//
// Lỗi đọc directory hoặc project.json hỏng thì in stderr và exit 1 — giống
// hành vi của bản chạy `nx graph`: manifest hỏng không được phép làm bản đồ
// im lặng cũ. Ngược lại lịch sử git không đọc được chỉ làm mất date: thứ tự
// rơi về tên, không exit.
package main

import (
	"fmt"
	"os"

	"ecoma.io/tools/agent-hooks/projects-map/internal/gitdate"
	"ecoma.io/tools/agent-hooks/projects-map/internal/projectsmap"
	"ecoma.io/tools/agent-hooks/projects-map/internal/root"
)

func main() {
	workspaceRoot := root.Resolve(".")

	projects, err := projectsmap.Scan(workspaceRoot)
	if err != nil {
		fmt.Fprintf(os.Stderr, "projects-map: %v\n", err)
		os.Exit(1)
	}

	projectsmap.SortByFirstCommit(projects, gitdate.ManifestDates(workspaceRoot))

	for _, line := range projectsmap.RenderLines(projects) {
		fmt.Println(line)
	}
}
