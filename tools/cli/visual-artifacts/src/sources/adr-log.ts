import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { fingerprint } from '../domain/canonical';
import { ADR_UNPARSED } from '../domain/codes';
import { ArtifactError } from '../domain/errors';
import type {
  TimelineEvent,
  TimelineEventStatus,
  TimelinePayload,
} from '../domain/types/timeline';
import { timelineArtifactType } from '../domain/types/timeline';
import type {
  AdapterContext,
  AdapterOutput,
  Finding,
  SourceAdapter,
  SourceRef,
} from '../domain/types';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';
import { sourceRefKind, sourceRefPath } from './source-ref';

export const ADR_STATUS_VALUES: readonly TimelineEventStatus[] = [
  'proposed',
  'accepted',
  'superseded',
  'deprecated',
  'rejected',
];

export interface ParsedAdr {
  readonly id: string;
  readonly date: string;
  readonly title: string;
  readonly status: TimelineEventStatus;
}

function slugifyId(fileName: string): string {
  const base = fileName.replace(/\.md$/u, '').toLowerCase();
  const slug = base.replaceAll(/[^a-z0-9]+/gu, '-').replaceAll(/^-+|-+$/gu, '');
  return slug === '' ? 'adr' : slug;
}

export function parseAdrMarkdown(
  fileName: string,
  content: string,
): ParsedAdr | undefined {
  const heading = content.match(/^#\s+(.+)$/mu);
  const status = content.match(/^[ \t]*[-*][ \t]*Status:[ \t]*(\S+)[ \t]*$/im);
  const date = content.match(
    /^[ \t]*[-*][ \t]*Date:[ \t]*([0-9]{4}-[0-9]{2}-[0-9]{2})[ \t]*$/im,
  );
  if (heading === null || status === null || date === null) {
    return undefined;
  }
  const statusValue = status[1]?.toLowerCase();
  if (
    statusValue === undefined ||
    !ADR_STATUS_VALUES.includes(statusValue as TimelineEventStatus)
  ) {
    return undefined;
  }
  return {
    id: slugifyId(fileName),
    date: date[1] ?? '',
    title: (heading[1] ?? '').trim(),
    status: statusValue as TimelineEventStatus,
  };
}

function adrFiles(directory: string): string[] {
  return readdirSync(directory)
    .filter((entry) => entry.toLowerCase().endsWith('.md'))
    .filter((entry) => statSync(join(directory, entry)).isFile())
    .sort();
}

function buildPayload(events: readonly TimelineEvent[]): TimelinePayload {
  return {
    title: 'Architecture Decision Records',
    ontology: 'architecture-decisions',
    events: [...events].sort(
      (left, right) =>
        left.date.localeCompare(right.date) ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    ),
  };
}

export const adrLogSourceAdapter: SourceAdapter = {
  sourceType: 'adr-log',
  sourceArgument: 'file',
  artifactTypeIds: ['timeline'],
  load(ref: SourceRef, context: AdapterContext): Promise<AdapterOutput> {
    const kind = sourceRefKind(ref);
    if (kind !== 'adr-log') {
      throw new ArtifactError(
        `source adapter adr-log requires a source ref of kind adr-log, got ${kind}`,
      );
    }
    const refPath = sourceRefPath(ref);
    if (refPath === undefined) {
      throw new ArtifactError(
        'source adapter adr-log requires a source ref with a "path" field',
      );
    }
    const directory = resolve(context.workspaceRoot, refPath);
    const findings: Finding[] = [];
    const events: TimelineEvent[] = [];
    let files: string[];
    try {
      files = adrFiles(directory);
    } catch (error) {
      throw new ArtifactError(
        `cannot read adr directory ${directory}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    for (const fileName of files) {
      const content = readFileSync(join(directory, fileName), 'utf8');
      const parsed = parseAdrMarkdown(fileName, content);
      if (parsed === undefined) {
        findings.push({
          code: ADR_UNPARSED,
          severity: 'warning',
          path: fileName,
          message: `ADR file ${fileName} does not match the expected ADR headings (title, Status, Date); skipped`,
        });
        continue;
      }
      events.push({
        id: parsed.id,
        date: parsed.date,
        title: parsed.title,
        status: parsed.status,
        refs: [{ kind: 'file', ref: fileName, path: fileName }],
      });
    }
    const payload = buildPayload(events);
    return Promise.resolve({
      payload: {
        schema_version: SUPPORTED_SCHEMA_VERSION,
        artifact_type: timelineArtifactType.typeId,
        payload,
      },
      fingerprint: fingerprint(payload),
      provenance: { sourceType: 'adr-log', ref },
      findings,
    });
  },
};
