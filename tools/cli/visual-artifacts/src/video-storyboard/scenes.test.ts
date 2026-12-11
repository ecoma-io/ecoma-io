import { describe, expect, it } from 'vitest';

import { isPlainObject } from '../domain/canonical';
import type { StoryboardTemplateId } from '../domain/types/video';
import {
  VA_SCENE_GLOBAL,
  renderAudioClip,
  renderCaptionClip,
  renderHostDocument,
  renderMount,
  renderSceneDocument,
} from './scenes';
import type { DiagramGeometry, SceneSpec } from './types';

const GSAP_STUB = 'var gsap = { timeline: function () { return {}; } };';

function sceneSpec(
  template: StoryboardTemplateId,
  data: Record<string, unknown>,
  overrides: Partial<SceneSpec> = {},
): SceneSpec {
  return {
    id: `scene-0-${template}`,
    template,
    duration: 2,
    width: 1280,
    height: 720,
    data,
    ...overrides,
  };
}

function render(spec: SceneSpec): string {
  return renderSceneDocument({ spec, fps: 30, gsapSource: GSAP_STUB });
}

function bakedSteps(html: string): readonly Record<string, unknown>[] {
  const match = /window\.__VA_SCENE = ([\s\S]*?);<\/script>/.exec(html);
  if (match === null) {
    throw new Error('scene document does not bake the scene state');
  }
  const parsed: unknown = JSON.parse(match[1] ?? '');
  if (!isPlainObject(parsed)) {
    throw new Error('baked scene state is not an object');
  }
  const steps: Record<string, unknown>[] = [];
  if (!Array.isArray(parsed.track)) {
    throw new Error('baked scene state has no track array');
  }
  for (const step of parsed.track) {
    if (isPlainObject(step)) {
      steps.push(step);
    }
  }
  return steps;
}

