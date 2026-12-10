import {
  errorMessage,
  gitEnv,
  run,
  type RunResult,
  type RunResultWithText,
} from '@workspace/process';

import { fingerprint } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import type { TimelineEvent, TimelinePayload } from '../domain/types/timeline';
import { timelineArtifactType } from '../domain/types/timeline';
import type { AdapterContext, SourceAdapter, SourceRef } from '../domain/types';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';
import { sourceRefKind } from './source-ref';

export const GIT_HISTORY_TIMEOUT_MS = 60_000;

export interface GitCommitLine {
  readonly sha: string;
  readonly date: string;
  readonly subject: string;
}

export function parseGitLog(stdout: string): GitCommitLine[] {
  const commits: GitCommitLine[] = [];
  for (const line of stdout.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    const [sha = '', date = '', subject = ''] = line.split('\t');
    if (
      !/^[0-9a-f]{7,64}$/u.test(sha) ||
      !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u.test(date)
    ) {
      throw new ArtifactError(`unexpected git log line: ${line.slice(0, 120)}`);
    }
    commits.push({ sha, date, subject });
  }
  return commits;
}

export function mapGitHistory(
  commits: readonly GitCommitLine[],
): TimelinePayload {
  const events: TimelineEvent[] = commits.map((commit) => ({
    id: `commit-${commit.sha.slice(0, 12)}`,
    date: commit.date,
    title: commit.subject,
    refs: [{ kind: 'commit', ref: commit.sha }],
  }));
  return {
    title: 'Repository Development History',
    ontology: 'development-history',
    events: [...events].sort(
      (left, right) =>
        left.date.localeCompare(right.date) ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    ),
  };
}

function describeRunFailure(result: RunResult, timeoutMs: number): string {
  if (result.spawnError !== undefined) {
    return `could not spawn git: ${result.spawnError.message}`;
  }
  if (result.timedOut) {
    return `command timed out after ${timeoutMs} ms`;
  }
  const stderr = result.stderr.trim();
  return `exit code ${result.status === null ? 'null' : result.status}${stderr === '' ? '' : `: ${stderr}`}`;
}

export const gitHistorySourceAdapter: SourceAdapter = {
  sourceType: 'git-history',
  sourceArgument: 'none',
  artifactTypeIds: ['timeline'],
  async load(ref: SourceRef, context: AdapterContext) {
    const kind = sourceRefKind(ref);
    if (kind !== 'git-history') {
      throw new ArtifactError(
        `source adapter git-history requires a source ref of kind git-history, got ${kind}`,
      );
    }
    const timeoutMs = Number.parseInt(
      process.env.GIT_HISTORY_TIMEOUT_MS ?? '',
      10,
    );
    const effectiveTimeout =
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? timeoutMs
        : GIT_HISTORY_TIMEOUT_MS;
    let result: RunResultWithText;
    try {
      result = await run(
        ['git', 'log', '--date=short', '--pretty=format:%H%x09%ad%x09%s'],
        {
          cwd: context.workspaceRoot,
          env: gitEnv(),
          timeoutMs: effectiveTimeout,
        },
      );
    } catch (error) {
      throw new ArtifactError(`git log command failed: ${errorMessage(error)}`);
    }
    if (
      result.timedOut ||
      result.spawnError !== undefined ||
      result.status !== 0
    ) {
      throw new ArtifactError(
        `git log command failed: ${describeRunFailure(result, effectiveTimeout)}`,
      );
    }
    const payload = mapGitHistory(parseGitLog(result.stdout));
    return {
      payload: {
        schema_version: SUPPORTED_SCHEMA_VERSION,
        artifact_type: timelineArtifactType.typeId,
        payload,
      },
      fingerprint: fingerprint(payload),
      provenance: { sourceType: 'git-history', ref },
    };
  },
};
