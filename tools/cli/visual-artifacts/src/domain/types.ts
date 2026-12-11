import type { SchemaObject } from 'ajv/dist/types';

export type SourceRef =
  | { kind: 'inline'; path: string }
  | { kind: 'nx-graph' }
  | { kind: 'video-project'; path: string }
  | { kind: 'ui-foundation' }
  | { kind: 'adr-log'; path: string }
  | { kind: 'git-history' }
  | {
      kind: 'git-pr';
      base: string;
      head: string;
      interpretation: string;
      repository?: string;
      prNumber?: number;
    }
  | { kind: 'video-storyboard'; path: string }
  | { kind: 'knowledge-graph'; path: string }
  | { kind: 'ui-component'; component?: string };

export interface AdapterContext {
  readonly workspaceRoot: string;
  readonly log: (message: string) => void;
}

export interface AdapterOutput {
  payload: unknown;
  fingerprint: string;
  provenance: { sourceType: string; ref: SourceRef };
  findings?: Finding[];
}

export interface SourceAdapter {
  readonly sourceType: string;
  readonly sourceArgument?: 'none' | 'file' | 'directory';
  readonly artifactTypeIds?: readonly string[];
  load(ref: SourceRef, context: AdapterContext): Promise<AdapterOutput>;
}

export interface EmbeddedMetadata {
  schema_version: number;
  artifact_type: string;
  generator: string;
  generator_version: string;
  payload_schema_version: number;
}

export interface SidecarFormatSummary {
  format_id: string;
  validated: boolean;
  findings_summary: { errors: number; warnings: number };
}

export interface SidecarMetadata extends EmbeddedMetadata {
  created_at: string;
  output: string;
  output_sha256: string;
  sidecar_seal?: string;
  source_fingerprints: Record<string, string>;
  evidence_fingerprints?: Record<string, string>;
  sources: { source_type: string; ref: Record<string, unknown> }[];
  formats: SidecarFormatSummary[];
  render?: VideoRenderBlock;
}

export interface VideoRenderBlock {
  readonly engine: string;
  readonly engine_version: string;
  readonly format_id: string;
  readonly fps: number;
  readonly width: number;
  readonly height: number;
  readonly duration_s: number;
  readonly composition_id: string;
}

export interface RenderContext {
  readonly artifactType: string;
  readonly artifactTitle: string;
  readonly schemaVersion: number;
  readonly payloadSchemaVersion: number;
  readonly generatorVersion: string;
  readonly workspaceRoot: string;
}

export interface RenderedOutput {
  readonly formatId: string;
  readonly bytes: Uint8Array;
  readonly sidecarPatch: Record<string, unknown>;
}

export interface Renderer {
  readonly typeId: string;
  readonly formatId: string;
  render(payload: unknown, context: RenderContext): Promise<RenderedOutput>;
}

export interface Finding {
  readonly code: string;
  readonly severity: 'error' | 'warning';
  readonly path?: string;
  readonly message: string;
}

export interface OutputValidator {
  readonly formatId: string;
  validate(
    output: RenderedOutput,
    expectedMetadata: EmbeddedMetadata,
  ): Finding[];
}

export interface ArtifactTypeEntry {
  readonly typeId: string;
  readonly payloadSchema: SchemaObject;
  readonly payloadSchemaVersion: number;
  readonly fixtures: readonly unknown[];
  readonly requiredSourceTypes?: readonly string[];
  readonly contentChecks?: readonly ContentCheck[];
}

export interface ContentCheckContext {
  readonly workspaceRoot: string;
  readonly verifyUrls?: boolean;
}

export interface ContentCheck {
  readonly id: string;
  check(
    payload: unknown,
    context: ContentCheckContext,
  ): readonly Finding[] | Promise<readonly Finding[]>;
}
