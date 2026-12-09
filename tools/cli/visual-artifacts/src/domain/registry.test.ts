import { describe, expect, it } from 'vitest';

import { ArtifactError } from './errors';
import {
  listArtifactTypes,
  listFormats,
  listRendererPairs,
  lookupArtifactType,
  lookupRenderer,
  lookupSourceAdapter,
  lookupValidator,
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
  validatePayload,
} from './registry';
import type { OutputValidator, Renderer, SourceAdapter } from './types';
import { codebaseMapArtifactType } from './types/codebase-map';

registerArtifactType(codebaseMapArtifactType);
registerRenderer({
  typeId: codebaseMapArtifactType.typeId,
  formatId: 'html',
  render: () =>
    Promise.resolve({
      formatId: 'html',
      bytes: new Uint8Array(),
      sidecarPatch: {},
    }),
});
registerValidator({ formatId: 'html', validate: () => [] });
registerSourceAdapter({
  sourceType: 'inline',
  load: () =>
    Promise.resolve({
      payload: null,
      fingerprint: 'sha256:0',
      provenance: { sourceType: 'inline', ref: { kind: 'nx-graph' } },
    }),
});

describe('duplicate registration', () => {
  it('rejects a duplicate artifact type', () => {
    expect(() => {
      registerArtifactType({ ...codebaseMapArtifactType });
    }).toThrow(/already registered/u);
  });

  it('rejects a duplicate renderer pair', () => {
    const renderer: Renderer = {
      typeId: codebaseMapArtifactType.typeId,
      formatId: 'html',
      render: () =>
        Promise.resolve({
          formatId: 'html',
          bytes: new Uint8Array(),
          sidecarPatch: {},
        }),
    };
    expect(() => {
      registerRenderer(renderer);
    }).toThrow(/already registered/u);
  });

  it('rejects a duplicate validator format', () => {
    const validator: OutputValidator = {
      formatId: 'html',
      validate: () => [],
    };
    expect(() => {
      registerValidator(validator);
    }).toThrow(/already registered/u);
  });

  it('rejects a duplicate source adapter', () => {
    const adapter: SourceAdapter = {
      sourceType: 'inline',
      load: () =>
        Promise.resolve({
          payload: null,
          fingerprint: 'sha256:0',
          provenance: { sourceType: 'inline', ref: { kind: 'nx-graph' } },
        }),
    };
    expect(() => {
      registerSourceAdapter(adapter);
    }).toThrow(/already registered/u);
  });
});

describe('lookup misses', () => {
  it('lists available renderer pairs on a renderer miss', () => {
    expect(() => lookupRenderer(codebaseMapArtifactType.typeId, 'pdf')).toThrow(
      /available pairs: \(codebase-map, html\)/u,
    );
  });

  it('lists registered artifact types on an unknown type', () => {
    expect(() => lookupArtifactType('nope')).toThrow(
      /unknown artifact type nope; registered types: codebase-map/u,
    );
  });

  it('lists registered formats on a validator miss', () => {
    expect(() => lookupValidator('pdf')).toThrow(
      /no validator for format pdf/u,
    );
  });

  it('lists registered source types on an adapter miss', () => {
    expect(() => lookupSourceAdapter('ftp')).toThrow(
      /no source adapter for ftp/u,
    );
  });

  it('throws an ArtifactError on every lookup miss', () => {
    expect(() => lookupValidator('pdf')).toThrow(ArtifactError);
  });
});

describe('listings', () => {
  it('lists the registered renderer pair and formats sorted', () => {
    expect(listRendererPairs()).toEqual([
      { typeId: 'codebase-map', formatId: 'html' },
    ]);
    expect(listFormats()).toEqual(['html']);
    expect(listArtifactTypes().map((entry) => entry.typeId)).toEqual([
      'codebase-map',
    ]);
  });
});

describe('validatePayload', () => {
  it('accepts the codebase-map fixture payload', () => {
    expect(() => {
      validatePayload('codebase-map', codebaseMapArtifactType.fixtures[0]);
    }).not.toThrow();
  });

  it('rejects a payload with an unknown node kind and names the offending path', () => {
    const payload = {
      ...(codebaseMapArtifactType.fixtures[0] as object),
      nodes: [
        { id: 'x', label: 'x', kind: 'bogus', group: '', description: '' },
      ],
    };
    expect(() => {
      validatePayload('codebase-map', payload);
    }).toThrow(/nodes\/0\/kind/u);
  });

  it('rejects an unknown artifact type', () => {
    expect(() => {
      validatePayload('nope', {});
    }).toThrow(/unknown artifact type/u);
  });
});
