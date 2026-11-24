import {
  type CreateDependencies,
  type CreateDependenciesContext,
  DependencyType,
  type FileData,
  type RawProjectGraphDependency,
  workspaceRoot,
} from '@nx/devkit';
import { readFileSync } from 'fs';
import { dirname, extname } from 'path';
import type { NxGoPluginOptions } from '../type';
import { getGoModules, parseGoList } from '../utils/go-bridge';

type ProjectRootMap = Map<string, string>;

interface GoModule {
  Path: string;
  Dir: string;
}

interface GoImportWithModule {
  import: string;
  module: GoModule;
}

/**
 * @param failSilently - if true, the function will not throw an error if it fails
 * @returns Danh sách module sắp theo path giảm dần.
 * @throws `Cannot get list of Go modules` khi bridge trả về null (lỗi contract của seam).
 */
const computeGoModules = (failSilently = false): GoModule[] => {
  const blocks = getGoModules(workspaceRoot, failSilently);
  // Null là lỗi contract của bridge: fail loud thay vì để TypeError nổ sâu
  // trong `split` của chuỗi dưới đây.
  if (blocks == null) {
    throw new Error('Cannot get list of Go modules');
  }
  return (
    blocks
      .split('}')
      .filter((block) => block.trim().length > 0)
      .map((block) => JSON.parse(`${block}}`) as GoModule)
      // Sắp giảm dần để `find` trong getFileModuleImports match module path
      // dài nhất trước, bắt buộc khi có module lồng nhau (proj vs proj/api).
      .sort((module1, module2) => module1.Path.localeCompare(module2.Path))
      .reverse()
  );
};

/**
 * @param context - the Nx graph context
 * @returns Map từ project root sang project name.
 */
const extractProjectRootMap = (
  context: CreateDependenciesContext,
): ProjectRootMap =>
  Object.keys(context.projects).reduce((map, name) => {
    const project = context.projects[name];
    if (project) {
      map.set(project.root, name);
    }
    return map;
  }, new Map<string, string>());

/**
 * @param fileData - file object computed by Nx
 * @param modules - list of go modules
 * @returns Import kèm module chứa nó; import ngoài mọi module bị bỏ.
 */
const getFileModuleImports = (
  fileData: FileData,
  modules: GoModule[],
): GoImportWithModule[] => {
  const content = readFileSync(fileData.file, 'utf-8');
  return parseGoList(content)
    .map((item) => ({
      import: item,
      module: modules.find((mod) => item.startsWith(mod.Path)),
    }))
    .filter((item): item is GoImportWithModule => item.module != null);
};

/**
 * @param projectRootMap - map with project roots in the workspace
 * @returns Tên project sở hữu import, hoặc `null` khi không tìm thấy.
 */
const getProjectNameForGoImport = (
  projectRootMap: ProjectRootMap,
  { import: goImport, module }: GoImportWithModule,
): string | null => {
  const relativeImportPath = goImport.substring(module.Path.length + 1);
  const relativeModuleDir = module.Dir.substring(
    workspaceRoot.length + 1,
  ).replace(/\\/g, '/');
  let projectPath = relativeModuleDir
    ? `${relativeModuleDir}/${relativeImportPath}`
    : relativeImportPath;

  while (projectPath !== '.') {
    if (projectPath.endsWith('/')) {
      projectPath = projectPath.slice(0, -1);
    }

    const projectName = projectRootMap.get(projectPath);
    if (projectName) {
      return projectName;
    }
    projectPath = dirname(projectPath);
  }
  return null;
};

export const createDependencies: CreateDependencies<NxGoPluginOptions> =
  // eslint-disable-next-line @typescript-eslint/require-await -- Kiểu CreateDependencies của Nx yêu cầu Promise — giữ async cho khớp contract dù thân hàm đồng bộ.
  async (options, context) => {
    const dependencies: RawProjectGraphDependency[] = [];

    let goModules: GoModule[] | null = null;
    let projectRootMap: ProjectRootMap | null = null;

    for (const projectName in context.filesToProcess.projectFileMap) {
      const projectFiles = context.filesToProcess.projectFileMap[projectName];
      const files = (projectFiles ?? []).filter(
        (file) => extname(file.file) === '.go',
      );

      if (files.length > 0 && goModules == null) {
        goModules = computeGoModules(options?.skipGoDependencyCheck);
        projectRootMap = extractProjectRootMap(context);
      }
      // Narrowing qua biến cục bộ vì TS không giữ narrowing của biến outer trong closure.
      const modules = goModules;
      const rootMap = projectRootMap;
      if (modules == null || rootMap == null) continue;

      for (const file of files) {
        dependencies.push(
          ...getFileModuleImports(file, modules)
            .map((goImport) => getProjectNameForGoImport(rootMap, goImport))
            .filter((target): target is string => target != null)
            .map((target) => ({
              type: DependencyType.static,
              source: projectName,
              target: target,
              sourceFile: file.file,
            })),
        );
      }
    }
    return dependencies;
  };
