import { GENERATOR_NAME } from './versions';
import type { EmbeddedMetadata, RenderContext } from './types';

export function embeddedMetadataOf(context: RenderContext): EmbeddedMetadata {
  return {
    schema_version: context.schemaVersion,
    artifact_type: context.artifactType,
    generator: GENERATOR_NAME,
    generator_version: context.generatorVersion,
    payload_schema_version: context.payloadSchemaVersion,
  };
}
