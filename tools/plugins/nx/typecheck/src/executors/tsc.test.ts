import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { groupDiagnosticsByScope } from './tsc';

describe('groupDiagnosticsByScope', () => {
  const root = '/tmp/ws';

  it('assigns each diagnostic to the task owning its file', () => {
    const scopes = [
      { taskId: 'a', scope: 'tools/a' },
      { taskId: 'b', scope: 'tools/b' },
    ];
    const tagged = [
      {
        taskId: 'a',
        diagnostic: { file: { fileName: join(root, 'tools/a/src/main.ts') } },
      },
      {
        taskId: 'a',
        diagnostic: { file: { fileName: join(root, 'tools/b/src/main.ts') } },
      },
    ];

    const { byTask, unassigned } = groupDiagnosticsByScope(
      tagged,
      scopes,
      root,
    );

    expect(byTask.get('a')).toEqual([tagged[0]?.diagnostic]);
    expect(byTask.get('b')).toEqual([tagged[1]?.diagnostic]);
    expect(unassigned).toEqual([]);
  });

  it('prefers the longest matching prefix so nested projects win', () => {
    const scopes = [
      { taskId: 'outer', scope: 'tools/a' },
      { taskId: 'inner', scope: 'tools/a/nested' },
    ];
    const tagged = [
      {
        taskId: 'outer',
        diagnostic: {
          file: { fileName: join(root, 'tools/a/nested/src/main.ts') },
        },
      },
      {
        taskId: 'inner',
        diagnostic: { file: { fileName: join(root, 'tools/a/src/main.ts') } },
      },
    ];

    const { byTask } = groupDiagnosticsByScope(tagged, scopes, root);

    expect(byTask.get('inner')).toEqual([tagged[0]?.diagnostic]);
    expect(byTask.get('outer')).toEqual([tagged[1]?.diagnostic]);
  });

  it('attributes fileless diagnostics to the task that was building', () => {
    const scopes = [{ taskId: 'b', scope: 'tools/b' }];
    const tagged = [{ taskId: 'b', diagnostic: { file: undefined } }];

    const { byTask, unassigned } = groupDiagnosticsByScope(
      tagged,
      scopes,
      root,
    );

    expect(byTask.get('b')).toEqual([tagged[0]?.diagnostic]);
    expect(unassigned).toEqual([]);
  });

  it('falls back to the building task for files outside every scope', () => {
    const scopes = [{ taskId: 'a', scope: 'tools/a' }];
    const tagged = [
      {
        taskId: 'a',
        diagnostic: { file: { fileName: join(root, 'outside/main.ts') } },
      },
    ];

    const { byTask } = groupDiagnosticsByScope(tagged, scopes, root);

    expect(byTask.get('a')).toEqual([tagged[0]?.diagnostic]);
  });

  it('collects unanchored fileless diagnostics as unassigned', () => {
    const scopes = [{ taskId: 'a', scope: 'tools/a' }];
    const tagged = [{ taskId: undefined, diagnostic: { file: undefined } }];

    const { byTask, unassigned } = groupDiagnosticsByScope(
      tagged,
      scopes,
      root,
    );

    expect(byTask.get('a')).toEqual([]);
    expect(unassigned).toEqual([tagged[0]?.diagnostic]);
  });
});
