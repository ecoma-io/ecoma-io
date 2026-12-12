import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkAllEvidence,
  checkEvidence,
  currentCommit,
  evidenceFile,
  recordEvidence,
  summarizeVitestReport,
} from '../src/evidence.ts';
import {
  adoptBaseline,
  adoptedBaselineName,
  adoptionStatus,
  createBaseline,
  baselineSummary,
  latestBaselineName,
  verifyBaseline,
} from '../src/baseline.ts';
import {
  linkRelation,
  linkSource,
  proposeArtifact,
  reconcile,
} from '../src/proposals.ts';
import {
  artifactFingerprint,
  graphSummary,
  knowledgePaths,
  loadCanonical,
  loadProposals,
  locateArtifact,
  resolveRoot,
  yamlFiles,
  writeYaml,
} from '../src/workspace.ts';
import type { KnowledgeArtifact } from '@workspace/knowledge-model';

const temporary: string[] = [];

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'knowledge-cli-'));
  temporary.push(root);
  return root;
}

afterEach(() => {
  while (temporary.length > 0) {
    const root = temporary.pop();
    if (root !== undefined) {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

function artifact(
  overrides: Partial<KnowledgeArtifact> = {},
): KnowledgeArtifact {
  return {
    id: 'identity:aggregate:otp-challenge',
    kind: 'aggregate',
    title: 'OTP Challenge',
    context: 'identity',
    status: 'approved',
    summary: 'Aggregate summary.',
    relations: [],
    sourceMappings: [
      {
        role: 'aggregate-root',
        path: 'contexts/identity/business/src/otp-challenge.ts',
        symbol: 'OtpChallenge',
      },
    ],
    provenance: {
      origin: 'authored',
      author: 'john',
      createdAt: '2026-12-10',
      approval: { approvedBy: 'john', approvedAt: '2026-12-10' },
    },
    ...overrides,
  };
}

function writeCanonical(
  root: string,
  value: KnowledgeArtifact,
  fileName = `${value.id.replaceAll(':', '-')}.yaml`,
): string {
  const file = join(knowledgePaths(root).artifacts, 'identity', fileName);
  writeYaml(file, value);
  return file;
}

function writeSource(root: string): void {
  const file = join(root, 'contexts/identity/business/src/otp-challenge.ts');
  mkdirSync(join(root, 'contexts/identity/business/src'), { recursive: true });
  writeFileSync(file, 'export class OtpChallenge {}\n', 'utf8');
}

describe('loadCanonical', () => {
  it('reports invalid YAML, schema and semantic findings', () => {
    const root = workspace();
    const paths = knowledgePaths(root);
    writeYaml(join(paths.artifacts, 'invalid.yaml'), 'id: [unclosed');
    writeYaml(join(paths.artifacts, 'shape.yaml'), { id: 42 });
    writeYaml(
      join(paths.artifacts, 'semantic.yaml'),
      artifact({ id: 'identity:value-object:otp-challenge' }),
    );

    const loaded = loadCanonical(root);

    expect(loaded.artifacts).toHaveLength(0);
    expect(loaded.findings.map((finding) => finding.message)).toContain(
      'Artifact kind "aggregate" does not match id kind "value-object".',
    );
    expect(loaded.findings.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects duplicate ids and keeps the first artifact', () => {
    const root = workspace();
    writeCanonical(root, artifact());
    writeCanonical(root, artifact({ title: 'Second copy' }), 'copy.yaml');

    const loaded = loadCanonical(root);

    expect(loaded.artifacts).toHaveLength(1);
    expect(
      loaded.findings.some((finding) => finding.message.includes('Duplicate')),
    ).toBe(true);
  });
});

describe('summarizeVitestReport', () => {
  it('reads titles, full names and statuses', () => {
    const tests = summarizeVitestReport({
      testResults: [
        {
          assertionResults: [
            {
              title: 'verifies once',
              fullName: 'identity slice > verifies once',
              status: 'passed',
            },
            { title: 'rejects replay', status: 'failed' },
          ],
        },
      ],
    });

    expect(tests).toEqual([
      { name: 'identity slice > verifies once', status: 'passed' },
      { name: 'verifies once', status: 'passed' },
      { name: 'rejects replay', status: 'failed' },
    ]);
  });

  it.each([
    ['missing testResults', {}, 'has no testResults array'],
    [
      'non-array testResults',
      { testResults: 'nope' },
      'has no testResults array',
    ],
    [
      'missing assertionResults',
      { testResults: [{}] },
      'has no assertionResults array',
    ],
    [
      'non-array assertionResults',
      { testResults: [{ assertionResults: 'nope' }] },
      'assertionResults is not an array',
    ],
    [
      'malformed assertion',
      { testResults: [{ assertionResults: [{ title: 'x' }] }] },
      'assertion has no title and status',
    ],
  ])('fails closed on %s', (_case, report, message) => {
    expect(() => summarizeVitestReport(report)).toThrow(message);
  });
});

describe('checkEvidence', () => {
  it('fails closed when no evidence exists', () => {
    const root = workspace();
    const file = writeCanonical(root, artifact());

    const check = checkEvidence(
      root,
      loadCanonical(root).artifacts[0] as KnowledgeArtifact,
      file,
    );

    expect(check).toEqual({ fresh: false, reasons: ['No evidence recorded.'] });
  });

  it('detects tampered evidence', () => {
    const root = workspace();
    const file = writeCanonical(root, artifact());
    const storedFile = evidenceFile(root, 'identity:aggregate:otp-challenge');
    writeYaml(storedFile, {
      artifactId: 'identity:aggregate:otp-challenge',
      project: 'identity-slice-e2e',
      commit: 'unknown',
      recordedAt: '2026-12-10T00:00:00.000Z',
      command: 'vitest',
      exitCode: 0,
      artifactSha256: artifactFingerprint(file),
      outputSha256: 'output',
      evidenceSha256: 'tampered',
      tests: [{ name: 'verifies once', status: 'passed' }],
    });

    const check = checkEvidence(
      root,
      loadCanonical(root).artifacts[0] as KnowledgeArtifact,
      file,
    );

    expect(check.fresh).toBe(false);
    expect(check.reasons).toContain(
      'Evidence file hash does not match its content.',
    );
  });
});

describe('checkAllEvidence', () => {
  const verification = artifact({
    id: 'identity:verification:otp-lifecycle',
    kind: 'verification',
    title: 'OTP lifecycle',
    sourceMappings: [],
    verification: {
      project: 'identity-slice-e2e',
      runner: 'vitest',
      config: 'e2e/identity-slice/vitest.config.mts',
      testNames: ['verifies once'],
    },
  });

  it('is fresh when canonical knowledge has no verification artifact', () => {
    const root = workspace();
    writeCanonical(root, artifact());

    expect(checkAllEvidence(root)).toEqual({ fresh: true, checks: [] });
  });

  it('fails closed when a verification artifact has no evidence', () => {
    const root = workspace();
    writeCanonical(root, verification);

    expect(checkAllEvidence(root)).toEqual({
      fresh: false,
      checks: [
        {
          id: 'identity:verification:otp-lifecycle',
          fresh: false,
          reasons: ['No evidence recorded.'],
        },
      ],
    });
  });
});

describe('currentCommit', () => {
  it('ignores inherited git environment when the root is not a repository', () => {
    const root = workspace();
    const gitDir = process.env.GIT_DIR;
    process.env.GIT_DIR = root;
    try {
      expect(currentCommit(root)).toBe('unknown');
    } finally {
      if (gitDir === undefined) {
        delete process.env.GIT_DIR;
      } else {
        process.env.GIT_DIR = gitDir;
      }
    }
  });
});

describe('latestBaselineName', () => {
  it('returns the newest baseline by creation time', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(root, artifact());
    createBaseline(root, 'old', new Date('2026-12-09T00:00:00.000Z'));
    createBaseline(root, 'recent', new Date('2026-12-10T00:00:00.000Z'));

    expect(latestBaselineName(root)).toBe('recent');
  });

  it('fails when no baseline exists', () => {
    const root = workspace();

    expect(() => latestBaselineName(root)).toThrow(
      'No baseline exists in know/baselines.',
    );
  });
});

describe('baseline', () => {
  it('creates an immutable baseline and detects drift', () => {
    const root = workspace();
    writeSource(root);
    const file = writeCanonical(root, artifact());

    const baseline = createBaseline(
      root,
      'v1',
      new Date('2026-12-10T00:00:00.000Z'),
    );
    expect(baseline.followUps).toEqual([
      'Phase 3: split baselines and adoption per engagement before expert scale.',
    ]);
    expect(verifyBaseline(root, 'v1')).toEqual({
      ok: true,
      added: [],
      removed: [],
      changed: [],
      ownedDrift: [],
      evidenceStale: [],
      problems: [],
    });
    expect(() => createBaseline(root, 'v1')).toThrow('immutable');

    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'Aggregate summary.',
        'Changed summary.',
      ),
      'utf8',
    );
    expect(verifyBaseline(root, 'v1')).toMatchObject({
      ok: false,
      changed: [baseline.artifacts[0]?.id],
    });

    rmSync(file);
    const afterRemoval = verifyBaseline(root, 'v1');
    expect(afterRemoval.removed).toEqual([baseline.artifacts[0]?.id]);

    writeCanonical(
      root,
      artifact({ id: 'identity:value-object:email', kind: 'value-object' }),
    );
    expect(verifyBaseline(root, 'v1').added).toEqual([
      'identity:value-object:email',
    ]);
  });

  it('skips superseded verifications when collecting evidence', () => {
    const root = workspace();
    const spec = {
      project: 'identity-slice-e2e',
      runner: 'vitest' as const,
      config: 'e2e/identity-slice/vitest.config.mts',
      testNames: ['verifies once'],
    };
    const superseded = artifact({
      id: 'identity:verification:otp-lifecycle',
      kind: 'verification',
      title: 'OTP lifecycle',
      status: 'superseded',
      supersededBy: 'identity:verification:otp-lifecycle-v2',
      sourceMappings: [],
      verification: spec,
    });
    const successor = artifact({
      id: 'identity:verification:otp-lifecycle-v2',
      kind: 'verification',
      title: 'OTP lifecycle v2',
      relations: [
        { type: 'replaces', target: 'identity:verification:otp-lifecycle' },
      ],
      sourceMappings: [],
      verification: spec,
    });
    const supersededFile = writeCanonical(root, superseded);
    const successorFile = writeCanonical(
      root,
      successor,
      'otp-lifecycle-v2.yaml',
    );

    expect(() => createBaseline(root, 'v1')).toThrow(
      'Verification "identity:verification:otp-lifecycle-v2" has no fresh evidence',
    );

    const record = recordEvidence(
      root,
      successor,
      successorFile,
      (_command, _root, outputFile) => {
        writeFileSync(
          outputFile,
          JSON.stringify({
            testResults: [
              {
                assertionResults: [
                  { title: 'verifies once', status: 'passed' },
                ],
              },
            ],
          }),
          'utf8',
        );
        return { exitCode: 0 };
      },
      new Date('2026-12-10T00:00:00.000Z'),
    );

    const baseline = createBaseline(root, 'v1');
    expect(baseline.evidence).toEqual([
      {
        artifactId: 'identity:verification:otp-lifecycle-v2',
        evidenceSha256: record.evidenceSha256,
      },
    ]);
    expect(checkEvidence(root, superseded, supersededFile).fresh).toBe(false);
    expect(verifyBaseline(root, 'v1').ok).toBe(true);
  });

  it('detects drift in mapped source files', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(root, artifact());
    const baseline = createBaseline(root, 'v1');

    expect(baseline.artifacts[0]?.sources).toHaveLength(1);
    expect(baseline.artifacts[0]?.sources?.[0]?.path).toBe(
      'contexts/identity/business/src/otp-challenge.ts',
    );

    writeFileSync(
      join(root, 'contexts/identity/business/src/otp-challenge.ts'),
      'export class OtpChallenge { readonly extra = true; }\n',
      'utf8',
    );

    expect(verifyBaseline(root, 'v1')).toMatchObject({
      ok: false,
      changed: ['identity:aggregate:otp-challenge'],
    });
  });

  it('fails closed when canonical knowledge has findings', () => {
    const root = workspace();
    writeSource(root);
    const file = writeCanonical(root, artifact());
    createBaseline(root, 'v1');
    writeFileSync(file, 'id: [unclosed', 'utf8');

    const verification = verifyBaseline(root, 'v1');
    expect(verification.ok).toBe(false);
    expect(verification.problems).toContain(
      'Canonical knowledge has 1 validation finding(s).',
    );
  });

  it('rejects baseline names that escape the baseline directory', () => {
    const root = workspace();

    expect(() => createBaseline(root, '../evil')).toThrow('is invalid');
  });

  it('rejects unresolved relations and unknown baselines', () => {
    const root = workspace();
    writeCanonical(
      root,
      artifact({
        relations: [
          { type: 'references', target: 'identity:value-object:missing' },
        ],
      }),
    );

    expect(() => createBaseline(root, 'v1')).toThrow('unresolved relations');
    expect(() => verifyBaseline(root, 'v1')).toThrow('does not exist');
  });
});

describe('reconcile', () => {
  it('proposes drift without editing the canonical artifact', () => {
    const root = workspace();
    writeSource(root);
    const file = writeCanonical(root, artifact());
    const before = readFileSync(file, 'utf8');

    const result = reconcile(root);

    expect(result.findings).toEqual([]);
    expect(result.proposals).toEqual([]);

    writeFileSync(
      join(root, 'contexts/identity/business/src/otp-challenge.ts'),
      'export class Renamed {}\n',
      'utf8',
    );
    const drifted = reconcile(root);

    expect(drifted.findings).toEqual([
      {
        artifactId: 'identity:aggregate:otp-challenge',
        path: 'contexts/identity/business/src/otp-challenge.ts',
        symbol: 'OtpChallenge',
        problem: 'missing-symbol',
      },
    ]);
    expect(drifted.proposals).toHaveLength(1);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(readFileSync(drifted.proposals[0] as string, 'utf8')).toContain(
      'status: proposed',
    );
    expect(reconcile(root).proposals).toEqual([]);
  });

  it('reports an escaping stored path as missing-file drift', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(
      root,
      artifact({
        sourceMappings: [
          {
            role: 'aggregate-root',
            path: '../../outside/secret.ts',
            symbol: 'Secret',
          },
        ],
      }),
    );

    const drifted = reconcile(root);

    expect(drifted.findings).toEqual([
      {
        artifactId: 'identity:aggregate:otp-challenge',
        path: '../../outside/secret.ts',
        symbol: 'Secret',
        problem: 'missing-file',
      },
    ]);
    expect(drifted.proposals).toHaveLength(1);
  });
});

