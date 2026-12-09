import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { parseCodebaseMapPayload } from '../domain/types/codebase-map';
import {
  mapNxGraph,
  mapNxGraphWithProjectDescriptions,
  readProjectDescription,
} from './nx-graph';
import type { NxGraphData } from './nx-graph';

function graphData(
  nodes: { name: string; root: string }[],
  edges: { source: string; target: string; type: string }[] = [],
): NxGraphData {
  return {
    nodes: nodes.map((node) => ({ name: node.name, root: node.root })),
    edges,
  };
}

describe('mapNxGraph node mapping', () => {
  it('maps kinds by root prefix', () => {
    const payload = mapNxGraph(
      graphData([
        { name: 'a-site', root: 'apps/webs/a-site' },
        { name: 'badge', root: 'libs/ui/primitives/badge' },
        { name: 'devtools', root: 'tools/cli/devtools' },
        { name: 'postgres', root: 'infras/containers/postgresql' },
        { name: 'web-tests', root: 'e2e/web-tests' },
      ]),
    );
    expect(
      Object.fromEntries(payload.nodes.map((node) => [node.id, node.kind])),
    ).toEqual({
      'a-site': 'app',
      badge: 'lib',
      devtools: 'tool',
      postgres: 'infra',
      'web-tests': 'e2e',
    });
  });

  it('falls back to the lib kind for unknown prefixes and bare roots', () => {
    const payload = mapNxGraph(
      graphData([
        { name: 'mystery', root: 'packages/thing' },
        { name: 'workspace', root: '' },
      ]),
    );
    expect(payload.nodes.map((node) => node.kind)).toEqual(['lib', 'lib']);
  });

  it('groups by the posix dirname of the root', () => {
    const payload = mapNxGraph(
      graphData([
        { name: 'erp-site', root: 'apps/webs/erp-site' },
        { name: 'badge', root: 'libs/ui/primitives/badge' },
        { name: 'visual-artifacts', root: 'tools/cli/visual-artifacts' },
        { name: 'workspace', root: '' },
        { name: 'lonely', root: 'e2e' },
      ]),
    );
    expect(
      Object.fromEntries(payload.nodes.map((node) => [node.id, node.group])),
    ).toEqual({
      'erp-site': 'apps/webs',
      badge: 'libs/ui/primitives',
      'visual-artifacts': 'tools/cli',
      workspace: '(root)',
      lonely: '(root)',
    });
  });

  it('uses the node name as id and label and omits the description', () => {
    const payload = mapNxGraph(
      graphData([
        { name: 'badge', root: 'libs/ui/primitives/badge' },
        { name: 'doc', root: 'libs/doc' },
      ]),
    );
    expect(payload.nodes).toEqual([
      { id: 'badge', label: 'badge', kind: 'lib', group: 'libs/ui/primitives' },
      { id: 'doc', label: 'doc', kind: 'lib', group: 'libs' },
    ]);
  });

  it('sorts nodes by id', () => {
    const payload = mapNxGraph(
      graphData([
        { name: 'zzz', root: 'libs/z' },
        { name: 'aaa', root: 'libs/a' },
        { name: 'mmm', root: 'libs/m' },
      ]),
    );
    expect(payload.nodes.map((node) => node.id)).toEqual(['aaa', 'mmm', 'zzz']);
  });
});

describe('mapNxGraph edge mapping', () => {
  const nodes = [
    { name: 'app', root: 'apps/app' },
    { name: 'lib', root: 'libs/lib' },
    { name: 'tool', root: 'tools/tool' },
  ];

  it('maps static dependencies to static edges and implicit and dynamic ones to implicit', () => {
    const payload = mapNxGraph(
      graphData(nodes, [
        { source: 'app', target: 'lib', type: 'static' },
        { source: 'app', target: 'tool', type: 'implicit' },
        { source: 'lib', target: 'tool', type: 'dynamic' },
      ]),
    );
    expect(payload.edges).toEqual([
      { from: 'app', to: 'lib', kind: 'static' },
      { from: 'app', to: 'tool', kind: 'implicit' },
      { from: 'lib', to: 'tool', kind: 'implicit' },
    ]);
  });

  it('drops edges whose target is not a graph node', () => {
    const payload = mapNxGraph(
      graphData(nodes, [
        { source: 'app', target: 'npm:react', type: 'static' },
        { source: 'app', target: 'lib', type: 'static' },
      ]),
    );
    expect(payload.edges).toEqual([{ from: 'app', to: 'lib', kind: 'static' }]);
  });

  it('drops edges whose source is not a graph node', () => {
    const payload = mapNxGraph(
      graphData(nodes, [{ source: 'ghost', target: 'lib', type: 'static' }]),
    );
    expect(payload.edges).toEqual([]);
  });

  it('sorts edges by from, then to, then kind', () => {
    const payload = mapNxGraph(
      graphData(nodes, [
        { source: 'app', target: 'tool', type: 'static' },
        { source: 'app', target: 'lib', type: 'static' },
        { source: 'lib', target: 'tool', type: 'implicit' },
      ]),
    );
    expect(payload.edges.map((edge) => `${edge.from}>${edge.to}`)).toEqual([
      'app>lib',
      'app>tool',
      'lib>tool',
    ]);
  });
});

