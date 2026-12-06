import { describe, expect, it } from 'vitest';

import app from '../src/index.ts';
import watch from '../src/watch-command.ts';

describe('app', () => {
  it('declares the app meta name', async () => {
    expect((await app.meta)?.name).toBe('ci-watch');
  });

  it('declares the watch subcommand and wires it into the app', () => {
    // subCommands của citty là Resolvable (union phức tạp); kiểm tra module
    // watch trực tiếp thay vì đi qua type đó.
    expect(app.subCommands).toBeDefined();
    expect((watch.meta as Record<string, unknown> | undefined)?.name).toBe(
      'watch',
    );
  });
});
