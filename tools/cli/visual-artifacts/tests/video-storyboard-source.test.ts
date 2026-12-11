import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { isPlainObject } from '../src/domain/canonical';
import type { AdapterContext, Finding } from '../src/domain/types';
import { videoStoryboardSourceAdapter } from '../src/sources/video-storyboard';

const parents: string[] = [];

function tempWorkspace(): { root: string; context: AdapterContext } {
  const root = mkdtempSync(join(tmpdir(), 'visual-artifacts-storyboard-src-'));
  parents.push(root);
  return { root, context: { workspaceRoot: root, log: () => undefined } };
}

function writeWav(path: string, seconds: number): void {
  const sampleRate = 8000;
  const samples = Math.round(sampleRate * seconds);
  const dataBytes = samples * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);
  writeFileSync(path, buffer);
}

const scenes = [
  { template: 'title', duration_s: 2, data: { title: 'Hello', kicker: 'k' } },
  {
    template: 'terminal',
    duration_s: 2,
    data: { lines: [{ text: 'pnpm test', kind: 'cmd' }] },
  },
];

function document(
  storyboard: Record<string, unknown>,
): Record<string, unknown> {
  return {
    title: 'Story demo',
    compositionId: 'story-demo',
    duration_s: 4,
    width: 1280,
    height: 720,
    fps: 30,
    storyboard,
  };
}

async function loadAt(root: string, fileName: string) {
  const output = await videoStoryboardSourceAdapter.load(
    { kind: 'video-storyboard', path: fileName },
    { workspaceRoot: root, log: () => undefined },
  );
  return { ...output, findings: output.findings ?? [] };
}

function payloadOf(output: { payload: unknown }): Record<string, unknown> {
  if (!isPlainObject(output.payload)) {
    throw new Error('adapter payload is not an object');
  }
  const inner = output.payload.payload;
  if (!isPlainObject(inner)) {
    throw new Error('adapter wrapper payload is not an object');
  }
  return inner;
}

afterAll(() => {
  for (const parent of parents) {
    rmSync(parent, { recursive: true, force: true });
  }
});

