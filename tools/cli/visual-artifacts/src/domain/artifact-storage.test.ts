import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import {
  allocateSlugOutput,
  ENTRY_DATETIME_PATTERN,
  latestPriorSidecarPath,
  slugOutputPaths,
  slugTimestampOf,
  slugTimestampOfMillis,
} from './artifact-storage';
import { ArtifactError } from './errors';

let root: string;

function caseRoot(name: string): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function priorDir(
  artifactsRoot: string,
  timestamp: string,
  slug: string,
): string {
  const dir = join(artifactsRoot, `${timestamp}-${slug}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function writeSidecar(dir: string, slug: string, formatId: string): void {
  writeFileSync(join(dir, `${slug}.${formatId}.va.json`), '{}');
}

function entryNames(artifactsRoot: string): string[] {
  return readdirSync(artifactsRoot).sort();
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'visual-artifacts-storage-'));
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('slugTimestampOf', () => {
  it('formats a UTC timestamp with zero padding', () => {
    expect(slugTimestampOf(new Date('2026-12-09T14:32:05Z'))).toBe(
      '20261209T143205Z',
    );
    expect(slugTimestampOf(new Date('2026-02-05T03:04:09Z'))).toBe(
      '20260205T030409Z',
    );
  });
});

describe('slugTimestampOfMillis', () => {
  it('formats a UTC timestamp with a three-digit millisecond suffix', () => {
    expect(slugTimestampOfMillis(new Date('2026-12-10T10:15:00.123Z'))).toBe(
      '20261210T101500.123Z',
    );
    expect(slugTimestampOfMillis(new Date('2026-12-10T10:15:00Z'))).toBe(
      '20261210T101500.000Z',
    );
    expect(slugTimestampOfMillis(new Date('2026-12-10T10:15:00.007Z'))).toBe(
      '20261210T101500.007Z',
    );
  });
});

describe('slugOutputPaths', () => {
  const at = new Date('2026-12-09T14:32:05Z');

  it('computes the timestamped directory, output and sidecar paths', () => {
    expect(slugOutputPaths('maps', 'system-map', 'html', at)).toEqual({
      outputDir: join('maps', '20261209T143205Z-system-map'),
      outputPath: join(
        'maps',
        '20261209T143205Z-system-map',
        'system-map.html',
      ),
      sidecarPath: join(
        'maps',
        '20261209T143205Z-system-map',
        'system-map.html.va.json',
      ),
    });
  });

  it('uses the format id as the file extension', () => {
    expect(slugOutputPaths('maps', 'clip', 'mp4', at).outputPath).toContain(
      'clip.mp4',
    );
  });

  it('rejects slugs outside lowercase kebab-case', () => {
    for (const slug of ['Map', '', 'a--b', '-a', 'a-', 'a_b', 'a/b']) {
      expect(() => slugOutputPaths('maps', slug, 'html', at)).toThrow(
        ArtifactError,
      );
    }
  });
});

describe('ENTRY_DATETIME_PATTERN', () => {
  it('matches whole-second and millisecond entry names but not truncated ones', () => {
    const pattern = new RegExp(`^${ENTRY_DATETIME_PATTERN}-system-map$`);
    expect(pattern.test('20261210T101500Z-system-map')).toBe(true);
    expect(pattern.test('20261210T101500.123Z-system-map')).toBe(true);
    expect(pattern.test('20261210T1015Z-system-map')).toBe(false);
    expect(pattern.test('20261210T101500.12Z-system-map')).toBe(false);
  });
});

describe('allocateSlugOutput', () => {
  const at = new Date('2026-12-10T10:15:00.000Z');

  it('creates the artifacts root and allocates the whole-second directory', () => {
    const artifactsRoot = join(root, 'alloc-fresh');
    const allocation = allocateSlugOutput(
      artifactsRoot,
      'system-map',
      'html',
      at,
      () => new Date('2026-12-10T10:15:00.123Z'),
    );
    expect(allocation.outputDir).toBe(
      join(artifactsRoot, '20261210T101500Z-system-map'),
    );
    expect(allocation.at).toBe(at);
    expect(readdirSync(artifactsRoot)).toEqual(['20261210T101500Z-system-map']);
  });

  it('falls back to a millisecond directory when the whole-second directory exists', () => {
    const artifactsRoot = caseRoot('alloc-ms-fallback');
    priorDir(artifactsRoot, '20261210T101500Z', 'system-map');
    const allocation = allocateSlugOutput(
      artifactsRoot,
      'system-map',
      'html',
      at,
      () => new Date('2026-12-10T10:15:00.123Z'),
    );
    expect(allocation.outputDir).toBe(
      join(artifactsRoot, '20261210T101500.123Z-system-map'),
    );
    expect(allocation.at).toEqual(new Date('2026-12-10T10:15:00.123Z'));
    expect(entryNames(artifactsRoot)).toEqual([
      '20261210T101500.123Z-system-map',
      '20261210T101500Z-system-map',
    ]);
  });

  it('throws after exhausting the allocation attempts', () => {
    const artifactsRoot = caseRoot('alloc-exhausted');
    priorDir(artifactsRoot, '20261210T101500Z', 'system-map');
    priorDir(artifactsRoot, '20261210T101500.123Z', 'system-map');
    expect(() =>
      allocateSlugOutput(
        artifactsRoot,
        'system-map',
        'html',
        at,
        () => new Date('2026-12-10T10:15:00.123Z'),
      ),
    ).toThrow(/cannot allocate a free artifact directory for slug system-map/u);
  });

  it('wraps an artifacts root that cannot be created into an ArtifactError', () => {
    const blockers = caseRoot('alloc-blocked');
    const blockerFile = join(blockers, 'blocker');
    writeFileSync(blockerFile, 'not a directory');
    expect(() =>
      allocateSlugOutput(join(blockerFile, 'deeper'), 'system-map', 'html', at),
    ).toThrow(/cannot create artifacts root/u);
  });
});

describe('latestPriorSidecarPath', () => {
  it('returns undefined when the artifacts root does not exist', () => {
    expect(
      latestPriorSidecarPath(join(root, 'absent'), 'system-map', 'html', ''),
    ).toBeUndefined();
  });

  it('returns the latest sidecar of the same slug', () => {
    const artifactsRoot = caseRoot('latest-wins');
    const older = priorDir(artifactsRoot, '20261209T143205Z', 'system-map');
    const newer = priorDir(artifactsRoot, '20261209T150000Z', 'system-map');
    writeSidecar(older, 'system-map', 'html');
    writeSidecar(newer, 'system-map', 'html');
    expect(
      latestPriorSidecarPath(artifactsRoot, 'system-map', 'html', ''),
    ).toBe(join(newer, 'system-map.html.va.json'));
  });

  it('does not match a longer slug sharing the suffix', () => {
    const artifactsRoot = caseRoot('suffix-boundary');
    priorDir(artifactsRoot, '20261209T143205Z', 'system-map');
    expect(
      latestPriorSidecarPath(artifactsRoot, 'map', 'html', ''),
    ).toBeUndefined();
  });

  it('skips the excluded directory and falls back to the newest sidecar', () => {
    const artifactsRoot = caseRoot('exclude-and-fallback');
    const excluded = priorDir(artifactsRoot, '20261209T160000Z', 'system-map');
    const bare = priorDir(artifactsRoot, '20261209T170000Z', 'system-map');
    const older = priorDir(artifactsRoot, '20261209T150000Z', 'system-map');
    writeSidecar(excluded, 'system-map', 'html');
    writeSidecar(older, 'system-map', 'html');
    expect(
      latestPriorSidecarPath(artifactsRoot, 'system-map', 'html', excluded),
    ).toBe(join(older, 'system-map.html.va.json'));
    expect(bare).toBeDefined();
  });

  it('ignores entries that are files with directory-shaped names', () => {
    const artifactsRoot = caseRoot('file-entry');
    const dir = priorDir(artifactsRoot, '20261209T143205Z', 'system-map');
    writeSidecar(dir, 'system-map', 'html');
    writeFileSync(
      join(artifactsRoot, '20261209T200000Z-system-map'),
      'not a directory',
    );
    expect(
      latestPriorSidecarPath(artifactsRoot, 'system-map', 'html', ''),
    ).toBe(join(dir, 'system-map.html.va.json'));
  });

  it('accepts a millisecond-timestamped directory holding a sidecar without an output file', () => {
    const artifactsRoot = caseRoot('ms-drift-baseline');
    const orphan = priorDir(
      artifactsRoot,
      '20261210T101500.123Z',
      'system-map',
    );
    writeSidecar(orphan, 'system-map', 'html');
    expect(
      latestPriorSidecarPath(artifactsRoot, 'system-map', 'html', ''),
    ).toBe(join(orphan, 'system-map.html.va.json'));
  });
});
