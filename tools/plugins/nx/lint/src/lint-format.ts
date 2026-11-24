/**
 * Đọc lint-format.json ở workspace root, nguồn sự thật duy nhất về ranh
 * giới format/lint của workspace. Plugin chỉ đọc dữ liệu khai báo (config
 * glob của tool) và không diễn giải hành vi: quy ước sở hữu file, routing
 * file → tool và cách gọi từng tool đều là của Go engine trong devtools.
 *
 * Hạn chế Nx daemon đã biết: kết quả createNodes được cache theo file khớp
 * glob của plugin, không theo file input nên sửa manifest không tự build lại
 * graph trong daemon, cần `nx reset` (hoặc restart daemon). Ở mức task, file
 * manifest được khai báo trong `inputs` của target lint nên cache task vẫn
 * invalidate đúng.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path/posix';

export const LINT_FORMAT_MANIFEST_PATH = 'lint-format.json';

interface ToolJson {
  configs?: string[];
}

interface ManifestJson {
  version: number;
  tools?: Record<string, ToolJson>;
}

const manifestByRoot = new Map<string, ManifestJson>();

export function loadLintFormatManifest(workspaceRoot: string): ManifestJson {
  const cached = manifestByRoot.get(workspaceRoot);
  if (cached) return cached;

  const fullPath = join(workspaceRoot, LINT_FORMAT_MANIFEST_PATH);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(fullPath, 'utf-8'));
  } catch (error) {
    throw new Error(
      `Cannot read lint-format manifest at ${fullPath}: ${String(error)}`,
      { cause: error },
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Malformed lint-format manifest at ${fullPath}`);
  }
  const manifest = parsed as ManifestJson;

  manifestByRoot.set(workspaceRoot, manifest);
  return manifest;
}

/**
 * Union config glob của mọi tool trong manifest, tức dữ liệu hash inputs của
 * target lint: config tool đổi phải vô hiệu cache task lint. Coarse theo
 * chủ đích: mọi project dùng chung danh sách, thừa chỉ tốn invalidate sai
 * lần, thiếu mới làm cache trả kết quả stale.
 * @returns Glob sắp xếp alphabet để inputs ổn định giữa các lần build graph.
 */
export function toolConfigGlobs(workspaceRoot: string): string[] {
  const globs = new Set<string>();
  for (const tool of Object.values(
    loadLintFormatManifest(workspaceRoot).tools ?? {},
  )) {
    for (const glob of tool.configs ?? []) {
      globs.add(glob);
    }
  }
  return [...globs].sort();
}
