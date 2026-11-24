import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { formatCodebaseMap } from './codebase-map-command.ts';

const fixture = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '.fixtures/codebase-map-graph.json'),
    'utf8',
  ),
) as unknown;
const snap = readFileSync(
  join(import.meta.dirname, '.snapshots/codebase-map.snap'),
  'utf8',
);

describe('formatCodebaseMap', () => {
  it('renders one sorted line per Nx project like the recorded snapshot', () => {
    expect(`${formatCodebaseMap(fixture)}\n`).toBe(snap);
  });

  it('renders an empty map for a graph without projects', () => {
    expect(formatCodebaseMap({ graph: { nodes: {} } })).toBe('');
    expect(formatCodebaseMap(undefined)).toBe('');
  });
});