describe('recordEvidence preconditions', () => {
  it('rejects non-verification artifacts and unapproved verification', () => {
    const root = workspace();
    const file = writeCanonical(root, artifact());

    expect(() => recordEvidence(root, artifact(), file)).toThrow(
      'is not a verification artifact',
    );

    const verification = artifact({
      id: 'identity:verification:otp',
      kind: 'verification',
      status: 'proposed',
      provenance: {
        origin: 'generated',
        author: 'knowledge-cli',
        createdAt: '2026-12-10',
        approval: null,
      },
      verification: {
        project: 'identity-slice-e2e',
        runner: 'vitest',
        config: 'e2e/identity-slice/vitest.config.mts',
        testNames: ['verifies once'],
      },
    });
    expect(() =>
      recordEvidence(
        root,
        verification,
        join(root, 'know/artifacts/verification.yaml'),
      ),
    ).toThrow('must be approved before evidence is recorded');
  });
});

describe('recordEvidence', () => {
  const verification = artifact({
    id: 'identity:verification:otp-lifecycle',
    kind: 'verification',
    title: 'OTP lifecycle',
    sourceMappings: [],
    verification: {
      project: 'identity-slice-e2e',
      runner: 'vitest',
      config: 'e2e/identity-slice/vitest.config.mts',
      testNames: ['verifies once'],
    },
  });

  function runner(assertions: unknown[]) {
    return (
      _command: readonly string[],
      _root: string,
      outputFile: string,
    ): { exitCode: number } => {
      writeFileSync(
        outputFile,
        JSON.stringify({ testResults: [{ assertionResults: assertions }] }),
        'utf8',
      );
      return { exitCode: 0 };
    };
  }

  function evidenceError(assertions: unknown[], expected: string): void {
    const root = workspace();
    const file = writeCanonical(root, verification);

    expect(() =>
      recordEvidence(root, verification, file, runner(assertions)),
    ).toThrow(expected);
  }

  it('records sealed evidence that baselines accept and re-verify', () => {
    const root = workspace();
    const file = writeCanonical(root, verification);

    const record = recordEvidence(
      root,
      verification,
      file,
      runner([{ title: 'verifies once', status: 'passed' }]),
      new Date('2026-12-10T00:00:00.000Z'),
    );

    expect(record).toMatchObject({
      artifactId: 'identity:verification:otp-lifecycle',
      project: 'identity-slice-e2e',
      commit: 'unknown',
      exitCode: 0,
      tests: [{ name: 'verifies once', status: 'passed' }],
    });
    expect(record.evidenceSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(checkEvidence(root, verification, file)).toEqual({
      fresh: true,
      reasons: [],
    });
    expect(
      createBaseline(root, 'v1', new Date('2026-12-10T00:00:00.000Z')),
    ).toMatchObject({
      evidence: [
        {
          artifactId: 'identity:verification:otp-lifecycle',
          evidenceSha256: record.evidenceSha256,
        },
      ],
    });
    expect(verifyBaseline(root, 'v1').ok).toBe(true);

    writeYaml(evidenceFile(root, verification.id), {
      ...record,
      artifactSha256: 'changed-after-recording',
    });
    expect(verifyBaseline(root, 'v1').evidenceStale).toEqual([
      'identity:verification:otp-lifecycle',
    ]);
  });

  it('fails when the runner produces no report', () => {
    const root = workspace();
    const file = writeCanonical(root, verification);

    expect(() =>
      recordEvidence(root, verification, file, () => ({ exitCode: 1 })),
    ).toThrow('produced no JSON report');
  });

  it('fails when the runner exits non-zero despite a report', () => {
    const root = workspace();
    const file = writeCanonical(root, verification);

    expect(() =>
      recordEvidence(
        root,
        verification,
        file,
        (_command, _root, outputFile) => {
          writeFileSync(
            outputFile,
            JSON.stringify({ testResults: [{ assertionResults: [] }] }),
            'utf8',
          );
          return { exitCode: 2 };
        },
      ),
    ).toThrow('exited with code 2');
  });

  it('invalidates evidence when a mapped source changes', () => {
    const root = workspace();
    writeSource(root);
    const linked = artifact({
      ...verification,
      sourceMappings: [
        {
          role: 'implementation',
          path: 'contexts/identity/business/src/otp-challenge.ts',
          symbol: 'OtpChallenge',
        },
      ],
    });
    const file = writeCanonical(root, linked);

    recordEvidence(
      root,
      linked,
      file,
      runner([{ title: 'verifies once', status: 'passed' }]),
    );
    expect(checkEvidence(root, linked, file).fresh).toBe(true);

    writeFileSync(
      join(root, 'contexts/identity/business/src/otp-challenge.ts'),
      'export class OtpChallenge { readonly extra = true; }\n',
      'utf8',
    );
    expect(checkEvidence(root, linked, file).reasons).toContain(
      'Mapped source "contexts/identity/business/src/otp-challenge.ts" changed after the evidence was recorded.',
    );
  });

  it('fails when a required test is missing', () => {
    evidenceError(
      [{ title: 'other test', status: 'passed' }],
      'Required test "verifies once" is missing',
    );
  });

  it('fails when a required test is ambiguous', () => {
    evidenceError(
      [
        { title: 'verifies once', status: 'passed' },
        { title: 'verifies once', status: 'passed' },
      ],
      'Required test "verifies once" is ambiguous',
    );
  });

  it('fails when a required test did not pass', () => {
    evidenceError(
      [{ title: 'verifies once', status: 'failed' }],
      'Required test "verifies once" did not pass',
    );
  });
});

describe('baseline evidence', () => {
  it('flags evidence entries whose artifacts or records disappeared', () => {
    const root = workspace();
    const file = writeCanonical(root, artifact());
    writeYaml(join(knowledgePaths(root).baselines, 'v-evidence.yaml'), {
      name: 'v-evidence',
      createdAt: '2026-12-10T00:00:00.000Z',
      commit: 'unknown',
      graphSha256: 'graph',
      artifacts: [
        {
          id: 'identity:aggregate:otp-challenge',
          sha256: artifactFingerprint(file),
        },
      ],
      evidence: [
        {
          artifactId: 'identity:aggregate:otp-challenge',
          evidenceSha256: 'abc',
        },
        { artifactId: 'identity:aggregate:gone', evidenceSha256: 'def' },
      ],
    });

    const verification = verifyBaseline(root, 'v-evidence');

    expect(verification.ok).toBe(false);
    expect(verification.changed).toEqual([]);
    expect(verification.evidenceStale).toEqual([
      'identity:aggregate:gone',
      'identity:aggregate:otp-challenge',
    ]);
  });

  it('summarizes a baseline together with the graph', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(root, artifact());
    createBaseline(root, 'v1');

    const summary = baselineSummary(root, 'v1');

    expect(summary.ok).toBe(true);
    expect(summary.graph.nodes).toEqual([
      {
        id: 'identity:aggregate:otp-challenge',
        kind: 'aggregate',
        context: 'identity',
        status: 'approved',
      },
    ]);
    expect(graphSummary(loadCanonical(root)).edges).toEqual([]);
  });
});

