import { defineCommand } from 'citty';

import check from './check-command.ts';
import install from './install-command.ts';
import list from './list-command.ts';
import syncSchemas from './sync-schemas-command.ts';
import validate from './validate-command.ts';
import which from './which-command.ts';

const app = defineCommand({
  meta: {
    name: 'toolchain-manager',
    description:
      'Install and verify the external toolchain binaries pinned in toolchain.yaml',
    version: '0.1.0',
  },
  subCommands: {
    check: check,
    install: install,
    list: list,
    'sync-schemas': syncSchemas,
    validate: validate,
    which: which,
  },
});

export default app;
