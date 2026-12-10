import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { ArtifactError } from '../domain/errors';
import type { VideoStoryboardPayload } from '../domain/types/video';
import {
  checkGeneratedProject,
  compileStoryboardProject,
  loadGsapSource,
} from './compiler';

const parents: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'visual-artifacts-storyboard-'));
  parents.push(dir);
  return dir;
}

function payload(
  scenes: VideoStoryboardPayload['storyboard']['scenes'],
  extra: Partial<VideoStoryboardPayload['storyboard']> = {},
): VideoStoryboardPayload {
  const total = scenes.reduce((sum, scene) => sum + scene.duration_s, 0);
  return {
    title: 'Storyboard demo',
    compositionId: 'storyboard-demo',
    duration_s: total,
    width: 1280,
    height: 720,
    fps: 30,
    storyboard: { scenes, ...extra },
  };
}

const twoScenes = [
  { template: 'title' as const, duration_s: 2, data: { title: 'Hello' } },
  {
    template: 'end-card' as const,
    duration_s: 2,
    data: { title: 'Bye', lines: ['Thanks'], url: 'ecoma.io' },
  },
];

async function compile(
  input: VideoStoryboardPayload,
  audioSources: readonly string[] = [],
) {
  const projectDir = join(tempDir(), 'project');
  const compiled = await compileStoryboardProject({
    payload: input,
    fps: input.fps,
    projectDir,
    audioSources,
  });
  return { projectDir, compiled };
}

function fileBytes(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile()) {
        out[relative(dir, path)] = readFileSync(path, 'latin1');
      }
    }
  };
  walk(dir);
  return out;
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

afterAll(() => {
  for (const parent of parents) {
    rmSync(parent, { recursive: true, force: true });
  }
});

