import type { ValidateFunction } from 'ajv/dist/types';

import { ArtifactError } from './errors';
import { compilePayloadSchema, formatAjvErrors } from './schemas';
import type {
  ArtifactTypeEntry,
  OutputValidator,
  Renderer,
  SourceAdapter,
} from './types';

const artifactTypes = new Map<string, ArtifactTypeEntry>();
const renderers = new Map<string, Renderer>();
const validators = new Map<string, OutputValidator>();
const sourceAdapters = new Map<string, SourceAdapter>();
const payloadValidators = new Map<string, ValidateFunction>();

function rendererKey(typeId: string, formatId: string): string {
  return `${typeId}\u0000${formatId}`;
}

export function defineArtifactType(
  entry: ArtifactTypeEntry,
): ArtifactTypeEntry {
  return entry;
}

export function registerArtifactType(entry: ArtifactTypeEntry): void {
  if (artifactTypes.has(entry.typeId)) {
    throw new ArtifactError(
      `artifact type ${entry.typeId} is already registered`,
    );
  }
  artifactTypes.set(entry.typeId, entry);
}

export function registerRenderer(renderer: Renderer): void {
  const key = rendererKey(renderer.typeId, renderer.formatId);
  if (renderers.has(key)) {
    throw new ArtifactError(
      `renderer for (${renderer.typeId}, ${renderer.formatId}) is already registered`,
    );
  }
  renderers.set(key, renderer);
}

export function registerValidator(validator: OutputValidator): void {
  if (validators.has(validator.formatId)) {
    throw new ArtifactError(
      `validator for format ${validator.formatId} is already registered`,
    );
  }
  validators.set(validator.formatId, validator);
}

export function registerSourceAdapter(adapter: SourceAdapter): void {
  if (sourceAdapters.has(adapter.sourceType)) {
    throw new ArtifactError(
      `source adapter ${adapter.sourceType} is already registered`,
    );
  }
  sourceAdapters.set(adapter.sourceType, adapter);
}

export function lookupArtifactType(typeId: string): ArtifactTypeEntry {
  const entry = artifactTypes.get(typeId);
  if (entry === undefined) {
    const known = [...artifactTypes.keys()].sort().join(', ');
    throw new ArtifactError(
      `unknown artifact type ${typeId}; registered types: ${known === '' ? '(none)' : known}`,
    );
  }
  return entry;
}

export function lookupRenderer(typeId: string, formatId: string): Renderer {
  const renderer = renderers.get(rendererKey(typeId, formatId));
  if (renderer === undefined) {
    const known = [...renderers.values()]
      .map((entry) => `(${entry.typeId}, ${entry.formatId})`)
      .sort()
      .join(', ');
    throw new ArtifactError(
      `no renderer for artifact type ${typeId} in format ${formatId}; available pairs: ${known === '' ? '(none)' : known}`,
    );
  }
  return renderer;
}

export function rendererFormatIdsOf(typeId: string): string[] {
  return [...renderers.values()]
    .filter((renderer) => renderer.typeId === typeId)
    .map((renderer) => renderer.formatId)
    .sort();
}

export function lookupValidator(formatId: string): OutputValidator {
  const validator = validators.get(formatId);
  if (validator === undefined) {
    const known = [...validators.keys()].sort().join(', ');
    throw new ArtifactError(
      `no validator for format ${formatId}; registered formats: ${known === '' ? '(none)' : known}`,
    );
  }
  return validator;
}

export function lookupSourceAdapter(sourceType: string): SourceAdapter {
  const adapter = sourceAdapters.get(sourceType);
  if (adapter === undefined) {
    const known = [...sourceAdapters.keys()].sort().join(', ');
    throw new ArtifactError(
      `no source adapter for ${sourceType}; registered source types: ${known === '' ? '(none)' : known}`,
    );
  }
  return adapter;
}

export function getPayloadValidator(typeId: string): ValidateFunction {
  const cached = payloadValidators.get(typeId);
  if (cached !== undefined) {
    return cached;
  }
  const entry = lookupArtifactType(typeId);
  const compiled = compilePayloadSchema(entry.payloadSchema);
  payloadValidators.set(typeId, compiled);
  return compiled;
}

export function validatePayload(typeId: string, payload: unknown): void {
  const validate = getPayloadValidator(typeId);
  if (!validate(payload)) {
    throw new ArtifactError(
      `payload for artifact type ${typeId} does not match its schema: ${formatAjvErrors(validate.errors)}`,
    );
  }
}

export function listArtifactTypes(): ArtifactTypeEntry[] {
  return [...artifactTypes.values()].sort((left, right) =>
    left.typeId < right.typeId ? -1 : left.typeId > right.typeId ? 1 : 0,
  );
}

export function listRendererPairs(): { typeId: string; formatId: string }[] {
  return [...renderers.values()]
    .map((renderer) => ({
      typeId: renderer.typeId,
      formatId: renderer.formatId,
    }))
    .sort(
      (left, right) =>
        left.typeId.localeCompare(right.typeId) ||
        left.formatId.localeCompare(right.formatId),
    );
}

export function listValidatorFormatIds(): string[] {
  return [...validators.keys()].sort();
}

export function listSourceTypes(): string[] {
  return [...sourceAdapters.keys()].sort();
}

export function listFormats(): string[] {
  const formatIds = new Set<string>();
  for (const renderer of renderers.values()) {
    formatIds.add(renderer.formatId);
  }
  for (const validator of validators.keys()) {
    formatIds.add(validator);
  }
  return [...formatIds].sort();
}
