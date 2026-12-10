import { describe, expect, it } from 'vitest';

import { ArtifactError } from '../../domain/errors';
import { layeredLayout, nodeBoxSize } from './layout';

const NODES = [
  { id: 'a', width: 120, height: 40 },
  { id: 'b', width: 120, height: 40 },
  { id: 'c', width: 120, height: 40 },
];

const EDGES = [
  { id: 'e1', sources: ['a'], targets: ['b'] },
  { id: 'e2', sources: ['b'], targets: ['c'] },
];

describe('node box sizing', () => {
  it('never shrinks below the minimum width', () => {
    expect(nodeBoxSize('A').width).toBe(120);
  });

  it('caps the width for long labels', () => {
    expect(nodeBoxSize('x'.repeat(120)).width).toBe(320);
  });

  it('grows the height when a sublabel is present', () => {
    expect(nodeBoxSize('Alpha').height).toBe(40);
    expect(nodeBoxSize('Alpha', 'Nuxt').height).toBe(56);
  });
});

describe('layered layout', () => {
  it('assigns a finite positive rect to every node', async () => {
    const rects = await layeredLayout(NODES, EDGES);
    expect(rects.size).toBe(3);
    for (const rect of rects.values()) {
      expect(Number.isFinite(rect.x)).toBe(true);
      expect(Number.isFinite(rect.y)).toBe(true);
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.height).toBeGreaterThan(0);
    }
  });

  it('lays nodes out along the requested direction', async () => {
    const rects = await layeredLayout(NODES, EDGES, {
      'elk.direction': 'RIGHT',
    });
    expect(rects.get('a')?.x).toBeLessThan(rects.get('b')?.x ?? 0);
    expect(rects.get('b')?.x).toBeLessThan(rects.get('c')?.x ?? 0);
  });

  it('produces identical rects for repeated runs on the same graph', async () => {
    const first = await layeredLayout(NODES, EDGES);
    const second = await layeredLayout(NODES, EDGES);
    expect([...first.entries()]).toEqual([...second.entries()]);
  });

  it('wraps an edge to an unknown node in an ArtifactError', async () => {
    await expect(
      layeredLayout(NODES, [{ id: 'e', sources: ['a'], targets: ['ghost'] }]),
    ).rejects.toThrow(ArtifactError);
    await expect(
      layeredLayout(NODES, [{ id: 'e', sources: ['a'], targets: ['ghost'] }]),
    ).rejects.toThrow(/graph layout failed/u);
  });
});