describe('workspace loading', () => {
  it('fails closed when the canonical directory does not exist', () => {
    const root = workspace();

    expect(yamlFiles(join(root, 'missing'))).toEqual([]);
    expect(loadCanonical(root).artifacts).toEqual([]);
    expect(loadCanonical(root).findings).toEqual([
      {
        file: 'know/artifacts',
        path: '',
        message:
          'Knowledge directory does not exist. Create the know/ skeleton first (see the knowledge-engine skill, cold start).',
      },
    ]);
    expect(loadProposals(root).artifacts).toEqual([]);
    expect(loadProposals(root).findings).toEqual([]);
  });

  it('loads proposals and reports their findings separately', () => {
    const root = workspace();
    writeCanonical(root, artifact());
    writeYaml(join(knowledgePaths(root).proposals, 'broken.yaml'), {
      id: 'identity:aggregate:broken',
    });

    const proposals = loadProposals(root);

    expect(proposals.artifacts).toEqual([]);
    expect(proposals.findings.length).toBeGreaterThan(0);
    expect(loadCanonical(root).artifacts).toHaveLength(1);
  });

  it('resolves the workspace root', () => {
    expect(resolveRoot(undefined)).toBe(process.cwd());
    expect(resolveRoot('relative')).toBe(join(process.cwd(), 'relative'));
  });
});

