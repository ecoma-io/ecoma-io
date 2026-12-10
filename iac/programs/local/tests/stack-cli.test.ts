import { describe, expect, it } from 'vitest';

import { requirePreviewImageId, stackSubcommand } from '../src/stack-cli';

describe('stack subcommand parsing', () => {
  it('accepts up, destroy and refresh', () => {
    expect(stackSubcommand(['up'])).toBe('up');
    expect(stackSubcommand(['destroy'])).toBe('destroy');
    expect(stackSubcommand(['refresh'])).toBe('refresh');
  });

  it('rejects a missing subcommand before any pulumi side effect runs', () => {
    expect(() => stackSubcommand([])).toThrow(/usage: tsx scripts\/stack.ts/u);
  });

  it('rejects unknown subcommands with the received value', () => {
    expect(() => stackSubcommand(['upl'])).toThrow(/got upl/u);
  });
});

describe('preview image id reading', () => {
  it('returns the trimmed image id from the iid file content', () => {
    expect(requirePreviewImageId(' sha256:abc\n', '/tmp/iid')).toBe(
      'sha256:abc',
    );
  });

  it('rejects an empty iid file with an actionable message', () => {
    expect(() => requirePreviewImageId(' \n', '/tmp/iid')).toThrow(
      /empty \/tmp\/iid; re-run nx build preview-container first/u,
    );
  });
});
