import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createGitRepo, createTempFixture } from '@workspace/test-utils';

import { build } from '../src/domain/build';
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from '../src/domain/registry';
import type { SourceRef } from '../src/domain/types';
import { architectureMapArtifactType } from '../src/domain/types/architecture-map';
import { contextMapArtifactType } from '../src/domain/types/context-map';
import { domainModelArtifactType } from '../src/domain/types/domain-model';
import { flowMapArtifactType } from '../src/domain/types/flow-map';
import { timelineArtifactType } from '../src/domain/types/timeline';
import { architectureMapHtmlRenderer } from '../src/renderers/architecture-map-html';
import { contextMapHtmlRenderer } from '../src/renderers/context-map-html';
import { domainModelHtmlRenderer } from '../src/renderers/domain-model-html';
import { flowMapHtmlRenderer } from '../src/renderers/flow-map-html';
import { timelineHtmlRenderer } from '../src/renderers/timeline-html';
import { adrLogSourceAdapter } from '../src/sources/adr-log';
import { contextInventorySourceAdapter } from '../src/sources/context-inventory';
import { gitHistorySourceAdapter } from '../src/sources/git-history';
import { inlineSourceAdapter } from '../src/sources/inline';
import { packageGraphSourceAdapter } from '../src/sources/package-graph';
import { htmlOutputValidator } from '../src/validators/html';

registerArtifactType(architectureMapArtifactType);
registerArtifactType(contextMapArtifactType);
registerArtifactType(domainModelArtifactType);
registerArtifactType(flowMapArtifactType);
registerArtifactType(timelineArtifactType);
registerSourceAdapter(inlineSourceAdapter);
registerSourceAdapter(adrLogSourceAdapter);
registerSourceAdapter(contextInventorySourceAdapter);
registerSourceAdapter(gitHistorySourceAdapter);
registerSourceAdapter(packageGraphSourceAdapter);
registerRenderer(architectureMapHtmlRenderer);
registerRenderer(contextMapHtmlRenderer);
registerRenderer(domainModelHtmlRenderer);
registerRenderer(flowMapHtmlRenderer);
registerRenderer(timelineHtmlRenderer);
registerValidator(htmlOutputValidator);

const CREATED_AT = '2026-12-10T10:00:00.000Z';

function adapterContext(workspaceRoot: string): {
  workspaceRoot: string;
  log: () => undefined;
} {
  return { workspaceRoot, log: () => undefined };
}

function sourceRef(kind: string, path?: string): SourceRef {
  return {
    kind,
    ...(path === undefined ? {} : { path }),
  } as unknown as SourceRef;
}

const ARTIFACTS = [
  {
    typeId: architectureMapArtifactType.typeId,
    fixture: architectureMapArtifactType.fixtures[0],
  },
  {
    typeId: contextMapArtifactType.typeId,
    fixture: contextMapArtifactType.fixtures[0],
  },
  {
    typeId: domainModelArtifactType.typeId,
    fixture: domainModelArtifactType.fixtures[0],
  },
  {
    typeId: flowMapArtifactType.typeId,
    fixture: flowMapArtifactType.fixtures[0],
  },
  {
    typeId: timelineArtifactType.typeId,
    fixture: timelineArtifactType.fixtures[0],
  },
];

describe('adapter-backed artifact types build end to end', () => {
  let outDir: string;
  let buildFixture: { dir: string; cleanup(): void };

  beforeAll(() => {
    buildFixture = createTempFixture({
      prefix: 'va-adapter-build-',
      files: {},
    });
    outDir = buildFixture.dir;
  });

  afterAll(() => {
    buildFixture.cleanup();
  });

  for (const artifact of ARTIFACTS) {
    it(`builds and validates a ${artifact.typeId} artifact with no findings`, async () => {
      const sourcePath = join(outDir, `${artifact.typeId}.json`);
      writeFileSync(
        sourcePath,
        JSON.stringify({
          schema_version: 1,
          artifact_type: artifact.typeId,
          payload: artifact.fixture,
        }),
      );
      const outputPath = join(outDir, `${artifact.typeId}.html`);
      const summary = await build({
        sourceRef: { kind: 'inline', path: sourcePath },
        outputPath,
        formatId: 'html',
        createdAtIso: CREATED_AT,
        context: adapterContext(outDir),
      });
      expect(summary.findings).toEqual([]);
      expect(summary.written).toBe(true);
      expect(existsSync(outputPath)).toBe(true);
      const sidecar = JSON.parse(
        readFileSync(`${outputPath}.va.json`, 'utf8'),
      ) as {
        artifact_type: string;
        output_sha256: string;
        formats: {
          format_id: string;
          validated: boolean;
          findings_summary: { errors: number; warnings: number };
        }[];
      };
      expect(sidecar.artifact_type).toBe(artifact.typeId);
      expect(sidecar.formats).toEqual([
        {
          format_id: 'html',
          validated: true,
          findings_summary: { errors: 0, warnings: 0 },
        },
      ]);
      expect(sidecar.output_sha256).toBe(
        createHash('sha256').update(readFileSync(outputPath)).digest('hex'),
      );
    });
  }
});

