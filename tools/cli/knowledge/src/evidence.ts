import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  sourceFingerprint,
  type KnowledgeArtifact,
} from '@workspace/knowledge-model';
import { parse as parseYaml } from 'yaml';
import {
  artifactFingerprint,
  knowledgePaths,
  loadCanonical,
  resolveContainedFile,
  sourceEntries,
  writeYaml,
} from './workspace.ts';
import type { SourceEntry } from './workspace.ts';

export interface RecordedTest {
  readonly name: string;
  readonly status: string;
}

export interface EvidenceRecord {
  readonly artifactId: string;
  readonly project: string;
  readonly commit: string;
  readonly recordedAt: string;
  readonly command: string;
  readonly exitCode: number;
  readonly artifactSha256: string;
  readonly outputSha256: string;
  readonly sources?: readonly SourceEntry[];
  readonly evidenceSha256: string;
  readonly tests: readonly RecordedTest[];
}

export interface EvidenceCheck {
  readonly fresh: boolean;
  readonly reasons: readonly string[];
}

export interface EvidenceAuditEntry extends EvidenceCheck {
  readonly id: string;
}

export interface EvidenceAudit {
  readonly fresh: boolean;
  readonly checks: readonly EvidenceAuditEntry[];
}

export function checkAllEvidence(root: string): EvidenceAudit {
  const canonical = loadCanonical(root);
  const checks = canonical.artifacts
    .filter((artifact) => artifact.kind === 'verification')
    .map((artifact): EvidenceAuditEntry => {
      const file = canonical.files.get(artifact.id);
      const check =
        file === undefined
          ? { fresh: false, reasons: ['Artifact file is not loaded.'] }
          : checkEvidence(root, artifact, file);
      return { id: artifact.id, ...check };
    })
    .sort((left, right) => left.id.localeCompare(right.id));
  return { fresh: checks.every((check) => check.fresh), checks };
}

export interface VerificationManifest {
  readonly project: string;
  readonly runner: 'vitest';
  readonly config: string;
  readonly testNames: readonly string[];
}

export function summarizeVitestReport(report: unknown): RecordedTest[] {
  if (
    typeof report !== 'object' ||
    report === null ||
    !('testResults' in report) ||
    !Array.isArray(report.testResults)
  ) {
    throw new Error('Vitest report has no testResults array.');
  }
  const tests: RecordedTest[] = [];
  for (const result of (report as { testResults: unknown[] }).testResults) {
    if (
      typeof result !== 'object' ||
      result === null ||
      !('assertionResults' in result)
    ) {
      throw new Error('Vitest result has no assertionResults array.');
    }
    const assertions = result.assertionResults;
    if (!Array.isArray(assertions)) {
      throw new Error('Vitest assertionResults is not an array.');
    }
    for (const assertion of assertions) {
      if (
        typeof assertion !== 'object' ||
        assertion === null ||
        typeof (assertion as { title?: unknown }).title !== 'string' ||
        typeof (assertion as { status?: unknown }).status !== 'string'
      ) {
        throw new Error('Vitest assertion has no title and status.');
      }
      const value = assertion as {
        title: string;
        fullName?: string;
        status: string;
      };
      const name =
        typeof value.fullName === 'string' && value.fullName.length > 0
          ? value.fullName
          : value.title;
      tests.push({ name, status: value.status });
      if (value.fullName !== undefined && value.fullName !== value.title) {
        tests.push({ name: value.title, status: value.status });
      }
    }
  }
  return tests;
}

export function evidenceFile(root: string, artifactId: string): string {
  return join(
    knowledgePaths(root).evidence,
    `${artifactId.replaceAll(':', '-')}.yaml`,
  );
}

export function currentCommit(root: string): string {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  );
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
      cwd: root,
      env,
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'unknown';
  }
}

export interface RunnerOutcome {
  readonly exitCode: number;
}

export type VerificationRunner = (
  command: readonly string[],
  root: string,
  outputFile: string,
) => RunnerOutcome;

const spawnRunner: VerificationRunner = (command, root) => {
  try {
    execFileSync(command[0] ?? 'pnpm', command.slice(1), {
      cwd: root,
      stdio: 'ignore',
    });
    return { exitCode: 0 };
  } catch (error) {
    return {
      exitCode:
        typeof (error as { status?: unknown }).status === 'number'
          ? (error as { status: number }).status
          : 1,
    };
  }
};