describe('scene document rendering', () => {
  it('renders the title template with and without optional lines', () => {
    const full = render(
      sceneSpec('title', {
        kicker: 'Release',
        title: 'Story',
        subtitle: 'Four scenes',
      }),
    );
    expect(bakedSteps(full).map((step) => step.verb)).toEqual([
      'show',
      'show',
      'show',
      'grow',
    ]);
    expect(full).toContain('<div class="va-kicker">Release</div>');
    expect(full).toContain('<p class="va-subtitle">Four scenes</p>');

    const minimal = render(sceneSpec('title', { title: 'Story' }));
    expect(bakedSteps(minimal).map((step) => step.verb)).toEqual([
      'show',
      'grow',
    ]);
    expect(minimal).not.toContain('<div class="va-kicker">');
    expect(minimal).not.toContain('<p class="va-subtitle">');
  });

  it('renders the section template with counter and progress dots', () => {
    const html = render(
      sceneSpec('section', { label: 'Build', index: 2, total: 3 }),
    );
    expect(html).toContain('<div class="va-section-count">02 / 03</div>');
    expect(html).toContain('<span class="va-dot va-dot-0 va-dot-done"></span>');
    expect(html).toContain(
      '<span class="va-dot va-dot-1 va-dot-current"></span>',
    );
    expect(html).toContain('<span class="va-dot va-dot-2"></span>');
    expect(bakedSteps(html)).toHaveLength(5);

    const plainDots = render(
      sceneSpec('section', { label: 'Build', total: 3 }),
    );
    expect(plainDots).toContain('<span class="va-dot va-dot-1"></span>');
    expect(plainDots).not.toContain('<div class="va-section-count">');
  });

  it('omits progress dots outside the supported range and without a total', () => {
    for (const total of [undefined, 0, 20]) {
      const data: Record<string, unknown> = { label: 'Build' };
      if (total !== undefined) {
        data.total = total;
      }
      const html = render(sceneSpec('section', data));
      expect(html).not.toContain('<div class="va-progress">');
      expect(bakedSteps(html).map((step) => step.verb)).toEqual([
        'show',
        'show',
      ]);
    }
  });

  it('renders code steps with highlights, captions and the window language badge', () => {
    const html = render(
      sceneSpec(
        'code-steps',
        {
          file: 'src/app.ts',
          language: 'ts',
          steps: [
            {
              lines: ['const a = 1;', '', 'return a;'],
              highlight: [0],
              caption: 'define',
            },
            { lines: ['export {};'] },
          ],
        },
        { duration: 0.5 },
      ),
    );
    expect(html).toContain('<span class="va-window-lang">ts</span>');
    expect(html).toContain('<span class="ln hl">const a = 1;</span>');
    expect(html).toContain('<span class="ln"> </span>');
    expect(html).toContain('<span class="ln">return a;</span>');
    expect(html).toContain('<div class="va-step-caption">define</div>');
    expect(html).toContain('va-step va-step-1');
    expect(bakedSteps(html).map((step) => step.verb)).toEqual([
      'show',
      'hide',
      'show',
    ]);

    const noLanguage = render(
      sceneSpec('code-steps', {
        file: 'src/app.ts',
        steps: [{ lines: ['x'] }],
      }),
    );
    expect(noLanguage).not.toContain('<span class="va-window-lang">');
  });

  it('renders diff walk hunks as before and after panels with swaps', () => {
    const html = render(
      sceneSpec('diff-walk', {
        file: 'src/app.ts',
        hunks: [
          { before: ['old line'], after: ['new line'], highlight: [0] },
          { before: ['gone'], after: ['kept'] },
        ],
      }),
    );
    expect(html).toContain('<span class="ln del">old line</span>');
    expect(html).toContain('<span class="ln add">new line</span>');
    expect(html).toContain('va-hunk-1-before');
    expect(html).toContain('va-hunk-1-after');
    expect(bakedSteps(html).map((step) => step.verb)).toEqual([
      'show',
      'swap',
      'show',
      'swap',
    ]);
  });

  it('renders terminal lines with the default and custom prompt styles', () => {
    const html = render(
      sceneSpec('terminal', {
        lines: [
          { text: 'pnpm test', kind: 'cmd' },
          { text: 'PASS', kind: 'ok' },
          { text: 'warn', kind: 'err' },
          { text: 'info', kind: 'out' },
        ],
      }),
    );
    expect(html).toContain('<span class="va-prompt">$</span>');
    expect(html).toContain('va-termline va-termline-1 kind-ok');
    expect(html).toContain('va-termline va-termline-3 kind-out');
    expect(bakedSteps(html)).toHaveLength(4);

    const customPrompt = render(
      sceneSpec('terminal', {
        prompt: '>',
        lines: [{ text: 'ls', kind: 'cmd' }],
      }),
    );
    expect(customPrompt).toContain('<span class="va-prompt">></span>');
  });

  it('renders a placeholder when a diagram scene has no geometry', () => {
    const html = render(sceneSpec('diagram', { payload: { title: 'Empty' } }));
    expect(html).toContain('Diagram layout is unavailable.');
    expect(bakedSteps(html)).toEqual([]);
  });

  it('renders diagram geometry with boundaries, edges and focus pulses', () => {
    const geometry: DiagramGeometry = {
      width: 1000,
      height: 600,
      boundaries: [{ id: 'b1', label: 'Apps', x: 0, y: 0, w: 300, h: 400 }],
      nodes: [
        {
          id: 'a',
          label: 'Alpha',
          kind: 'app',
          group: 'apps',
          x: 40,
          y: 40,
          w: 120,
          h: 60,
        },
        {
          id: 'b',
          label: 'Beta',
          kind: 'lib',
          group: 'libs',
          x: 400,
          y: 100,
          w: 120,
          h: 60,
        },
        {
          id: 'c',
          label: 'Gamma',
          kind: 'tool',
          group: 'libs',
          x: 40,
          y: 300,
          w: 120,
          h: 60,
        },
        {
          id: 'd',
          label: 'Delta',
          kind: 'mystery',
          group: 'libs',
          x: 600,
          y: 40,
          w: 120,
          h: 60,
        },
        {
          id: 'e',
          label: 'Echo',
          kind: 'infra',
          group: 'ops',
          x: 40,
          y: 40,
          w: 120,
          h: 60,
        },
      ],
      edges: [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'c' },
        { from: 'a', to: 'd', variant: 'emphasis' },
        { from: 'a', to: 'e' },
        { from: 'a', to: 'missing' },
      ],
    };
    const html = render(
      sceneSpec(
        'diagram',
        { payload: { title: 'Modules' }, focus: ['a'] },
        { geometry },
      ),
    );
    expect(html).toContain(
      '<svg class="va-diagram-svg" viewBox="0 0 1000 600"',
    );
    expect(html).toContain('<h2 class="va-diagram-title">Modules</h2>');
    expect(html).toContain('va-boundary-label va-boundary-0-label');
    expect(html).toContain(' class="va-node-rect-focus"');
    expect(html).toContain('va-edge-emphasis');
    expect(html).toContain('background:#64748b');
    expect(html.match(/<line class="va-edge va-edge-\d+/g)).toHaveLength(4);
    const verbs = bakedSteps(html).map((step) => step.verb);
    expect(verbs).toContain('draw');
    expect(verbs).toContain('pulse');

    const noFocus = render(
      sceneSpec('diagram', { payload: { title: 'Modules' } }, { geometry }),
    );
    expect(noFocus).not.toContain(' class="va-node-rect-focus"');
    expect(bakedSteps(noFocus).map((step) => step.verb)).not.toContain('pulse');
  });

  it('renders a bar chart with emphasis, unit and value scaling', () => {
    const html = render(
      sceneSpec('chart', {
        kind: 'bar',
        title: 'Counts',
        unit: '%',
        series: [
          { label: 'a', value: 0 },
          { label: 'b', value: 50 },
          { label: 'c', value: 100 },
        ],
        emphasis: 1,
      }),
    );
    expect(html).toContain('<h2 class="va-chart-title">Counts</h2>');
    expect(html).toContain('<p class="va-chart-unit">%</p>');
    expect(html).toContain('va-bar-emphasis va-bar-fill-1');
    expect(html).toContain('style="width:0%"');
    expect(html).toContain('style="width:50%"');
    expect(html).toContain('style="width:100%"');
    expect(bakedSteps(html)).toHaveLength(6);

    const bare = render(
      sceneSpec('chart', {
        kind: 'bar',
        series: [
          { label: 'z', value: 0 },
          { label: 'y', value: 0 },
        ],
      }),
    );
    expect(bare).not.toContain('va-bar-fill va-bar-emphasis');
    expect(bare).not.toContain('<p class="va-chart-unit">');
    expect(bare).toContain('style="width:0%"');
    expect(bare).not.toContain('style="width:1.5%"');

    const tiny = render(
      sceneSpec('chart', {
        kind: 'bar',
        series: [
          { label: 't', value: 0.01 },
          { label: 'm', value: 100 },
        ],
      }),
    );
    expect(tiny).toContain('style="width:1.5%"');
    expect(tiny).toContain('style="width:100%"');
  });

  it('renders a line chart with dots, labels and an emphasized point', () => {
    const html = render(
      sceneSpec('chart', {
        kind: 'line',
        series: [
          { label: 'Mon', value: 1 },
          { label: 'Tue', value: 5 },
          { label: 'Wed', value: 3 },
        ],
        emphasis: 2,
      }),
    );
    expect(html).toContain('class="va-line-path"');
    expect(html).toContain('va-line-dot-2 va-line-dot-emphasis');
    expect(html).toContain('>Mon</text>');
    expect(html).toContain('<h2 class="va-chart-title"></h2>');
    expect(bakedSteps(html)).toHaveLength(4);
  });

  it('renders a stat chart from the emphasized series or its fallback label', () => {
    const emphasized = render(
      sceneSpec('chart', {
        kind: 'stat',
        title: 'Total',
        series: [
          { label: 'a', value: 10 },
          { label: 'b', value: 20 },
        ],
        emphasis: 1,
      }),
    );
    expect(emphasized).toContain('va-stat-value va-stat-emphasis');
    expect(emphasized).toContain('<div class="va-stat-label">b</div>');

    const plain = render(
      sceneSpec('chart', {
        kind: 'stat',
        series: [{ label: 'only', value: 5 }],
      }),
    );
    expect(plain).not.toContain('va-stat-value va-stat-emphasis');
    expect(plain).toContain('<div class="va-stat-label">only</div>');

    const fallback = render(
      sceneSpec('chart', {
        kind: 'stat',
        title: 'Fallback',
        series: [],
        emphasis: 5,
      }),
    );
    expect(fallback).toContain('<div class="va-stat-label">Fallback</div>');
  });

  it('renders the end card with lines and url when provided', () => {
    const full = render(
      sceneSpec('end-card', {
        title: 'Fin',
        lines: ['thanks', 'bye'],
        url: 'ecoma.io',
      }),
    );
    expect(full).toContain('<p class="va-subtitle va-endline-0">thanks</p>');
    expect(full).toContain('<div class="va-url">ecoma.io</div>');
    expect(bakedSteps(full).map((step) => step.verb)).toEqual([
      'show',
      'grow',
      'show',
      'show',
      'show',
    ]);

    const bare = render(sceneSpec('end-card', { title: 'Fin' }));
    expect(bare).not.toContain('va-endline-0');
    expect(bare).not.toContain('<div class="va-url">');
    expect(bakedSteps(bare).map((step) => step.verb)).toEqual(['show', 'grow']);
  });

  it('escapes scene text and composition attributes', () => {
    const html = render(
      sceneSpec('title', { title: '<b>bold</b>' }, { id: 'a"b' }),
    );
    expect(html).toContain('&lt;b>bold&lt;/b>');
    expect(html).toContain('data-composition-id="a&quot;b"');
  });

  it('falls back to a placeholder for an unknown template', () => {
    const unknown: SceneSpec = {
      ...sceneSpec('title', {}),
      template: 'magic' as unknown as StoryboardTemplateId,
    };
    const html = render(unknown);
    expect(html).toContain('Unsupported template.');
    expect(html).toContain(`window.${VA_SCENE_GLOBAL}`);
    expect(bakedSteps(html)).toEqual([]);
  });
});

describe('host timeline clip rendering', () => {
  it('renders caption clips with frame-rounded times', () => {
    const html = renderCaptionClip({
      text: 'Hello <world>',
      startFrame: 45,
      durationFrames: 30,
      fps: 30,
      trackIndex: 12,
    });
    expect(html).toContain('data-start="1.5"');
    expect(html).toContain('data-duration="1"');
    expect(html).toContain('data-track-index="12"');
    expect(html).toContain('Hello &lt;world>');
  });

  it('renders audio clips with optional fades', () => {
    const html = renderAudioClip({
      src: 'assets/narration/0-voice.wav',
      startFrame: 0,
      durationFrames: 60,
      fps: 30,
      volume: 0.8,
      fadeInS: 0.2,
      fadeOutS: 0.3,
      trackIndex: 13,
    });
    expect(html).toContain('data-track-index="13"');
    expect(html).toContain('data-volume="0.8"');
    expect(html).toContain('data-fade-in="0.2"');
    expect(html).toContain('data-fade-out="0.3"');

    const plain = renderAudioClip({
      src: 'voice.wav',
      startFrame: 0,
      durationFrames: 60,
      fps: 30,
      volume: 1,
      fadeInS: 0,
      fadeOutS: 0,
      trackIndex: 13,
    });
    expect(plain).not.toContain('data-fade-in');
    expect(plain).not.toContain('data-fade-out');
  });

  it('renders scene mounts and the host document with every clip track', () => {
    const mount = renderMount({
      fileName: 'scene-0-title.html',
      compositionId: 'scene-0-title',
      trackIndex: 1,
      startFrame: 60,
      durationFrames: 90,
      fps: 30,
    });
    expect(mount).toContain(
      'data-composition-src="compositions/scene-0-title.html"',
    );
    expect(mount).toContain('data-composition-id="scene-0-title"');
    expect(mount).toContain('data-start="2"');
    expect(mount).toContain('data-duration="3"');
    expect(mount).toContain('data-track-index="1"');

    const host = renderHostDocument({
      compositionId: 'story',
      title: 'Story',
      width: 1280,
      height: 720,
      fps: 30,
      durationS: 4,
      mounts: [mount],
      captions: ['<div class="clip"></div>'],
      audio: ['<audio class="clip"></audio>'],
    });
    expect(host).toContain('<body data-no-timeline>');
    expect(host).toContain('data-composition-id="story"');
    expect(host).toContain('data-duration="4"');
    expect(host).toContain('<div class="clip"></div>');
    expect(host).toContain('<audio class="clip"></audio>');
  });
});
