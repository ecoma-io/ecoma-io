import type { SourceRef } from '../domain/types';

export function sourceRefKind(ref: SourceRef): string {
  return ref.kind;
}

export function sourceRefPath(ref: SourceRef): string | undefined {
  return 'path' in ref && typeof ref.path === 'string' ? ref.path : undefined;
}
