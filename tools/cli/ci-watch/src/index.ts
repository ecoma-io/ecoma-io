import { defineCommand } from 'citty';

import watch from './watch-command.ts';

const app = defineCommand({
  meta: {
    name: 'ci-watch',
    description:
      'Watch GitHub CI checks for a pull request with trap-hardened output for agents',
    version: '0.1.0',
  },
  subCommands: {
    watch,
  },
});

export default app;