describe('linkRelation proposals', () => {
  const upstream = artifact({
    id: 'identity:bounded-context:access',
    kind: 'bounded-context',
    title: 'Access',
    context: 'identity',
    summary: 'Access bounded context.',
    sourceMappings: [],
    boundedContext: { ownership: 'team-access' },
  });
  const downstream = artifact({
    id: 'billing:bounded-context:billing',
    kind: 'bounded-context',
    title: 'Billing',
    context: 'billing',
    summary: 'Billing bounded context.',
    sourceMappings: [],
    boundedContext: { ownership: 'team-access' },
  });

  it('proposes an upstream-of edge between two bounded contexts', () => {
    const root = workspace();
    writeCanonical(root, upstream);
    writeCanonical(root, downstream);

    const file = linkRelation(
      root,
      'identity:bounded-context:access',
      {
        type: 'upstream-of',
        target: 'billing:bounded-context:billing',
      },
      new Date('2026-12-11T00:00:00.000Z'),
    );

    const proposal = loadProposals(root).artifacts.find(
      (candidate) => candidate.id === 'identity:bounded-context:access',
    );
    expect(file).toContain('links');
    expect(proposal?.status).toBe('proposed');
    expect(proposal?.relations).toEqual([
      {
        type: 'upstream-of',
        target: 'billing:bounded-context:billing',
        provenance: {
          origin: 'generated',
          author: 'knowledge-cli',
          recordedAt: '2026-12-11',
        },
      },
    ]);
    expect(
      loadCanonical(root).artifacts.find(
        (candidate) => candidate.id === 'identity:bounded-context:access',
      )?.relations,
    ).toEqual([]);
  });

  it('rejects unknown artifacts, non-context targets and validates the pair rule', () => {
    const root = workspace();
    writeCanonical(root, upstream);
    writeCanonical(root, downstream);
    writeCanonical(root, artifact());

    expect(() =>
      linkRelation(root, 'identity:bounded-context:missing', {
        type: 'upstream-of',
        target: 'billing:bounded-context:billing',
      }),
    ).toThrow('does not exist');
    expect(() =>
      linkRelation(root, 'identity:bounded-context:access', {
        type: 'upstream-of',
        target: 'billing:bounded-context:missing',
      }),
    ).toThrow('does not exist in know/artifacts');
    expect(() =>
      linkRelation(root, 'identity:bounded-context:access', {
        type: 'upstream-of',
        target: 'identity:aggregate:otp-challenge',
      }),
    ).toThrow('must connect two bounded contexts');
    expect(loadProposals(root).artifacts).toEqual([]);
  });

  it('stays idempotent on repeats and accumulates further targets', () => {
    const root = workspace();
    writeCanonical(root, upstream);
    writeCanonical(root, downstream);
    writeCanonical(
      root,
      artifact({
        id: 'billing:bounded-context:settlement',
        kind: 'bounded-context',
        title: 'Settlement',
        context: 'billing',
        summary: 'Settlement bounded context.',
        sourceMappings: [],
        boundedContext: { ownership: 'team-access' },
      }),
    );

    linkRelation(root, 'identity:bounded-context:access', {
      type: 'upstream-of',
      target: 'billing:bounded-context:billing',
    });
    const repeated = linkRelation(root, 'identity:bounded-context:access', {
      type: 'upstream-of',
      target: 'billing:bounded-context:billing',
    });
    expect(repeated).toContain('links');
    linkRelation(root, 'identity:bounded-context:access', {
      type: 'upstream-of',
      target: 'billing:bounded-context:settlement',
    });

    const proposal = loadProposals(root).artifacts.find(
      (candidate) => candidate.id === 'identity:bounded-context:access',
    );
    expect(proposal?.relations).toHaveLength(2);
  });
});

