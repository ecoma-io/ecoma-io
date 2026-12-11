import { describe, expect, it } from 'vitest';

import type {
  StoryboardScene,
  VideoStoryboardContent,
} from '../domain/types/video';
import {
  AUDIO_OVERFLOW_TOLERANCE_S,
  MAX_TOTAL_DURATION_S,
  validateStoryboard,
} from './validate';
import type { StoryboardAudioFact } from './validate';

function titleScene(
  duration_s = 2,
  data: Record<string, unknown> = { title: 'Hello' },
): StoryboardScene {
  return { template: 'title', duration_s, data };
}

function content(
  overrides: Partial<VideoStoryboardContent> = {},
): VideoStoryboardContent {
  return {
    scenes: [titleScene()],
    ...overrides,
  };
}

function fact(
  exists: boolean,
  durationS?: number,
  hasAudioStream = durationS !== undefined,
): StoryboardAudioFact {
  return {
    exists,
    durationS,
    hasAudioStream,
    sha256: exists ? 'f'.repeat(64) : undefined,
  };
}

function diagramPayload(nodeCount = 2) {
  return {
    title: 'Graph',
    nodes: Array.from({ length: nodeCount }, (_, index) => ({
      id: `n${index}`,
      label: `node ${index}`,
      kind: 'lib',
      group: 'g',
    })),
    edges: nodeCount > 1 ? [{ from: 'n0', to: 'n1', kind: 'static' }] : [],
    layout: { algorithm: 'elk-layered', options: {} },
  };
}