describe('source adapters against isolated fixtures', () => {
  it('loads an ADR directory into a decision timeline and reports unparsed files', async () => {
    const fixture = createTempFixture({
      prefix: 'va-adr-log-',
      files: {
        'docs/adr/0002-second.md':
          '# Second decision\n\n- Status: Superseded\n- Date: 2026-02-01\n',
        'docs/adr/0001-first.md':
          '# First decision\n\n- Status: Accepted\n- Date: 2026-01-01\n',
        'docs/adr/notes.md': 'Not an ADR.',
      },
    });
    try {
      const output = await adrLogSourceAdapter.load(
        sourceRef('adr-log', 'docs/adr'),
        adapterContext(fixture.dir),
      );
      const wrapper = output.payload as {
        payload: {
          ontology: string;
          events: {
            id: string;
            date: string;
            status?: string;
            refs?: { kind: string; path?: string }[];
          }[];
        };
      };
      expect(wrapper.payload.ontology).toBe('architecture-decisions');
      expect(wrapper.payload.events.map((event) => event.id)).toEqual([
        '0001-first',
        '0002-second',
      ]);
      expect(wrapper.payload.events[0]?.status).toBe('accepted');
      expect(wrapper.payload.events[0]?.refs).toEqual([
        { kind: 'file', ref: '0001-first.md', path: '0001-first.md' },
      ]);
      expect(output.findings?.map((finding) => finding.code)).toEqual([
        'VA-ADR-UNPARSED',
      ]);
      expect(output.findings?.[0]?.path).toBe('notes.md');
    } finally {
      fixture.cleanup();
    }
  });

  it('loads bounded context directories with the first layer description', async () => {
    const fixture = createTempFixture({
      prefix: 'va-context-inventory-',
      files: {
        'libs/contexts/identity/business/project.json': JSON.stringify({
          metadata: { description: 'Passwordless identity context.' },
        }),
        'libs/contexts/knowledge/executor/project.json': JSON.stringify({
          metadata: { description: 'Knowledge engine context.' },
        }),
        'libs/contexts/visual-artifacts/application/project.json':
          JSON.stringify({ metadata: {} }),
        'libs/contexts/Not_A_Context/README.md': 'ignored',
        'libs/contexts/README.md': 'ignored',
      },
    });
    try {
      const output = await contextInventorySourceAdapter.load(
        sourceRef('context-inventory'),
        adapterContext(fixture.dir),
      );
      const wrapper = output.payload as {
        payload: {
          title: string;
          contexts: { id: string; name: string; description?: string }[];
          relationships: unknown[];
        };
      };
      expect(wrapper.payload.contexts).toEqual([
        {
          id: 'identity',
          name: 'identity',
          description: 'Passwordless identity context.',
        },
        {
          id: 'knowledge',
          name: 'knowledge',
          description: 'Knowledge engine context.',
        },
        { id: 'visual-artifacts', name: 'visual-artifacts' },
      ]);
      expect(wrapper.payload.relationships).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  it('loads a package document into a codebase-map payload', async () => {
    const fixture = createTempFixture({
      prefix: 'va-package-graph-',
      files: {
        'packages.json': JSON.stringify([
          {
            name: 'alpha-app',
            path: 'apps/alpha-app',
            dependencies: { beta: '1.0.0' },
          },
          { name: 'beta', path: 'libs/beta' },
        ]),
      },
    });
    try {
      const output = await packageGraphSourceAdapter.load(
        sourceRef('package-graph', 'packages.json'),
        adapterContext(fixture.dir),
      );
      const wrapper = output.payload as {
        payload: {
          title: string;
          nodes: { id: string; kind: string; group: string }[];
          edges: { from: string; to: string; kind: string }[];
        };
      };
      expect(wrapper.payload.nodes).toEqual([
        { id: 'alpha-app', label: 'alpha-app', kind: 'app', group: 'apps' },
        { id: 'beta', label: 'beta', kind: 'lib', group: 'libs' },
      ]);
      expect(wrapper.payload.edges).toEqual([
        { from: 'alpha-app', to: 'beta', kind: 'static' },
      ]);
    } finally {
      fixture.cleanup();
    }
  });

  it('loads a real git history into a development timeline', async () => {
    const repo = createGitRepo({
      prefix: 'va-git-history-',
      files: { 'README.md': 'fixture' },
      initialCommit: true,
    });
    try {
      repo.git([
        'commit',
        '-q',
        '--allow-empty',
        '-m',
        'feat: second fixture commit',
      ]);
      const output = await gitHistorySourceAdapter.load(
        sourceRef('git-history'),
        adapterContext(repo.dir),
      );
      const wrapper = output.payload as {
        payload: {
          ontology: string;
          events: {
            id: string;
            title: string;
            date: string;
            refs?: unknown[];
          }[];
        };
      };
      expect(wrapper.payload.ontology).toBe('development-history');
      const titles = wrapper.payload.events.map((event) => event.title);
      expect(titles).toContain('feat: second fixture commit');
      expect(titles).toContain('chore: fixture init');
      for (const event of wrapper.payload.events) {
        expect(event.id).toMatch(/^commit-[0-9a-f]{12}$/u);
        expect(event.date).toMatch(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u);
        expect(event.refs).toHaveLength(1);
      }
    } finally {
      repo.cleanup();
    }
  });

  it('resolves the repository from the workspace root despite an inherited GIT_DIR', async () => {
    const repo = createGitRepo({
      prefix: 'va-git-history-env-',
      files: { 'README.md': 'fixture' },
      initialCommit: true,
    });
    const hostile = createTempFixture({
      prefix: 'va-hostile-source-',
      files: {},
    });
    const previousGitDir = process.env.GIT_DIR;
    process.env.GIT_DIR = hostile.dir;
    try {
      const output = await gitHistorySourceAdapter.load(
        sourceRef('git-history'),
        adapterContext(repo.dir),
      );
      const wrapper = output.payload as {
        payload: { events: { title: string }[] };
      };
      const titles = wrapper.payload.events.map((event) => event.title);
      expect(titles).toContain('chore: fixture init');
    } finally {
      if (previousGitDir === undefined) {
        delete process.env.GIT_DIR;
      } else {
        process.env.GIT_DIR = previousGitDir;
      }
      repo.cleanup();
      hostile.cleanup();
    }
  });
});