describe('video-storyboard source adapter', () => {
  it('rejects a source ref of a foreign kind', async () => {
    const { context } = tempWorkspace();
    await expect(
      videoStoryboardSourceAdapter.load({ kind: 'inline', path: 'x' }, context),
    ).rejects.toThrow(/kind video-storyboard/);
  });

  it('loads a storyboard document, reconciles the duration and normalizes narration paths', async () => {
    const { root } = tempWorkspace();
    writeWav(join(root, 'voice.wav'), 1.5);
    writeFileSync(
      join(root, 'story.json'),
      JSON.stringify(
        document({
          scenes,
          captions: [{ scene: 0, text: 'Hello caption' }],
          narration: {
            mode: 'audio-files',
            tracks: [{ scene: 0, src: 'voice.wav', volume: 0.9 }],
          },
        }),
      ),
    );
    const output = await loadAt(root, 'story.json');
    expect(output.findings).toEqual([]);
    expect(output.provenance.sourceType).toBe('video-storyboard');
    const payload = payloadOf(output);
    expect(payload).toMatchObject({
      title: 'Story demo',
      compositionId: 'story-demo',
      duration_s: 4,
      fps: 30,
      width: 1280,
      height: 720,
    });
    const storyboard = payload.storyboard as Record<string, unknown>;
    const tracks = storyboard.narration as { tracks: { src: string }[] };
    expect(tracks.tracks[0]?.src).toBe('voice.wav');
    expect(output.fingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('resolves narration audio next to a document in a nested directory', async () => {
    const { root } = tempWorkspace();
    mkdirSync(join(root, 'nested'));
    writeWav(join(root, 'nested', 'voice.wav'), 1.5);
    writeFileSync(
      join(root, 'nested', 'story.json'),
      JSON.stringify(
        document({
          scenes,
          narration: {
            mode: 'audio-files',
            tracks: [{ scene: 0, src: 'voice.wav', volume: 1 }],
          },
        }),
      ),
    );
    const output = await loadAt(root, 'nested/story.json');
    expect(output.findings).toEqual([]);
    const storyboard = payloadOf(output).storyboard as {
      narration: { tracks: { src: string }[] };
    };
    expect(storyboard.narration.tracks[0]?.src).toBe('nested/voice.wav');
  });

  it('resolves diagram payload_ref files inside the workspace', async () => {
    const { root } = tempWorkspace();
    mkdirSync(join(root, 'maps'));
    writeFileSync(
      join(root, 'maps', 'graph.json'),
      JSON.stringify({
        title: 'Graph',
        nodes: [
          { id: 'a', label: 'alpha', kind: 'lib', group: 'g' },
          { id: 'b', label: 'beta', kind: 'app', group: 'g' },
        ],
        edges: [{ from: 'a', to: 'b', kind: 'static' }],
        layout: { algorithm: 'elk-layered', options: {} },
      }),
    );
    writeFileSync(
      join(root, 'story.json'),
      JSON.stringify(
        document({
          scenes: [
            {
              template: 'diagram',
              duration_s: 4,
              data: { payload_ref: 'maps/graph.json', focus: ['a'] },
            },
          ],
        }),
      ),
    );
    const output = await loadAt(root, 'story.json');
    expect(output.findings).toEqual([]);
    const scene = (
      payloadOf(output).storyboard as {
        scenes: { data: Record<string, unknown> }[];
      }
    ).scenes[0];
    expect(scene?.data).toMatchObject({
      focus: ['a'],
    });
    expect(scene?.data.payload).toMatchObject({ title: 'Graph' });
    expect(JSON.stringify(scene)).not.toContain('payload_ref');
  });

  it('errors when a payload_ref escapes the workspace root', async () => {
    const { root } = tempWorkspace();
    mkdirSync(join(root, 'story'));
    writeFileSync(
      join(root, 'story', 'story.json'),
      JSON.stringify(
        document({
          scenes: [
            {
              template: 'diagram',
              duration_s: 4,
              data: { payload_ref: '../../../etc/passwd.json' },
            },
          ],
        }),
      ),
    );
    const output = await loadAt(root, 'story/story.json');
    expect(output.findings).toEqual([
      expect.objectContaining({
        code: 'VA-STORYBOARD-REF-INVALID',
        severity: 'error',
      }),
    ]);
  });

  it('errors on a document that is not valid JSON', async () => {
    const { root } = tempWorkspace();
    writeFileSync(join(root, 'story.json'), '{ nope');
    const output = await loadAt(root, 'story.json');
    expect(output.findings[0]).toMatchObject({
      code: 'VA-STORYBOARD-REF-INVALID',
      severity: 'error',
    });
    expect(String(output.findings[0]?.message)).toContain('not valid JSON');
  });

  it('errors on a sourceDir payload instead of a storyboard payload', async () => {
    const { root } = tempWorkspace();
    writeFileSync(
      join(root, 'story.json'),
      JSON.stringify({
        title: 'demo',
        compositionId: 'demo',
        duration_s: 1,
        width: 320,
        height: 240,
        fps: 30,
        sourceDir: 'projects/demo',
      }),
    );
    const output = await loadAt(root, 'story.json');
    expect(output.findings[0]).toMatchObject({
      code: 'VA-STORYBOARD-REF-INVALID',
      severity: 'error',
    });
    expect(output.findings[0]?.message).toContain('storyboard payload variant');
  });

  it('errors when fps is not a frame-integer rate', async () => {
    const { root } = tempWorkspace();
    writeFileSync(
      join(root, 'story.json'),
      JSON.stringify({ ...document({ scenes }), fps: 29.97 }),
    );
    const output = await loadAt(root, 'story.json');
    expect(output.findings).toEqual([
      expect.objectContaining({
        code: 'VA-STORYBOARD-INVALID',
        path: 'fps',
      }),
    ]);
  });

  it('errors on schema violations before content checks', async () => {
    const { root } = tempWorkspace();
    writeFileSync(
      join(root, 'story.json'),
      JSON.stringify(document({ scenes: [], extra: true })),
    );
    const output = await loadAt(root, 'story.json');
    expect(output.findings).toHaveLength(1);
    expect(output.findings[0]).toMatchObject({
      code: 'VA-STORYBOARD-REF-INVALID',
    });
    expect(String(output.findings[0]?.message)).toContain(
      'does not match its schema',
    );
  });

  it('errors on missing and overflowing narration audio facts', async () => {
    const { root } = tempWorkspace();
    writeWav(join(root, 'long.wav'), 3);
    writeFileSync(
      join(root, 'story.json'),
      JSON.stringify(
        document({
          scenes,
          narration: {
            mode: 'audio-files',
            tracks: [
              { scene: 0, src: 'missing.wav' },
              { scene: 0, src: 'long.wav' },
            ],
          },
        }),
      ),
    );
    const output = await loadAt(root, 'story.json');
    const byCode = new Map<string, Finding>(
      output.findings.map((finding) => [finding.code, finding]),
    );
    expect(byCode.get('VA-STORYBOARD-AUDIO-MISSING')).toMatchObject({
      path: 'narration/tracks/0',
      severity: 'error',
    });
    expect(byCode.get('VA-STORYBOARD-AUDIO-OVERFLOW')).toMatchObject({
      path: 'narration/tracks/1',
      severity: 'error',
    });
    expect(
      String(byCode.get('VA-STORYBOARD-AUDIO-OVERFLOW')?.message),
    ).toContain('3s');
  });

  it('warns on clipped captions but still produces a payload', async () => {
    const { root } = tempWorkspace();
    writeFileSync(
      join(root, 'story.json'),
      JSON.stringify(
        document({
          scenes,
          captions: [{ scene: 0, text: 'late', offset_s: 1.99, duration_s: 2 }],
        }),
      ),
    );
    const output = await loadAt(root, 'story.json');
    expect(output.findings).toEqual([
      expect.objectContaining({
        code: 'VA-STORYBOARD-CAPTION-RANGE',
        severity: 'warning',
        path: 'captions/0',
      }),
    ]);
    expect(payloadOf(output).title).toBe('Story demo');
  });

  it('errors on external URLs inside the document', async () => {
    const { root } = tempWorkspace();
    writeFileSync(
      join(root, 'story.json'),
      JSON.stringify(
        document({
          scenes: [
            {
              template: 'title',
              duration_s: 2,
              data: { title: 'see https://cdn.example/x.png' },
            },
          ],
        }),
      ),
    );
    const output = await loadAt(root, 'story.json');
    const codes = output.findings.map((finding) => finding.code);
    expect(codes).toContain('VA-STORYBOARD-INVALID');
    expect(codes).toContain('VA-STORYBOARD-REF-INVALID');
  });

  it('produces a stable fingerprint across loads and a different one after edits', async () => {
    const { root } = tempWorkspace();
    const path = join(root, 'story.json');
    writeFileSync(path, JSON.stringify(document({ scenes })));
    const first = await loadAt(root, 'story.json');
    const second = await loadAt(root, 'story.json');
    expect(second.fingerprint).toBe(first.fingerprint);
    writeFileSync(
      path,
      JSON.stringify(
        document({
          scenes: [
            scenes[0] ?? {},
            { template: 'end-card', duration_s: 2, data: { title: 'Bye' } },
          ],
        }),
      ),
    );
    const edited = await loadAt(root, 'story.json');
    expect(edited.fingerprint).not.toBe(first.fingerprint);
  });
});