describe('mapNxGraph payload shape', () => {
  it('produces a payload that passes the codebase-map schema', () => {
    const payload = mapNxGraph(
      graphData(
        [
          { name: 'app', root: 'apps/app' },
          { name: 'lib', root: 'libs/lib' },
        ],
        [{ source: 'app', target: 'lib', type: 'static' }],
      ),
    );
    expect(payload.title).toBe('Workspace Project Graph');
    expect(payload.layout).toEqual({
      algorithm: 'elk-layered',
      options: { 'elk.direction': 'RIGHT' },
    });
    expect(() => parseCodebaseMapPayload(payload)).not.toThrow();
  });

  it('maps an empty workspace to a valid empty payload', () => {
    const payload = mapNxGraph(graphData([]));
    expect(payload.nodes).toEqual([]);
    expect(payload.edges).toEqual([]);
    expect(() => parseCodebaseMapPayload(payload)).not.toThrow();
  });
});

describe('readProjectDescription', () => {
  let workspace: string;

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), 'va-nx-desc-'));
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  function projectRoot(root: string, projectJson: unknown): void {
    const dir = join(workspace, root);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'project.json'), JSON.stringify(projectJson));
  }

  it('returns a non-empty metadata.description from the project.json', () => {
    projectRoot('libs/badge', {
      name: 'badge',
      metadata: { description: 'Badge library.' },
    });
    expect(readProjectDescription('libs/badge', workspace)).toBe(
      'Badge library.',
    );
  });

  it('returns undefined for an absent project.json', () => {
    expect(readProjectDescription('libs/absent', workspace)).toBeUndefined();
  });

  it('returns undefined for malformed project.json', () => {
    mkdirSync(join(workspace, 'libs/broken'), { recursive: true });
    writeFileSync(join(workspace, 'libs/broken/project.json'), '{nope');
    expect(readProjectDescription('libs/broken', workspace)).toBeUndefined();
  });

  it('returns undefined when metadata or the description is missing or empty', () => {
    projectRoot('libs/no-meta', { name: 'no-meta' });
    projectRoot('libs/empty', {
      name: 'empty',
      metadata: { description: '' },
    });
    projectRoot('libs/non-string', {
      name: 'non-string',
      metadata: { description: 3 },
    });
    expect(readProjectDescription('libs/no-meta', workspace)).toBeUndefined();
    expect(readProjectDescription('libs/empty', workspace)).toBeUndefined();
    expect(
      readProjectDescription('libs/non-string', workspace),
    ).toBeUndefined();
  });

  it('reads the workspace root project.json for a bare root', () => {
    projectRoot('', {
      name: 'workspace',
      metadata: { description: 'Root project.' },
    });
    expect(readProjectDescription('', workspace)).toBe('Root project.');
  });
});

describe('mapNxGraphWithProjectDescriptions', () => {
  let workspace: string;

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), 'va-nx-enrich-'));
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  function projectRoot(root: string, projectJson: unknown): void {
    const dir = join(workspace, root);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'project.json'), JSON.stringify(projectJson));
  }

  it('enriches nodes with descriptions from their project roots', () => {
    projectRoot('apps/webs/site', {
      name: 'site',
      metadata: { description: 'The site.' },
    });
    projectRoot('libs/badge', {
      name: 'badge',
      metadata: { description: 'The badge.' },
    });
    const payload = mapNxGraphWithProjectDescriptions(
      graphData([
        { name: 'badge', root: 'libs/badge' },
        { name: 'site', root: 'apps/webs/site' },
      ]),
      workspace,
    );
    expect(
      Object.fromEntries(
        payload.nodes.map((node) => [node.id, node.description]),
      ),
    ).toEqual({
      badge: 'The badge.',
      site: 'The site.',
    });
    expect(() => parseCodebaseMapPayload(payload)).not.toThrow();
  });

  it('omits the description for nodes without a readable project.json', () => {
    projectRoot('libs/badge', {
      name: 'badge',
      metadata: { description: 'The badge.' },
    });
    const payload = mapNxGraphWithProjectDescriptions(
      graphData([
        { name: 'badge', root: 'libs/badge' },
        { name: 'absent', root: 'libs/absent' },
      ]),
      workspace,
    );
    expect(
      Object.fromEntries(
        payload.nodes.map((node) => [node.id, node.description]),
      ),
    ).toEqual({
      absent: undefined,
      badge: 'The badge.',
    });
    expect(() => parseCodebaseMapPayload(payload)).not.toThrow();
  });

  it('keeps the node sort order while enriching', () => {
    projectRoot('libs/zzz', {
      name: 'zzz',
      metadata: { description: 'Last.' },
    });
    projectRoot('libs/aaa', {
      name: 'aaa',
      metadata: { description: 'First.' },
    });
    const payload = mapNxGraphWithProjectDescriptions(
      graphData([
        { name: 'zzz', root: 'libs/zzz' },
        { name: 'aaa', root: 'libs/aaa' },
      ]),
      workspace,
    );
    expect(payload.nodes.map((node) => node.id)).toEqual(['aaa', 'zzz']);
  });
});
