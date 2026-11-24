import { execSync, type StdioOptions } from 'node:child_process';
import { relative } from 'node:path';
import type {
  CargoMetadata,
  Dependency,
  Package,
} from '../models/cargo-metadata';

interface CargoRun {
  success: boolean;
  output: string;
}

interface RunCargoOptions {
  stdio: StdioOptions;
}

export function cargoCommandSync(
  args = '',
  options?: Partial<RunCargoOptions>,
): CargoRun {
  const normalizedOptions: RunCargoOptions = {
    stdio: options?.stdio ?? 'inherit',
  };

  try {
    return {
      output: execSync(`cargo ${args}`, {
        encoding: 'utf8',
        windowsHide: true,
        stdio: normalizedOptions.stdio,
        maxBuffer: 1024 * 1024 * 10,
      }),
      success: true,
    };
  } catch (e) {
    return {
      output: e as string,
      success: false,
    };
  }
}

/**
 * @returns Metadata đã parse, hoặc `null` khi `cargo metadata` lỗi.
 */
export function cargoMetadata(): CargoMetadata | null {
  const output = cargoCommandSync('metadata --format-version=1', {
    stdio: 'pipe',
  });

  if (!output.success) {
    return null;
  }

  return JSON.parse(output.output) as CargoMetadata;
}

export function isExternal(
  packageOrDep: Package | Dependency,
  workspaceRoot: string,
) {
  const isRegistry = packageOrDep.source?.startsWith('registry+') ?? false;
  const isGit = packageOrDep.source?.startsWith('git+') ?? false;
  const isOutsideWorkspace =
    'path' in packageOrDep &&
    relative(workspaceRoot, packageOrDep.path).startsWith('..');

  return isRegistry || isGit || isOutsideWorkspace;
}
