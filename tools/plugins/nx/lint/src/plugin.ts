import type {
  CreateNodes,
  CreateNodesResult,
  CreateNodesResultArray,
} from '@nx/devkit';
import { combineGlobPatterns } from '@nx/devkit/internal';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { dirname } from 'node:path/posix';

import { LINT_FORMAT_MANIFEST_PATH, toolConfigGlobs } from './lint-format';
import { LINT_TARGET_NAME, PROJECT_CONFIG_FILENAMES } from './shared';
import { buildLintTarget } from './target';

// Trigger glob chỉ gồm file khai báo project và manifest. File lintable cố
// tình nằm ngoài glob: target không bake file list nên file thêm/bớt chỉ
// cần invalidate hash qua `default` fileset inputs, nên createNodes không cần
// chạy lại khi workspace thêm file.
const PROJECT_TRIGGER_GLOB = combineGlobPatterns([
  ...PROJECT_CONFIG_FILENAMES.map((filename) => `**/${filename}`),
  LINT_FORMAT_MANIFEST_PATH,
]);

export const createNodes: CreateNodes<object> = [
  PROJECT_TRIGGER_GLOB,
  (configFiles, _options, context) => {
    const configGlobs = toolConfigGlobs(context.workspaceRoot);
    const projects: NonNullable<CreateNodesResult['projects']> = {};
    // Sort để fragment tất định giữa các lần build graph (cache Nx).
    const roots = [...new Set(configFiles.map(dirname))].sort();
    for (const projectRoot of roots) {
      // Mọi project theo convention của workspace khai qua project.json;
      // package.json một mình không phải project và engine sẽ từ chối
      // --project không tồn tại nên không đăng ký target cho nó.
      if (
        !existsSync(join(context.workspaceRoot, projectRoot, 'project.json'))
      ) {
        continue;
      }
      projects[projectRoot] = {
        root: projectRoot,
        targets: {
          [LINT_TARGET_NAME]: buildLintTarget(
            context.workspaceRoot,
            projectRoot,
            configGlobs,
          ),
        },
      };
    }
    const results: CreateNodesResultArray = [
      [configFiles.join(','), { projects }],
    ];
    return results;
  },
];
