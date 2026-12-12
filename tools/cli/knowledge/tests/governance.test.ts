import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { createGitRepo } from '@workspace/test-utils';
import { createBaseline, verifyBaseline } from '../src/baseline.ts';
import {
  loadManifests,
  ratificationFile,
  ratifyManifest,
  verifyManifests,
} from '../src/governance.ts';
import { proposeArtifact } from '../src/proposals.ts';
import { knowledgePaths, writeYaml } from '../src/workspace.ts';
import type { KnowledgeArtifact } from '@workspace/knowledge-model';

const temporary: string[] = [];

let repo: ReturnType<typeof createGitRepo> | undefined;

function gitWorkspace(): string {
  repo = createGitRepo({ initialCommit: true });
  temporary.push(repo.dir);
  return repo.dir;
}

function plainWorkspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'knowledge-governance-'));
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
  repo = undefined;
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
    sourceMappings: [],
    provenance: {
      origin: 'authored',
      author: 'john',
      createdAt: '2026-12-10',
      approval: { approvedBy: 'john', approvedAt: '2026-12-10' },
    },
    ...overrides,
  };
}

function writeCanonical(root: string, value: KnowledgeArtifact): string {
  const file = join(
    knowledgePaths(root).artifacts,
    value.context,
    `${value.id.replaceAll(':', '-')}.yaml`,
  );
  writeYaml(file, value);
  return file;
}

function ratify(
  root: string,
  overrides: Partial<Parameters<typeof ratifyManifest>[1]> = {},
) {
  return ratifyManifest(root, {
    name: 't3-set',
    engagement: 'identity-engagement',
    checkpoint: 'T3 invariants and consistency decisions',
    artifactIds: ['identity:aggregate:session-lock'],
    approvedBy: 'John Martin',
    ...overrides,
  });
}

describe('ratifyManifest', () => {
  it('records the named set bound to the repository commit', () => {
    const root = gitWorkspace();
    writeCanonical(root, artifact({ id: 'identity:aggregate:session-lock' }));

    const record = ratify(root);

    const file = ratificationFile(root, 't3-set');
    expect(existsSync(file)).toBe(true);
    expect(record.commit).toBe(repo?.git(['rev-parse', 'HEAD']).trim());
    expect(record.kind).toBe('ratification-manifest');
    expect(record.artifactIds).toEqual(['identity:aggregate:session-lock']);
    expect(loadManifests(root).manifests).toHaveLength(1);
  });

  it('accepts ids still living as proposals', () => {
    const root = gitWorkspace();
    const draft = join(root, 'draft.yaml');
    writeYaml(draft, artifact({ id: 'identity:aggregate:session-lock' }));
    proposeArtifact(root, draft, 'john');

    const record = ratify(root);

    expect(record.artifactIds).toEqual(['identity:aggregate:session-lock']);
  });

  it('rejects ids that exist neither canonically nor as proposals', () => {
    const root = gitWorkspace();

    expect(() => ratify(root)).toThrow(
      'Artifact "identity:aggregate:session-lock" does not exist in know/artifacts or know/proposals.',
    );
  });

  it('keeps manifests immutable by rejecting an existing name', () => {
    const root = gitWorkspace();
    writeCanonical(root, artifact({ id: 'identity:aggregate:session-lock' }));
    ratify(root);

    expect(() => ratify(root)).toThrow(
      'Manifest "t3-set" already exists and is immutable.',
    );
  });

  it('rejects the same id named twice inside one set', () => {
    const root = gitWorkspace();
    writeCanonical(root, artifact({ id: 'identity:aggregate:session-lock' }));

    expect(() =>
      ratify(root, {
        artifactIds: [
          'identity:aggregate:session-lock',
          'identity:aggregate:session-lock',
        ],
      }),
    ).toThrow(
      'Artifact id "identity:aggregate:session-lock" is named more than once.',
    );
  });

  it('rejects an engagement that is not a slug', () => {
    const root = gitWorkspace();

    expect(() => ratify(root, { engagement: 'Identity Engagement' })).toThrow(
      'Engagement "Identity Engagement" is not a slug (lowercase alphanumerics and dashes).',
    );
  });

  it('refuses ratification without a real repository commit', () => {
    const root = plainWorkspace();
    writeCanonical(root, artifact({ id: 'identity:aggregate:session-lock' }));

    expect(() => ratify(root)).toThrow('not a full commit sha');
  });
});