describe('storyboard validation', () => {
  it('accepts a minimal storyboard without findings', () => {
    expect(validateStoryboard(content(), 30, [])).toEqual([]);
  });

  it('rejects scene durations outside the 0.5-60s window and oversized totals', () => {
    const findings = validateStoryboard(
      content({ scenes: [titleScene(0.2), titleScene(61)] }),
      30,
      [],
    );
    expect(findings).toHaveLength(2);
    expect(findings[0]).toMatchObject({
      code: 'VA-STORYBOARD-INVALID',
      path: 'scenes/0/duration_s',
    });
    expect(findings[1]).toMatchObject({
      code: 'VA-STORYBOARD-INVALID',
      path: 'scenes/1/duration_s',
    });
    const manySlow = Array.from({ length: 4 }, () => titleScene(50));
    const total = validateStoryboard(content({ scenes: manySlow }), 30, []);
    expect(
      total.some(
        (entry) =>
          entry.code === 'VA-STORYBOARD-INVALID' && entry.path === 'scenes',
      ),
    ).toBe(true);
    expect(MAX_TOTAL_DURATION_S).toBe(180);
  });

  it('rejects a scene list without scenes', () => {
    const findings = validateStoryboard(content({ scenes: [] }), 30, []);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-STORYBOARD-INVALID',
      path: 'scenes',
    });
  });

  it('rejects unknown keys and missing required fields per template', () => {
    const findings = validateStoryboard(
      content({
        scenes: [
          {
            template: 'title',
            duration_s: 2,
            data: { kicker: 'k', surprise: 1 },
          },
        ],
      }),
      30,
      [],
    );
    const surprise = findings.find(
      (finding) => finding.path === 'scenes/0/data/surprise',
    );
    expect(surprise).toMatchObject({ code: 'VA-STORYBOARD-INVALID' });
    expect(String(surprise?.message)).toContain('is not a field');
    const missingTitle = validateStoryboard(
      content({ scenes: [{ template: 'title', duration_s: 2, data: {} }] }),
      30,
      [],
    );
    expect(missingTitle).toContainEqual(
      expect.objectContaining({ path: 'scenes/0/data/title' }),
    );
    const unknownTemplate = validateStoryboard(
      content({
        scenes: [
          {
            template: 'magic' as StoryboardScene['template'],
            duration_s: 2,
            data: {},
          },
        ],
      }),
      30,
      [],
    );
    const templateFinding = unknownTemplate.find(
      (finding) => finding.path === 'scenes/0/template',
    );
    expect(templateFinding).toBeDefined();
    expect(String(templateFinding?.message)).toContain('not a known template');
  });

  it('rejects scene data referencing external URLs', () => {
    const findings = validateStoryboard(
      content({
        scenes: [
          {
            template: 'title',
            duration_s: 2,
            data: { title: 'see https://cdn.example/x.png' },
          },
        ],
      }),
      30,
      [],
    );
    expect(findings).toContainEqual(
      expect.objectContaining({
        code: 'VA-STORYBOARD-INVALID',
        path: 'scenes/0/data/title',
      }),
    );
  });

  it('validates section counters', () => {
    const findings = validateStoryboard(
      content({
        scenes: [
          {
            template: 'section',
            duration_s: 2,
            data: { label: 'L', index: 4, total: 2 },
          },
        ],
      }),
      30,
      [],
    );
    expect(findings).toContainEqual(
      expect.objectContaining({ path: 'scenes/0/data/index' }),
    );
  });

  it('validates code-steps line bounds and highlights', () => {
    const findings = validateStoryboard(
      content({
        scenes: [
          {
            template: 'code-steps',
            duration_s: 4,
            data: {
              file: 'a.ts',
              steps: [
                {
                  lines: ['const a = 1;', 'line two', 'line three'],
                  highlight: [1, 9],
                  caption: 'step',
                },
              ],
            },
          },
        ],
      }),
      30,
      [],
    );
    expect(findings).toContainEqual(
      expect.objectContaining({
        path: 'scenes/0/data/steps/0/highlight/1',
      }),
    );
    expect(findings).toHaveLength(1);
  });

  it('bounds diff-walk hunk counts and requires both sides', () => {
    const hunks = Array.from({ length: 5 }, () => ({
      before: ['a'],
      after: ['b'],
    }));
    const findings = validateStoryboard(
      content({
        scenes: [
          {
            template: 'diff-walk',
            duration_s: 4,
            data: { file: 'a.ts', hunks },
          },
        ],
      }),
      30,
      [],
    );
    expect(findings).toContainEqual(
      expect.objectContaining({ path: 'scenes/0/data/hunks' }),
    );
    const missingSide = validateStoryboard(
      content({
        scenes: [
          {
            template: 'diff-walk',
            duration_s: 4,
            data: { file: 'a.ts', hunks: [{ before: ['a'] }] },
          },
        ],
      }),
      30,
      [],
    );
    expect(missingSide).toContainEqual(
      expect.objectContaining({ path: 'scenes/0/data/hunks/0/after' }),
    );
  });

  it('validates terminal line kinds', () => {
    const findings = validateStoryboard(
      content({
        scenes: [
          {
            template: 'terminal',
            duration_s: 3,
            data: {
              prompt: '$',
              lines: [{ text: 'npm test', kind: 'silent' }],
            },
          },
        ],
      }),
      30,
      [],
    );
    expect(findings).toContainEqual(
      expect.objectContaining({ path: 'scenes/0/data/lines/0/kind' }),
    );
  });

  it('validates the diagram payload, node budget and focus ids', () => {
    const broken = validateStoryboard(
      content({
        scenes: [
          {
            template: 'diagram',
            duration_s: 4,
            data: { payload: { nodes: [] } },
          },
        ],
      }),
      30,
      [],
    );
    expect(broken).toContainEqual(
      expect.objectContaining({
        code: 'VA-STORYBOARD-INVALID',
        path: 'scenes/0/data/payload',
      }),
    );
    const unknownFocus = validateStoryboard(
      content({
        scenes: [
          {
            template: 'diagram',
            duration_s: 4,
            data: { payload: diagramPayload(), focus: ['missing-node'] },
          },
        ],
      }),
      30,
      [],
    );
    expect(unknownFocus).toContainEqual(
      expect.objectContaining({ path: 'scenes/0/data/focus/0' }),
    );
    const overBudget = validateStoryboard(
      content({
        scenes: [
          {
            template: 'diagram',
            duration_s: 4,
            data: { payload: diagramPayload(81) },
          },
        ],
      }),
      30,
      [],
    );
    const budgetFinding = overBudget.find(
      (finding) => finding.path === 'scenes/0/data/payload/nodes',
    );
    expect(budgetFinding).toBeDefined();
    expect(String(budgetFinding?.message)).toContain('budget');
  });

  it('validates chart kind, series values and emphasis index', () => {
    const findings = validateStoryboard(
      content({
        scenes: [
          {
            template: 'chart',
            duration_s: 4,
            data: {
              kind: 'pie',
              series: [
                { label: 'a', value: 1 },
                { label: 'b', value: -2 },
              ],
              emphasis: 5,
            },
          },
        ],
      }),
      30,
      [],
    );
    const paths = findings.map((entry) => entry.path);
    expect(paths).toContain('scenes/0/data/kind');
    expect(paths).toContain('scenes/0/data/series/1/value');
    expect(paths).toContain('scenes/0/data/emphasis');
  });

  it('warns when a caption is clipped and errors when a caption scene does not exist', () => {
    const findings = validateStoryboard(
      content({
        captions: [
          { scene: 0, text: 'fits' },
          {
            scene: 0,
            text: 'late',
            offset_s: 1.99,
            duration_s: 2,
          },
          { scene: 5, text: 'nowhere' },
        ],
      }),
      30,
      [],
    );
    expect(findings).toHaveLength(2);
    expect(findings[0]).toMatchObject({
      code: 'VA-STORYBOARD-CAPTION-RANGE',
      severity: 'warning',
      path: 'captions/1',
    });
    expect(findings[1]).toMatchObject({
      code: 'VA-STORYBOARD-INVALID',
      severity: 'error',
      path: 'captions/2/scene',
    });
  });

  it('errors on missing narration files and undecodable audio', () => {
    const storyboard = content({
      narration: {
        mode: 'audio-files',
        tracks: [
          { scene: 0, src: 'a.wav' },
          { scene: 0, src: 'b.wav' },
        ],
      },
    });
    const findings = validateStoryboard(storyboard, 30, [
      fact(false),
      fact(true, undefined),
    ]);
    expect(findings).toHaveLength(2);
    expect(findings[0]).toMatchObject({
      code: 'VA-STORYBOARD-AUDIO-MISSING',
      path: 'narration/tracks/0',
    });
    expect(findings[1]).toMatchObject({
      code: 'VA-STORYBOARD-AUDIO-MISSING',
      path: 'narration/tracks/1',
    });
  });

  it('errors when narration overflows its scene and tolerates the sub-100ms window', () => {
    const storyboard = content({
      narration: {
        mode: 'audio-files',
        tracks: [
          { scene: 0, src: 'a.wav' },
          { scene: 0, src: 'b.wav' },
        ],
      },
    });
    const overflowing = validateStoryboard(storyboard, 30, [
      fact(true, 2.5),
      fact(true, 2 + AUDIO_OVERFLOW_TOLERANCE_S),
    ]);
    expect(overflowing).toHaveLength(1);
    expect(overflowing[0]).toMatchObject({
      code: 'VA-STORYBOARD-AUDIO-OVERFLOW',
      severity: 'error',
      path: 'narration/tracks/0',
    });
  });

  it('errors when narration references a scene outside the list', () => {
    const findings = validateStoryboard(
      content({
        narration: {
          mode: 'audio-files',
          tracks: [{ scene: 9, src: 'a.wav' }],
        },
      }),
      30,
      [],
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-STORYBOARD-INVALID',
      path: 'narration/tracks/0/scene',
    });
  });
});