describe('storyboard compiler', () => {
  it('writes one composition file per scene, a host document and the project manifests', async () => {
    const { projectDir, compiled } = await compile(payload(twoScenes));
    expect(compiled.sceneIds).toEqual(['scene-0-title', 'scene-1-end-card']);
    expect(compiled.durationS).toBe(4);
    expect(compiled.totalFrames).toBe(120);
    expect(existsSync(join(projectDir, 'hyperframes.json'))).toBe(true);
    expect(existsSync(join(projectDir, 'meta.json'))).toBe(true);
    const compositionFiles = readdirSync(
      join(projectDir, 'compositions'),
    ).sort();
    expect(compositionFiles).toEqual([
      'scene-0-title.html',
      'scene-1-end-card.html',
    ]);
    const host = readFileSync(join(projectDir, 'index.html'), 'utf8');
    expect(host).toContain('data-composition-id="storyboard-demo"');
    expect(host).toContain(
      'data-composition-src="compositions/scene-0-title.html"',
    );
    expect(host).toContain(
      'data-composition-src="compositions/scene-1-end-card.html"',
    );
    expect(host).toContain('data-start="0"');
    expect(host).toContain('data-start="2"');
    expect(host).toContain('data-duration="4"');
    const meta: unknown = JSON.parse(
      readFileSync(join(projectDir, 'meta.json'), 'utf8'),
    );
    expect(meta).toEqual({
      createdAt: '1970-01-01T00:00:00.000Z',
      id: 'storyboard-demo',
      name: 'Storyboard demo',
    });
    const firstScene = readFileSync(
      join(projectDir, 'compositions', 'scene-0-title.html'),
      'utf8',
    );
    expect(firstScene).toContain('data-composition-id="scene-0-title"');
    expect(firstScene).toContain('data-duration="2"');
    expect(firstScene).toContain('data-fps="30"');
    expect(firstScene).toContain('window.__VA_SCENE');
    expect(firstScene).toContain('"id":"scene-0-title"');
    expect(firstScene).toContain(loadGsapSource());
  });

  it('escapes scene data instead of injecting it as markup', async () => {
    const { projectDir } = await compile(
      payload([
        {
          template: 'title',
          duration_s: 2,
          data: { title: '<script>alert(1)</script>', subtitle: 'a & b' },
        },
      ]),
    );
    const scene = readFileSync(
      join(projectDir, 'compositions', 'scene-0-title.html'),
      'utf8',
    );
    expect(scene).not.toContain('<script>alert(1)</script>');
    expect(scene).toContain('&lt;script>alert(1)&lt;/script>');
    expect(scene).toContain('a &amp; b');
  });

  it('renders captions as host clips inside their scene window', async () => {
    const { projectDir } = await compile(
      payload(twoScenes, {
        captions: [
          { scene: 0, text: 'Hello caption' },
          { scene: 1, text: 'Goodbye', offset_s: 0.5, duration_s: 1 },
        ],
      }),
    );
    const host = readFileSync(join(projectDir, 'index.html'), 'utf8');
    expect(host).toContain('class="va-caption-clip clip" data-start="0"');
    expect(host).toContain('Hello caption');
    expect(host).toContain('data-start="2.5"');
    expect(host).toContain('Goodbye');
  });

  it('copies narration audio into the project and references it from the host', async () => {
    const audioDir = tempDir();
    const audioPath = join(audioDir, 'narration.wav');
    writeWav(audioPath, 1.5);
    const { projectDir } = await compile(
      payload(twoScenes, {
        narration: {
          mode: 'audio-files',
          tracks: [
            {
              scene: 0,
              src: 'narration.wav',
              volume: 0.8,
              fade_in_s: 0.2,
              fade_out_s: 0.3,
            },
          ],
        },
      }),
      [audioPath],
    );
    const copied = join(projectDir, 'assets', 'narration', '0-narration.wav');
    expect(existsSync(copied)).toBe(true);
    const host = readFileSync(join(projectDir, 'index.html'), 'utf8');
    expect(host).toContain('src="assets/narration/0-narration.wav"');
    expect(host).toContain('data-volume="0.8"');
    expect(host).toContain('data-fade-in="0.2"');
    expect(host).toContain('data-fade-out="0.3"');
  });

  it('bakes the elk diagram geometry into the scene document', async () => {
    const { projectDir } = await compile(
      payload([
        {
          template: 'diagram',
          duration_s: 3,
          data: {
            payload: {
              title: 'Modules',
              nodes: [
                { id: 'a', label: 'alpha', kind: 'lib', group: 'g1' },
                { id: 'b', label: 'beta', kind: 'app', group: 'g2' },
              ],
              edges: [
                { from: 'a', to: 'b', kind: 'static', variant: 'emphasis' },
              ],
              layout: {
                algorithm: 'elk-layered',
                options: { 'elk.direction': 'RIGHT' },
              },
            },
            focus: ['a'],
          },
        },
      ]),
    );
    const scene = readFileSync(
      join(projectDir, 'compositions', 'scene-0-diagram.html'),
      'utf8',
    );
    expect(scene).toContain('<svg class="va-diagram-svg" viewBox="0 0 ');
    expect(scene).toContain('alpha');
    expect(scene).toContain('beta');
    expect(scene).toMatch(
      /<rect x="\d+(\.\d+)?" y="\d+(\.\d+)?" width="\d+(\.\d+)?" height="\d+(\.\d+)?" rx="9" fill="#047857" class="va-node-rect-focus"/,
    );
    expect(scene).toContain('va-edge-emphasis');
  });

  it('rejects a payload whose duration_s disagrees with the frame totals', async () => {
    const broken = payload(twoScenes);
    await expect(
      compileStoryboardProject({
        payload: { ...broken, duration_s: 5 },
        fps: 30,
        projectDir: join(tempDir(), 'project'),
        audioSources: [],
      }),
    ).rejects.toThrow(ArtifactError);
  });

  it('produces byte-identical projects for two compiles of the same payload', async () => {
    const input = payload(twoScenes, {
      captions: [{ scene: 0, text: 'Hello caption' }],
    });
    const first = await compile(input);
    const second = await compile(input);
    expect(fileBytes(second.projectDir)).toEqual(fileBytes(first.projectDir));
  });

  it('passes the generated project contract checks', async () => {
    const { projectDir, compiled } = await compile(payload(twoScenes));
    expect(() => {
      checkGeneratedProject({
        projectDir,
        compositionId: 'storyboard-demo',
        sceneIds: compiled.sceneIds,
        sceneFileNames: compiled.sceneFileNames,
      });
    }).not.toThrow();
  });

  it('flags a scene document that lost its baked scene state', async () => {
    const { projectDir, compiled } = await compile(payload(twoScenes));
    const scenePath = join(
      projectDir,
      'compositions',
      compiled.sceneFileNames[0] ?? '',
    );
    writeFileSync(
      scenePath,
      readFileSync(scenePath, 'utf8').replaceAll(
        'window.__VA_SCENE',
        'window.__OTHER',
      ),
    );
    expect(() => {
      checkGeneratedProject({
        projectDir,
        compositionId: 'storyboard-demo',
        sceneIds: compiled.sceneIds,
        sceneFileNames: compiled.sceneFileNames,
      });
    }).toThrow(/window\.__VA_SCENE/);
  });

  it('flags injected dynamic execution and external references in generated documents', async () => {
    const { projectDir, compiled } = await compile(payload(twoScenes));
    const hostPath = join(projectDir, 'index.html');
    const host = readFileSync(hostPath, 'utf8');
    writeFileSync(
      hostPath,
      host.replace(
        '</div>\n</body>',
        '<script>fetch("x")</script></div>\n</body>',
      ),
    );
    expect(() => {
      checkGeneratedProject({
        projectDir,
        compositionId: 'storyboard-demo',
        sceneIds: compiled.sceneIds,
        sceneFileNames: compiled.sceneFileNames,
      });
    }).toThrow(/dynamic-execution/);
    writeFileSync(
      hostPath,
      host.replace(
        '</div>\n</body>',
        '<img src="https://cdn.example/x.png"></div>\n</body>',
      ),
    );
    expect(() => {
      checkGeneratedProject({
        projectDir,
        compositionId: 'storyboard-demo',
        sceneIds: compiled.sceneIds,
        sceneFileNames: compiled.sceneFileNames,
      });
    }).toThrow(/external URL/);
  });

  it('flags a duplicated composition id across scene files', async () => {
    const { projectDir, compiled } = await compile(payload(twoScenes));
    const duplicated = {
      projectDir,
      compositionId: 'storyboard-demo',
      sceneIds: [compiled.sceneIds[0] ?? '', compiled.sceneIds[0] ?? ''],
      sceneFileNames: [
        compiled.sceneFileNames[0] ?? '',
        compiled.sceneFileNames[0] ?? '',
      ],
    };
    expect(() => {
      checkGeneratedProject(duplicated);
    }).toThrow(/more than one scene file/);
  });

  it('flags a host that does not mount every scene', async () => {
    const { projectDir, compiled } = await compile(payload(twoScenes));
    const hostPath = join(projectDir, 'index.html');
    writeFileSync(
      hostPath,
      readFileSync(hostPath, 'utf8').replaceAll(
        'data-composition-id="scene-1-end-card"',
        'data-composition-id="scene-missing"',
      ),
    );
    expect(() => {
      checkGeneratedProject({
        projectDir,
        compositionId: 'storyboard-demo',
        sceneIds: compiled.sceneIds,
        sceneFileNames: compiled.sceneFileNames,
      });
    }).toThrow(/does not mount scene scene-1-end-card/);
  });
});
