#!/usr/bin/env node
import { renderUsage, runMain } from 'citty';

import { GENERATOR_VERSION } from './src/domain/versions.ts';
import app from './src/index.ts';

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  const separatorIndex = rawArgs.indexOf('--');
  const scoped =
    separatorIndex === -1 ? rawArgs : rawArgs.slice(0, separatorIndex);
  const requested = scoped.find((arg) => !arg.startsWith('-'));
  const subCommands =
    typeof app.subCommands === 'function'
      ? await app.subCommands()
      : await app.subCommands;
  const known = Object.keys(subCommands ?? {}).sort();
  if (requested !== undefined && !known.includes(requested)) {
    console.error(
      `visual-artifacts: Unknown command: ${requested}. Expected one of: ${known.join(', ')}.`,
    );
    process.exitCode = 2;
    return;
  }
  if (requested === undefined && rawArgs.length === 0) {
    console.error(await renderUsage(app));
    process.exitCode = 2;
    return;
  }
  if (
    requested !== undefined &&
    scoped.some((arg) => arg === '--version' || arg === '-v')
  ) {
    console.log(GENERATOR_VERSION);
    return;
  }
  await runMain(app);
}

void main();
