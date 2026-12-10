import { describe, expect, it } from 'vitest';

import { ArtifactError } from '../domain/errors';
import {
  mapNxArchitecture,
  parseNxGraphDocument,
  type NxArchitectureInput,
} from './nx-architecture';

const INPUT: NxArchitectureInput = {
  projects: [
    { name: 'home-site', root: 'apps/webs/home-site' },
    { name: 'ui-badge', root: 'libs/ui/primitives/badge' },
    { name: 'devtools', root: 'tools/cli/devtools' },
  ],
  dependencies: [
    { source: 'home-site', target: 'ui-badge', type: 'static' },
    { source: 'home-site', target: 'ui-badge', type: 'implicit' },
    { source: 'devtools', target: 'ghost', type: 'static' },
  ],
};

describe('nx graph document parsing', () => {
  it('maps nodes and dependency entries', () => {
    const parsed = parseNxGraphDocument({
      graph: {
        nodes: {
          'home-site': { data: { root: 'apps/webs/home-site' } },
          'no-root': {},
        },
        dependencies: {
          'home-site': [
            { source: 'home-site', target: 'ui-badge', type: 'static' },
          ],
        },
      },
    });
    expect(parsed.projects).toEqual([
      { name: 'home-site', root: 'apps/webs/home-site' },
      { name: 'no-root', root: '' },
    ]);
    expect(parsed.dependencies).toEqual([
      { source: 'home-site', target: 'ui-badge', type: 'static' },
    ]);
  });

  it('rejects output without a graph field', () => {
    expect(() => parseNxGraphDocument({})).toThrow(ArtifactError);
  });

  it('rejects a dependency entry without string fields', () => {
    expect(() =>
      parseNxGraphDocument({
        graph: {
          nodes: {},
          dependencies: { a: [{ source: 'a', target: 1, type: 'static' }] },
        },
      }),
    ).toThrow(/must have string "source", "target" and "type" fields/u);
  });
});

describe('nx architecture mapping', () => {
  it('groups projects under one software system per root bucket', () => {
    const payload = mapNxArchitecture(INPUT);
    const systems = payload.elements.filter(
      (element) => element.kind === 'software-system',
    );
    expect(systems.map((system) => system.id)).toEqual([
      'applications',
      'libraries',
      'tooling',
    ]);
    const homeSite = payload.elements.find(
      (element) => element.id === 'home-site',
    );
    expect(homeSite?.kind).toBe('container');
    expect(homeSite?.parent).toBe('applications');
    expect(homeSite?.description).toBe('apps/webs/home-site');
  });

  it('keeps one relationship per project pair and drops unknown targets', () => {
    const payload = mapNxArchitecture(INPUT);
    expect(payload.relationships).toEqual([
      { from: 'home-site', to: 'ui-badge', interaction: 'sync' },
    ]);
  });

  it('declares landscape and container views', () => {
    const payload = mapNxArchitecture(INPUT);
    expect(payload.views).toEqual([
      { id: 'landscape', title: 'Landscape', kind: 'landscape' },
      { id: 'containers', title: 'Projects by bucket', kind: 'container' },
    ]);
  });

  it('produces a payload that satisfies its own parser', () => {
    expect(() => mapNxArchitecture(INPUT)).not.toThrow();
  });

  it('disambiguates a container whose kebab id collides with a bucket id', () => {
    const payload = mapNxArchitecture({
      projects: [
        { name: 'workspace', root: '.' },
        { name: 'ui-badge', root: 'libs/ui/primitives/badge' },
      ],
      dependencies: [
        { source: 'workspace', target: 'ui-badge', type: 'static' },
      ],
    });
    const ids = payload.elements.map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    const rootContainer = payload.elements.find(
      (element) => element.name === 'workspace',
    );
    expect(rootContainer?.kind).toBe('container');
    expect(rootContainer?.parent).toBe('workspace');
    expect(payload.relationships).toEqual([
      { from: 'workspace-2', to: 'ui-badge', interaction: 'sync' },
    ]);
  });
});
