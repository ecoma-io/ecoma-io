declare const semanticIdBrand: unique symbol;

export type SemanticId = string & { readonly [semanticIdBrand]: true };

export const semanticIdKinds = [
  'bounded-context',
  'subdomain',
  'aggregate',
  'entity',
  'value-object',
  'invariant',
  'port',
  'module',
  'domain-event',
  'domain-service',
  'use-case',
  'command',
  'query',
  'architecture-decision',
  'layer-contract',
  'assumption',
  'hot-spot',
  'verification',
  'domain-vision',
  'context-relationship',
  'term',
  'scenario',
  'business-rule',
  'pivotal-event',
  'service',
  'infrastructure',
] as const;

export type SemanticIdKind = (typeof semanticIdKinds)[number];

export interface SemanticIdParts {
  readonly context: string;
  readonly kind: SemanticIdKind;
  readonly name: string;
}

const segmentPattern = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

export function semanticId(
  context: string,
  kind: SemanticIdKind,
  name: string,
): SemanticId {
  assertSegment('context', context);
  assertSegment('name', name);
  return `${context}:${kind}:${name}` as SemanticId;
}

export function parseSemanticId(value: string): SemanticIdParts | undefined {
  const match = /^([^:]+):([^:]+):([^:]+)$/.exec(value);
  if (match === null) {
    return undefined;
  }
  const context = match[1];
  const kind = match[2];
  const name = match[3];
  if (context === undefined || kind === undefined || name === undefined) {
    return undefined;
  }
  if (!segmentPattern.test(context) || !segmentPattern.test(name)) {
    return undefined;
  }
  if (!(semanticIdKinds as readonly string[]).includes(kind)) {
    return undefined;
  }
  return { context, kind: kind as SemanticIdKind, name };
}

export function isSemanticId(value: string): value is SemanticId {
  return parseSemanticId(value) !== undefined;
}

function assertSegment(label: string, value: string): void {
  if (!segmentPattern.test(value)) {
    throw new TypeError(
      `${label} must be kebab-case and start with a letter, got "${value}".`,
    );
  }
}
