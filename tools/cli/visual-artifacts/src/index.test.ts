import { describe, expect, it } from 'vitest';

import app from './index.ts';
import {
  listArtifactTypes,
  listFormats,
  listRendererPairs,
  listValidatorFormatIds,
} from './domain/registry';

describe('visual-artifacts CLI entry', () => {
  it('declares the app meta name and version', async () => {
    const meta =
      typeof app.meta === 'function' ? await app.meta() : await app.meta;
    expect(meta?.name).toBe('visual-artifacts');
    expect(meta?.version).toBe('0.4.0');
  });

  it('exposes the four commands as subcommands', async () => {
    const subCommands = (await app.subCommands) ?? {};
    expect(Object.keys(subCommands).sort()).toEqual([
      'build',
      'inspect',
      'list',
      'validate',
    ]);
  });

  it('registers the codebase-map, report, design-tokens and video artifact types with their renderer pairs', () => {
    expect(listArtifactTypes().map((entry) => entry.typeId)).toEqual([
      'codebase-map',
      'design-tokens',
      'report',
      'video',
    ]);
    expect(listRendererPairs()).toEqual([
      { typeId: 'codebase-map', formatId: 'html' },
      { typeId: 'design-tokens', formatId: 'html' },
      { typeId: 'report', formatId: 'html' },
      { typeId: 'video', formatId: 'mp4' },
    ]);
    expect(listFormats()).toEqual(['html', 'mp4']);
  });

  it('exposes a validator format id for every renderer format', () => {
    expect(listValidatorFormatIds()).toEqual(['html', 'mp4']);
  });
});
