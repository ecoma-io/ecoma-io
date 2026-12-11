import { describe, expect, it } from 'vitest';

import app from '../src/index';
import {
  listArtifactTypes,
  listFormats,
  listRendererPairs,
  listValidatorFormatIds,
} from '../src/domain/registry';

describe('visual-artifacts CLI entry', () => {
  it('declares the app meta name and version', async () => {
    const meta =
      typeof app.meta === 'function' ? await app.meta() : await app.meta;
    expect(meta?.name).toBe('visual-artifacts');
    expect(meta?.version).toBe('0.5.0');
  });

  it('exposes the lifecycle and narration commands as subcommands', async () => {
    const subCommands = (await app.subCommands) ?? {};
    expect(Object.keys(subCommands).sort()).toEqual([
      'build',
      'inspect',
      'list',
      'narrate',
      'transcribe',
      'validate',
    ]);
  });

  it('registers every artifact type with an html renderer pair and video with mp4', () => {
    const typeIds = listArtifactTypes().map((entry) => entry.typeId);
    expect(typeIds).toEqual([
      'accessibility-review',
      'architecture-assessment',
      'architecture-map',
      'audit-report',
      'branching-scenario',
      'code-quality-report',
      'codebase-map',
      'context-map',
      'dependency-audit',
      'design-tokens',
      'domain-model',
      'feature-design',
      'flow-map',
      'interactive-book',
      'investigation-report',
      'knowledge-map',
      'lesson',
      'pr-walkthrough',
      'quiz',
      'report',
      'research-report',
      'security-report',
      'timeline',
      'ui-catalog',
      'ui-prototype',
      'video',
    ]);
    expect(listRendererPairs()).toEqual([
      ...typeIds
        .filter((typeId) => typeId !== 'video')
        .map((typeId) => ({ typeId, formatId: 'html' })),
      { typeId: 'video', formatId: 'mp4' },
    ]);
    expect(listFormats()).toEqual(['html', 'mp4']);
  });

  it('exposes a validator format id for every renderer format', () => {
    expect(listValidatorFormatIds()).toEqual(['html', 'mp4']);
  });
});
