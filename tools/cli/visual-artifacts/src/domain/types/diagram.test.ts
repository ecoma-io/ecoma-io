import { describe, expect, it } from 'vitest';

import { parseDiagramPayload } from './diagram';

const VALID = {
  title: 'Publish path',
  nodes: [
    { id: 'ingest', label: 'Ingest', kind: 'service' },
    { id: 'store', label: 'Store', description: 'Durable storage.' },
  ],
  edges: [{ from: 'ingest', to: 'store', label: 'writes', variant: 'async' }],
  boundaries: [{ id: 'core', label: 'Core', contains: ['ingest'] }],
} as const;

describe('diagram payload parsing', () => {
  it('accepts a payload with nodes, edges and boundaries', () => {
    expect(parseDiagramPayload(VALID, 'diagram')).toEqual(VALID);
  });

  it('rejects a payload without nodes', () => {
    expect(() =>
      parseDiagramPayload({ title: 'Empty', nodes: [], edges: [] }, 'diagram'),
    ).toThrow(/diagram \/nodes must NOT have fewer than 1 items/u);
  });

  it('rejects a node id with uppercase or separators', () => {
    expect(() =>
      parseDiagramPayload(
        {
          title: 'Bad',
          nodes: [{ id: 'Ingest Node', label: 'Ingest' }],
          edges: [],
        },
        'diagram',
      ),
    ).toThrow(/diagram \/nodes\/0\/id must match pattern/u);
  });

  it('rejects duplicate node ids', () => {
    expect(() =>
      parseDiagramPayload(
        {
          title: 'Dup',
          nodes: [
            { id: 'ingest', label: 'Ingest' },
            { id: 'ingest', label: 'Ingest again' },
          ],
          edges: [],
        },
        'diagram',
      ),
    ).toThrow(/nodes\/1\/id node id "ingest" is used more than once/u);
  });

  it('rejects an edge endpoint outside the node set', () => {
    expect(() =>
      parseDiagramPayload(
        {
          title: 'Dangling',
          nodes: [{ id: 'ingest', label: 'Ingest' }],
          edges: [{ from: 'ghost', to: 'ingest' }],
        },
        'diagram',
      ),
    ).toThrow(/edges\/0\/from "ghost" does not match any node id/u);
  });

  it('rejects a boundary member outside the node set', () => {
    expect(() =>
      parseDiagramPayload(
        {
          title: 'Bad boundary',
          nodes: [{ id: 'ingest', label: 'Ingest' }],
          edges: [],
          boundaries: [{ id: 'core', label: 'Core', contains: ['ghost'] }],
        },
        'diagram',
      ),
    ).toThrow(/boundaries\/0\/contains\/0 "ghost" does not match any node id/u);
  });

  it('rejects a node claimed by two boundaries', () => {
    expect(() =>
      parseDiagramPayload(
        {
          title: 'Overlap',
          nodes: [{ id: 'ingest', label: 'Ingest' }],
          edges: [],
          boundaries: [
            { id: 'one', label: 'One', contains: ['ingest'] },
            { id: 'two', label: 'Two', contains: ['ingest'] },
          ],
        },
        'diagram',
      ),
    ).toThrow(
      /boundaries\/1\/contains\/0 node "ingest" is already contained by boundary "one"/u,
    );
  });

  it('rejects duplicate boundary ids', () => {
    expect(() =>
      parseDiagramPayload(
        {
          title: 'Dup boundary',
          nodes: [
            { id: 'one', label: 'One' },
            { id: 'two', label: 'Two' },
          ],
          edges: [],
          boundaries: [
            { id: 'core', label: 'Core', contains: ['one'] },
            { id: 'core', label: 'Core again', contains: ['two'] },
          ],
        },
        'diagram',
      ),
    ).toThrow(/boundaries\/1\/id boundary id "core" is used more than once/u);
  });

  it('rejects an unknown edge variant', () => {
    expect(() =>
      parseDiagramPayload(
        {
          title: 'Bad variant',
          nodes: [
            { id: 'one', label: 'One' },
            { id: 'two', label: 'Two' },
          ],
          edges: [{ from: 'one', to: 'two', variant: 'dashed' }],
        },
        'diagram',
      ),
    ).toThrow(/diagram \/edges\/0\/variant must be equal/u);
  });
});