describe('verifyManifests', () => {
  it('passes a clean manifest inventory', () => {
    const root = gitWorkspace();
    writeCanonical(root, artifact({ id: 'identity:aggregate:session-lock' }));
    ratify(root);

    const audit = verifyManifests(root);

    expect(audit).toEqual({ ok: true, manifests: 1, findings: [] });
  });

  it('reports malformed manifests fail-closed', () => {
    const root = gitWorkspace();
    writeYaml(
      join(knowledgePaths(root).governance, 'ratifications', 'broken.yaml'),
      {
        name: 'broken',
        kind: 'ratification-manifest',
      },
    );

    const audit = verifyManifests(root);

    expect(audit.ok).toBe(false);
    expect(audit.manifests).toBe(0);
    expect(audit.findings.length).toBeGreaterThan(0);
  });

  it('rejects a manifest whose name does not match its file name', () => {
    const root = gitWorkspace();
    writeCanonical(root, artifact({ id: 'identity:aggregate:session-lock' }));
    const manifest = ratify(root);
    writeYaml(ratificationFile(root, 'other-name'), manifest);
    rmSync(ratificationFile(root, manifest.name), { force: true });

    const audit = verifyManifests(root);

    expect(audit.ok).toBe(false);
    expect(
      audit.findings.some((finding) =>
        finding.message.includes('does not match its file name'),
      ),
    ).toBe(true);
  });

  it('rejects one artifact id ratified by two manifests', () => {
    const root = gitWorkspace();
    writeCanonical(root, artifact({ id: 'identity:aggregate:session-lock' }));
    ratify(root, { name: 'first-set' });
    ratify(root, { name: 'second-set' });

    const audit = verifyManifests(root);

    expect(audit.ok).toBe(false);
    expect(
      audit.findings.some((finding) =>
        finding.message.includes('is ratified by both'),
      ),
    ).toBe(true);
  });

  it('fails closed when a ratified id exists neither canonically nor as a proposal', () => {
    const root = gitWorkspace();
    const file = writeCanonical(
      root,
      artifact({ id: 'identity:aggregate:session-lock' }),
    );
    ratify(root);
    rmSync(file, { force: true });

    const audit = verifyManifests(root);

    expect(audit.ok).toBe(false);
    expect(
      audit.findings.some((finding) =>
        finding.message.includes(
          'exists neither in know/artifacts nor know/proposals',
        ),
      ),
    ).toBe(true);
  });

  it('accepts ids still living only as proposals', () => {
    const root = gitWorkspace();
    const draft = join(root, 'draft.yaml');
    writeYaml(draft, artifact({ id: 'identity:aggregate:session-lock' }));
    proposeArtifact(root, draft, 'john');
    ratify(root);

    const audit = verifyManifests(root);

    expect(audit).toEqual({ ok: true, manifests: 1, findings: [] });
  });
});

describe('proposeArtifact engagement namespaces', () => {
  it('writes authored proposals under the engagement namespace', () => {
    const root = gitWorkspace();
    const draft = join(root, 'draft.yaml');
    writeYaml(draft, artifact());

    const file = proposeArtifact(
      root,
      draft,
      'john',
      new Date(),
      'identity-t1',
    );

    expect(file).toContain(
      join('know', 'proposals', 'identity-t1', 'authored'),
    );
    expect(existsSync(file)).toBe(true);
  });

  it('writes to the shared namespace by default', () => {
    const root = gitWorkspace();
    const draft = join(root, 'draft.yaml');
    writeYaml(draft, artifact());

    const file = proposeArtifact(root, draft, 'john');

    expect(file).toContain(join('know', 'proposals', 'shared', 'authored'));
  });

  it('rejects a non-slug engagement', () => {
    const root = gitWorkspace();
    const draft = join(root, 'draft.yaml');
    writeYaml(draft, artifact());

    expect(() =>
      proposeArtifact(root, draft, 'john', new Date(), 'Identity T1'),
    ).toThrow(
      'Engagement "Identity T1" is not a slug (lowercase alphanumerics and dashes).',
    );
  });
});

describe('verifyBaseline owned drift', () => {
  it('classifies ratified additions as owned drift without failing', () => {
    const root = gitWorkspace();
    writeCanonical(root, artifact());
    createBaseline(root, 'b1');
    writeCanonical(root, artifact({ id: 'identity:aggregate:session-lock' }));
    ratify(root);

    const verification = verifyBaseline(root, 'b1');

    expect(verification.ok).toBe(true);
    expect(verification.ownedDrift).toEqual([
      'identity:aggregate:session-lock',
    ]);
    expect(verification.added).toEqual([]);
  });

  it('fails verification on additions no manifest covers', () => {
    const root = gitWorkspace();
    writeCanonical(root, artifact());
    createBaseline(root, 'b1');
    writeCanonical(root, artifact({ id: 'identity:aggregate:session-lock' }));

    const verification = verifyBaseline(root, 'b1');

    expect(verification.ok).toBe(false);
    expect(verification.added).toEqual(['identity:aggregate:session-lock']);
    expect(verification.ownedDrift).toEqual([]);
  });

  it('treats drift as unowned while manifest findings exist', () => {
    const root = gitWorkspace();
    writeCanonical(root, artifact());
    createBaseline(root, 'b1');
    writeCanonical(root, artifact({ id: 'identity:aggregate:session-lock' }));
    writeYaml(
      join(knowledgePaths(root).governance, 'ratifications', 'broken.yaml'),
      {
        name: 'broken',
        kind: 'ratification-manifest',
      },
    );

    const verification = verifyBaseline(root, 'b1');

    expect(verification.ok).toBe(false);
    expect(verification.added).toEqual(['identity:aggregate:session-lock']);
  });
});

describe('ratification manifest content', () => {
  it('writes YAML a load round trip keeps intact', () => {
    const root = gitWorkspace();
    writeCanonical(root, artifact({ id: 'identity:aggregate:session-lock' }));

    const record = ratify(root, { note: 'batch T3 set' });

    const stored: unknown = parseYaml(
      readFileSync(ratificationFile(root, record.name), 'utf8'),
    );
    expect(stored).toEqual(record);
  });
});