describe('linkSource proposals', () => {
  it('rejects unknown artifacts and keeps repeated links idempotent', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(root, artifact());

    expect(() =>
      linkSource(root, 'identity:aggregate:missing', {
        role: 'implementation',
        path: 'contexts/identity/business/src/otp-challenge.ts',
        symbol: 'OtpChallenge',
      }),
    ).toThrow('does not exist');

    const mapping = {
      role: 'implementation',
      path: 'contexts/identity/business/src/otp-challenge.ts',
      symbol: 'OtpChallenge',
    };
    linkSource(root, 'identity:aggregate:otp-challenge', mapping);
    const second = linkSource(
      root,
      'identity:aggregate:otp-challenge',
      mapping,
    );
    const proposal = loadProposals(root).artifacts.find(
      (candidate) => candidate.id === 'identity:aggregate:otp-challenge',
    );

    expect(second).toBeDefined();
    expect(proposal?.relations).toEqual([]);
    expect(proposal?.sourceMappings).toHaveLength(1);
  });

  it('rejects source paths that escape the workspace root', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(root, artifact());
    const outside = mkdtempSync(join(tmpdir(), 'knowledge-outside-'));
    temporary.push(outside);
    const secret = join(outside, 'secret.ts');
    writeFileSync(secret, 'export class Secret {}\n', 'utf8');
    symlinkSync(secret, join(root, 'escape.ts'));

    expect(() =>
      linkSource(root, 'identity:aggregate:otp-challenge', {
        role: 'implementation',
        path: '/etc/passwd',
        symbol: 'Secret',
      }),
    ).toThrow('must be repository-relative');
    expect(() =>
      linkSource(root, 'identity:aggregate:otp-challenge', {
        role: 'implementation',
        path: '../../secret.ts',
        symbol: 'Secret',
      }),
    ).toThrow('escapes the repository root');
    expect(() =>
      linkSource(root, 'identity:aggregate:otp-challenge', {
        role: 'implementation',
        path: 'escape.ts',
        symbol: 'Secret',
      }),
    ).toThrow('resolves outside the repository root');
    expect(loadProposals(root).artifacts).toEqual([]);
  });

  it('links qualified method symbols declared inside a class', () => {
    const root = workspace();
    writeSource(root);
    mkdirSync(join(root, 'contexts/identity/business/src'), {
      recursive: true,
    });
    writeFileSync(
      join(root, 'contexts/identity/business/src/login-session.ts'),
      'export class LoginSession {\n  verify(): boolean {\n    return true;\n  }\n}\n',
      'utf8',
    );
    writeCanonical(root, artifact());

    expect(() =>
      linkSource(root, 'identity:aggregate:otp-challenge', {
        role: 'behavior',
        path: 'contexts/identity/business/src/login-session.ts',
        symbol: 'LoginSession.missing',
      }),
    ).toThrow('does not declare');

    const proposal = linkSource(root, 'identity:aggregate:otp-challenge', {
      role: 'behavior',
      path: 'contexts/identity/business/src/login-session.ts',
      symbol: 'LoginSession.verify',
    });

    expect(proposal).toBeDefined();
    const stored = loadProposals(root).artifacts[0] as KnowledgeArtifact;
    expect(stored.sourceMappings).toContainEqual({
      role: 'behavior',
      path: 'contexts/identity/business/src/login-session.ts',
      symbol: 'LoginSession.verify',
    });
  });

  it('updates the role when the same mapping is linked with a new role', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(root, artifact());
    const path = 'contexts/identity/business/src/otp-challenge.ts';
    const symbol = 'OtpChallenge';
    linkSource(root, 'identity:aggregate:otp-challenge', {
      role: 'aggregate-root',
      path,
      symbol,
    });

    linkSource(root, 'identity:aggregate:otp-challenge', {
      role: 'implementation',
      path,
      symbol,
    });

    const proposal = loadProposals(root).artifacts[0] as KnowledgeArtifact;
    expect(proposal.sourceMappings).toEqual([
      { role: 'implementation', path, symbol },
    ]);
  });

  it('keeps the proposal creation date stable across repeated links', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(root, artifact());
    const mapping = {
      role: 'implementation',
      path: 'contexts/identity/business/src/otp-challenge.ts',
      symbol: 'OtpChallenge',
    };
    linkSource(
      root,
      'identity:aggregate:otp-challenge',
      mapping,
      new Date('2026-12-10T00:00:00.000Z'),
    );
    const proposalFile = loadProposals(root).files.get(
      'identity:aggregate:otp-challenge',
    ) as string;
    const before = readFileSync(proposalFile, 'utf8');

    linkSource(
      root,
      'identity:aggregate:otp-challenge',
      mapping,
      new Date('2026-12-11T00:00:00.000Z'),
    );

    expect(readFileSync(proposalFile, 'utf8')).toBe(before);
  });

  it('stamps copied relations while preserving asserted provenance', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(
      root,
      artifact({
        relations: [
          { type: 'contains', target: 'identity:invariant:otp-single-use' },
          {
            type: 'documents',
            target: 'identity:architecture-decision:otp-policy',
            provenance: {
              origin: 'authored',
              author: 'john',
              recordedAt: '2026-12-01',
            },
          },
        ],
      }),
    );

    linkSource(
      root,
      'identity:aggregate:otp-challenge',
      {
        role: 'implementation',
        path: 'contexts/identity/business/src/otp-challenge.ts',
        symbol: 'OtpChallenge',
      },
      new Date('2026-12-10T00:00:00.000Z'),
    );

    const proposal = loadProposals(root).artifacts[0] as KnowledgeArtifact;
    expect(proposal.relations).toEqual([
      {
        type: 'contains',
        target: 'identity:invariant:otp-single-use',
        provenance: {
          origin: 'generated',
          author: 'knowledge-cli',
          recordedAt: '2026-12-10',
        },
      },
      {
        type: 'documents',
        target: 'identity:architecture-decision:otp-policy',
        provenance: {
          origin: 'authored',
          author: 'john',
          recordedAt: '2026-12-01',
        },
      },
    ]);
  });
});

