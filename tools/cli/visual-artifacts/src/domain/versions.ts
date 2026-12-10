import { ArtifactError } from './errors';

export const GENERATOR_NAME = 'visual-artifacts';
export const GENERATOR_VERSION = '0.2.0';
export const SUPPORTED_SCHEMA_VERSION = 1;

export function assertSupportedSchemaVersion(
  version: number,
  label: string,
): void {
  if (version !== SUPPORTED_SCHEMA_VERSION) {
    throw new ArtifactError(
      `${label} schema version ${version} is not supported by this build of ${GENERATOR_NAME} (supports ${SUPPORTED_SCHEMA_VERSION}); update the tool.`,
    );
  }
}
