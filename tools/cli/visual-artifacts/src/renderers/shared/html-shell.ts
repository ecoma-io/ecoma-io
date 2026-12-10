import { GENERATOR_NAME } from '../../domain/versions';
import type { EmbeddedMetadata, RenderContext } from '../../domain/types';
import { renderStandaloneHtml } from '../html-document';

export function embeddedMetadataFor(context: RenderContext): EmbeddedMetadata {
  return {
    schema_version: context.schemaVersion,
    artifact_type: context.artifactType,
    generator: GENERATOR_NAME,
    generator_version: context.generatorVersion,
    payload_schema_version: context.payloadSchemaVersion,
  };
}

export interface ShellRenderParts {
  readonly context: RenderContext;
  readonly payload: unknown;
  readonly styles: string;
  readonly runtimeScript: string;
  readonly bodyHtml?: string;
  readonly lang?: string;
}

export function renderArtifactDocument(parts: ShellRenderParts): string {
  return renderStandaloneHtml({
    title: parts.context.artifactTitle,
    metadata: embeddedMetadataFor(parts.context),
    payload: parts.payload,
    styles: parts.styles,
    runtimeScript: parts.runtimeScript,
    bodyHtml: parts.bodyHtml,
    lang: parts.lang,
  });
}