describe('proposeArtifact', () => {
  function draft(
    overrides: Partial<KnowledgeArtifact> = {},
  ): KnowledgeArtifact {
    return artifact({
      id: 'billing:aggregate:invoice',
      title: 'Invoice',
      context: 'billing',
      sourceMappings: [],
      status: 'approved',
      provenance: {
        origin: 'generated',
        author: 'someone-else',
        createdAt: '2020-01-01',
        approval: { approvedBy: 'someone-else', approvedAt: '2020-01-01' },
      },
      ...overrides,
    });
  }

  it('writes an authored proposal with a forced unapproved envelope', () => {
    const root = workspace();
    const draftFile = join(root, 'drafts', 'invoice.yaml');
    writeYaml(draftFile, draft());

    const written = proposeArtifact(
      root,
      draftFile,
      'agent',
      new Date('2026-12-10T00:00:00.000Z'),
    );

    expect(written).toBe(
      join(
        knowledgePaths(root).proposals,
        'shared',
        'authored',
        'billing-aggregate-invoice.yaml',
      ),
    );
    const proposal = loadProposals(root).artifacts[0] as KnowledgeArtifact;
    expect(proposal.status).toBe('proposed');
    expect(proposal.provenance).toEqual({
      origin: 'authored',
      author: 'agent',
      createdAt: '2026-12-10',
      approval: null,
    });
    expect(loadProposals(root).findings).toEqual([]);
  });

  it('rejects an invalid artifact without writing a proposal', () => {
    const root = workspace();
    const draftFile = join(root, 'drafts', 'invalid.yaml');
    writeYaml(draftFile, { id: 42 });

    expect(() => proposeArtifact(root, draftFile, 'agent')).toThrow('invalid');

    expect(yamlFiles(knowledgePaths(root).proposals)).toEqual([]);
  });

  it('rejects unparseable draft YAML', () => {
    const root = workspace();
    const draftFile = join(root, 'drafts', 'broken.yaml');
    mkdirSync(join(root, 'drafts'), { recursive: true });
    writeFileSync(draftFile, 'id: [unclosed', 'utf8');

    expect(() => proposeArtifact(root, draftFile, 'agent')).toThrow(
      'could not be parsed',
    );
    expect(yamlFiles(knowledgePaths(root).proposals)).toEqual([]);
  });

  it('rejects an id that already exists in canonical knowledge', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(root, artifact());
    const draftFile = join(root, 'drafts', 'otp-challenge.yaml');
    writeYaml(
      draftFile,
      draft({ id: 'identity:aggregate:otp-challenge', context: 'identity' }),
    );

    expect(() => proposeArtifact(root, draftFile, 'agent')).toThrow(
      'already exists in know/artifacts',
    );
  });

  it('overwrites an existing authored proposal for the same id', () => {
    const root = workspace();
    const draftFile = join(root, 'drafts', 'invoice.yaml');
    writeYaml(draftFile, draft());
    proposeArtifact(root, draftFile, 'agent');
    writeYaml(draftFile, draft({ title: 'Invoice v2' }));

    proposeArtifact(
      root,
      draftFile,
      'agent',
      new Date('2026-12-11T00:00:00.000Z'),
    );

    const proposals = loadProposals(root).artifacts;
    expect(proposals).toHaveLength(1);
    expect(proposals[0]?.title).toBe('Invoice v2');
    expect(proposals[0]?.provenance).toMatchObject({ createdAt: '2026-12-11' });
  });

  it('stamps draft relations with authored provenance', () => {
    const root = workspace();
    const draftFile = join(root, 'drafts', 'invoice.yaml');
    writeYaml(
      draftFile,
      draft({
        relations: [
          {
            type: 'contains',
            target: 'billing:invariant:invoice-number-unique',
          },
        ],
      }),
    );

    proposeArtifact(
      root,
      draftFile,
      'john',
      new Date('2026-12-10T00:00:00.000Z'),
    );

    const proposal = loadProposals(root).artifacts[0] as KnowledgeArtifact;
    expect(proposal.relations).toEqual([
      {
        type: 'contains',
        target: 'billing:invariant:invoice-number-unique',
        provenance: {
          origin: 'authored',
          author: 'john',
          recordedAt: '2026-12-10',
        },
      },
    ]);
  });
});