export function recordEvidence(
  root: string,
  artifact: KnowledgeArtifact,
  artifactFile: string,
  run: VerificationRunner = spawnRunner,
  changedAt = new Date(),
): EvidenceRecord {
  const manifest = artifact.verification;
  if (artifact.kind !== 'verification' || manifest === undefined) {
    throw new Error(
      `Artifact "${artifact.id}" is not a verification artifact.`,
    );
  }
  if (artifact.status !== 'approved') {
    throw new Error(
      `Artifact "${artifact.id}" must be approved before evidence is recorded.`,
    );
  }

  const directory = mkdtempSync(join(tmpdir(), 'knowledge-evidence-'));
  const outputFile = join(directory, 'vitest.json');
  const command = [
    'pnpm',
    'exec',
    'vitest',
    'run',
    '--config',
    manifest.config,
    '--reporter=json',
    `--outputFile=${outputFile}`,
  ];
  const { exitCode } = run(command, root, outputFile);

  try {
    if (!existsSync(outputFile)) {
      throw new Error('The verification runner produced no JSON report.');
    }
    if (exitCode !== 0) {
      throw new Error(
        `The verification runner exited with code ${exitCode}; evidence is not recorded for a failing run.`,
      );
    }
    const raw = readFileSync(outputFile, 'utf8');
    const tests = summarizeVitestReport(JSON.parse(raw));
    for (const required of manifest.testNames) {
      const matches = tests.filter((test) => test.name === required);
      if (matches.length === 0) {
        throw new Error(
          `Required test "${required}" is missing from the runner report.`,
        );
      }
      if (matches.length > 1) {
        throw new Error(
          `Required test "${required}" is ambiguous in the runner report.`,
        );
      }
      if (matches[0]?.status !== 'passed') {
        throw new Error(
          `Required test "${required}" did not pass (status "${matches[0]?.status ?? 'unknown'}").`,
        );
      }
    }

    const record: EvidenceRecord = {
      artifactId: artifact.id,
      project: manifest.project,
      commit: currentCommit(root),
      recordedAt: changedAt.toISOString(),
      command: command.join(' '),
      exitCode,
      artifactSha256: artifactFingerprint(artifactFile),
      outputSha256: sourceFingerprint(raw),
      sources: sourceEntries(root, artifact),
      evidenceSha256: '',
      tests,
    };
    const sealed = { ...record, evidenceSha256: seal(record) };
    writeYaml(evidenceFile(root, artifact.id), sealed);
    return sealed;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function checkEvidence(
  root: string,
  artifact: KnowledgeArtifact,
  artifactFile: string,
): EvidenceCheck {
  const file = evidenceFile(root, artifact.id);
  if (!existsSync(file)) {
    return { fresh: false, reasons: ['No evidence recorded.'] };
  }
  const parsed = parseYaml(readFileSync(file, 'utf8')) as EvidenceRecord;
  const reasons: string[] = [];
  if (seal(parsed) !== parsed.evidenceSha256) {
    reasons.push('Evidence file hash does not match its content.');
  }
  if (parsed.artifactId !== artifact.id) {
    reasons.push('Evidence belongs to another artifact.');
  }
  if (parsed.artifactSha256 !== artifactFingerprint(artifactFile)) {
    reasons.push('Artifact changed after the evidence was recorded.');
  }
  for (const source of parsed.sources ?? []) {
    let freshSource: boolean;
    try {
      const file = resolveContainedFile(root, source.path);
      freshSource =
        sourceFingerprint(readFileSync(file, 'utf8')) === source.sha256;
    } catch {
      freshSource = false;
    }
    if (!freshSource) {
      reasons.push(
        `Mapped source "${source.path}" changed after the evidence was recorded.`,
      );
    }
  }
  const manifest = artifact.verification;
  for (const required of manifest?.testNames ?? []) {
    const matches = parsed.tests.filter((test) => test.name === required);
    if (matches.length !== 1 || matches[0]?.status !== 'passed') {
      reasons.push(`Evidence does not prove test "${required}".`);
    }
  }
  return { fresh: reasons.length === 0, reasons };
}

function seal(record: EvidenceRecord): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        artifactId: record.artifactId,
        project: record.project,
        commit: record.commit,
        recordedAt: record.recordedAt,
        command: record.command,
        exitCode: record.exitCode,
        artifactSha256: record.artifactSha256,
        outputSha256: record.outputSha256,
        sources: record.sources,
        tests: record.tests,
      }),
      'utf8',
    )
    .digest('hex');
}
