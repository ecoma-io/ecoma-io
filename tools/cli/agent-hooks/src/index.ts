import { defineCommand } from 'citty';

import codebaseMap from './codebase-map-command.ts';
import lint from './lint-command.ts';
import gitGuard from './git-guard/git-guard-command.ts';

const app = defineCommand({
  meta: {
    name: 'agent-hooks',
    description:
      'Hooks cho agent coding (Claude Code, OpenCode) chạy như một tool Nx của repo',
    version: '0.1.0',
  },
  subCommands: {
    lint: lint,
    'git-guard': gitGuard,
    'codebase-map': codebaseMap,
  },
});

export default app;