describe('baseline adoption', () => {
  it('adopts a verified baseline and reports its status', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(root, artifact());
    const baseline = createBaseline(
      root,
      'v1',
      new Date('2026-12-10T00:00:00.000Z'),
      'john',
    );
    expect(baseline.createdBy).toBe('john');

    const record = adoptBaseline(
      root,
      'v1',
      'john',
      new Date('2026-12-10T01:00:00.000Z'),
    );

    expect(record).toEqual({
      baseline: 'v1',
      adoptedBy: 'john',
      adoptedAt: '2026-12-10T01:00:00.000Z',
    });
    expect(adoptedBaselineName(root)).toBe('v1');
    expect(adoptionStatus(root)).toEqual({
      adopted: record,
      adoptedMissing: false,
      adoptedVerification: {
        ok: true,
        added: [],
        removed: [],
        changed: [],
        ownedDrift: [],
        evidenceStale: [],
        problems: [],
      },
      latest: 'v1',
    });
  });

  it('refuses to adopt a baseline while verification fails', () => {
    const root = workspace();
    writeSource(root);
    const file = writeCanonical(root, artifact());
    createBaseline(root, 'v1', new Date('2026-12-10T00:00:00.000Z'));
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'Aggregate summary.',
        'Changed summary.',
      ),
      'utf8',
    );

    expect(() => adoptBaseline(root, 'v1', 'john')).toThrow(
      'cannot be adopted while verification fails',
    );
    expect(adoptedBaselineName(root)).toBeUndefined();
  });

  it('rejects adoption without an explicit adopter', () => {
    const root = workspace();
    writeSource(root);
    writeCanonical(root, artifact());
    createBaseline(root, 'v1');

    expect(() => adoptBaseline(root, 'v1', '   ')).toThrow(
      'requires an explicit adopter',
    );
  });

  it('reports a missing adopted baseline and malformed records', () => {
    const root = workspace();
    writeYaml(knowledgePaths(root).adoption, {
      records: [
        {
          baseline: 'ghost',
          adoptedBy: 'john',
          adoptedAt: '2026-12-10T00:00:00.000Z',
        },
      ],
    });

    const status = adoptionStatus(root);
    expect(status.adoptedMissing).toBe(true);
    expect(status.adoptedVerification).toBeUndefined();
    expect(status.latest).toBeUndefined();
    expect(() => verifyBaseline(root, 'ghost')).toThrow('does not exist');

    writeYaml(knowledgePaths(root).adoption, {
      records: [{ baseline: 'v1' }],
    });
    expect(() => adoptedBaselineName(root)).toThrow('is malformed');
  });
});

