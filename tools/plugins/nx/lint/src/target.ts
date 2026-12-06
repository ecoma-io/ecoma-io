import type { TargetConfiguration } from '@nx/devkit';
import { join } from 'node:path';

import { LINT_FORMAT_MANIFEST_PATH } from './lint-format';

/**
 * Quote một chuỗi cho POSIX shell; `'` nội bộ escape theo kiểu `'\''`.
 * @returns Chuỗi an toàn nhúng vào một lệnh shell.
 */
const shQuote = (value: string): string =>
  `'${value.replaceAll("'", `'\\''`)}'`;

/**
 * Target `lint` tĩnh của một project: devtools tự thu thập file sở hữu lúc
 * chạy theo quy ước project.json (file không thuộc project con nào thuộc về
 * root), nên target không bake file list: file thêm/bớt chỉ invalidate hash
 * qua `default` fileset inputs mà không cần createNodes chạy lại. Đường dẫn
 * devtools và workspaceRoot bake absolute lúc build graph: token
 * `{workspaceRoot}` KHÔNG được Nx expand trong command (chỉ strip tiền tố
 * khỏi options), còn cwd của task là projectRoot nên đường dẫn tương đối
 * lệch gốc.
 * @returns Target configuration cho project root bất kỳ, gồm cả root ('.').
 */
/**
 * Nguồn quyết định HÀNH VI của lệnh lint ngoài config tool: phiên bản binary
 * (lockfile pnpm cho js tools, toolchain.yaml pin binary ngoài, go.work/go.work.sum
 * cho engine devtools) và chính source engine. Thiếu thì cache trả verdict cũ
 * sau khi nâng tool hoặc sửa engine, nên khai thô theo nguyên tắc của inputs
 * (thừa chỉ tốn re-run).
 */
const BEHAVIOR_INPUTS = [
  '{workspaceRoot}/pnpm-lock.yaml',
  '{workspaceRoot}/toolchain.yaml',
  '{workspaceRoot}/go.work',
  '{workspaceRoot}/go.work.sum',
  '{workspaceRoot}/tools/cli/devtools/**',
];

export function buildLintTarget(
  workspaceRoot: string,
  projectRoot: string,
  configGlobs: readonly string[],
): TargetConfiguration {
  return {
    command: `go run ${shQuote(join(workspaceRoot, 'tools/cli/devtools'))} lint --check --project ${shQuote(projectRoot)} --root ${shQuote(workspaceRoot)}`,
    cache: true,
    options: { cwd: projectRoot },
    inputs: [
      'default',
      `{workspaceRoot}/${LINT_FORMAT_MANIFEST_PATH}`,
      ...BEHAVIOR_INPUTS,
      ...configGlobs.map((glob) => `{workspaceRoot}/${glob}`),
    ],
    metadata: {
      technologies: ['devtools'],
      description: 'Lints the files owned by this project via devtools',
    },
  };
}
