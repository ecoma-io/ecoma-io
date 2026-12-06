package engine

import (
	"fmt"
	"os/exec"
	"path/filepath"
	"sync"

	"ecoma.io/tools/cli/devtools/internal/manifest"
)

// execute chạy các class song song, spec tuần tự trong một class; kết quả trả
// theo đúng thứ tự input để output tất định.
func execute(classes [][]spec, root string, baseEnv []string, spawn SpawnFn) []Run {
	results := make([][]Run, len(classes))
	var wg sync.WaitGroup
	for i, specs := range classes {
		wg.Add(1)
		go func(i int, specs []spec) {
			defer wg.Done()
			for _, s := range specs {
				results[i] = append(results[i], runSpec(s, root, baseEnv, spawn))
			}
		}(i, specs)
	}
	wg.Wait()

	var out []Run
	for _, runs := range results {
		out = append(out, runs...)
	}
	return out
}

func runSpec(s spec, root string, baseEnv []string, spawn SpawnFn) Run {
	if s.synthetic != nil {
		return *s.synthetic
	}

	execPath, err := resolveBinary(root, s.toolCfg)
	if err != nil {
		return Run{
			Class: s.class, Tool: s.tool, Status: StatusToolError,
			Files: relFilesToRoot(root, s.files), Output: err.Error(),
		}
	}

	env := baseEnv
	if s.toolCfg.EnvPathPrepend {
		env = envWithPrepend(baseEnv, binaryDir(root, s.toolCfg))
	}

	argv := make([]string, 0, 1+len(s.args)+len(s.files))
	argv = append(argv, execPath)
	argv = append(argv, s.args...)
	for _, file := range s.files {
		token := rel(s.dir, file)
		if s.dotSlash {
			token = "./" + token
		}
		argv = append(argv, token)
	}

	exit, output := spawn(argv, s.dir, env)
	status := classify(s.tool, s.formatter, s.listOutput, exit, output)
	return Run{
		Class: s.class, Tool: s.tool, Mode: s.mode, Status: status, Exit: exit,
		Dir: s.dir, Files: relFilesToRoot(root, s.files), Output: output,
	}
}

// resolveBinary theo cấu hình manifest: pathTool → tra PATH; ngược lại path
// tương đối workspace root.
func resolveBinary(root string, t manifest.Tool) (string, error) {
	if t.PathTool {
		path, err := exec.LookPath(t.Path)
		if err != nil {
			return "", fmt.Errorf("lookup %s: %w", t.Path, err)
		}
		return path, nil
	}
	return filepath.Join(root, t.Path), nil
}

func binaryDir(root string, t manifest.Tool) string {
	if t.PathTool {
		if path, err := exec.LookPath(t.Path); err == nil {
			return filepath.Dir(path)
		}
		return ""
	}
	return filepath.Dir(filepath.Join(root, t.Path))
}

func relFilesToRoot(root string, files []string) []string {
	out := make([]string, 0, len(files))
	for _, file := range files {
		out = append(out, rel(root, file))
	}
	return out
}