describe('graphSummary', () => {
  it('aggregates counts and exposes canonical findings', () => {
    const root = workspace();
    writeCanonical(root, artifact());
    writeCanonical(
      root,
      artifact({ id: 'identity:aggregate:session', title: 'Session' }),
      'session.yaml',
    );
    const loaded = loadCanonical(root);

    const summary = graphSummary(loaded);

    expect(summary.byKind).toEqual({ aggregate: 2 });
    expect(summary.byContext).toEqual({ identity: 2 });
    expect(summary.findings).toEqual(loaded.findings);
  });
});

describe('locateArtifact', () => {
  it('marks canonical and proposal sources', () => {
    const root = workspace();
    writeCanonical(root, artifact());

    expect(locateArtifact(root, 'identity:aggregate:otp-challenge')).toEqual({
      artifact: artifact(),
      source: 'canonical',
    });
    expect(locateArtifact(root, 'identity:aggregate:missing')).toBeUndefined();

    writeYaml(
      join(knowledgePaths(root).proposals, 'identity-value-object-email.yaml'),
      artifact({
        id: 'identity:value-object:email',
        kind: 'value-object',
        status: 'proposed',
        provenance: {
          origin: 'authored',
          author: 'agent',
          createdAt: '2026-12-10',
          approval: null,
        },
      }),
    );

    expect(locateArtifact(root, 'identity:value-object:email')).toMatchObject({
      artifact: { id: 'identity:value-object:email' },
      source: 'proposal',
    });
  });
});
