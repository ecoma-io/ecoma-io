import { defineCommand } from 'citty';

import { buildCommand } from './commands/build';
import { inspectCommand } from './commands/inspect';
import { listCommand } from './commands/list';
import { validateCommand } from './commands/validate';
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from './domain/registry';
import { codebaseMapArtifactType } from './domain/types/codebase-map';
import { designTokensArtifactType } from './domain/types/design-tokens';
import { reportArtifactType } from './domain/types/report';
import { videoArtifactType } from './domain/types/video';
import { GENERATOR_VERSION } from './domain/versions';
import { codebaseMapHtmlRenderer } from './renderers/codebase-map-html';
import { designTokensHtmlRenderer } from './renderers/design-tokens-html';
import { reportHtmlRenderer } from './renderers/report-html';
import { videoMp4Renderer } from './renderers/video-mp4';
import { inlineSourceAdapter } from './sources/inline';
import { nxGraphSourceAdapter } from './sources/nx-graph';
import { uiFoundationSourceAdapter } from './sources/ui-foundation';
import { videoProjectSourceAdapter } from './sources/video-project';
import {
  cleanupRegisteredTempDirs,
  terminateActiveVideoChildren,
} from './video-process';
import { htmlOutputValidator } from './validators/html';
import { videoMp4OutputValidator } from './validators/video-mp4';

registerArtifactType(codebaseMapArtifactType);
registerArtifactType(designTokensArtifactType);
registerArtifactType(reportArtifactType);
registerArtifactType(videoArtifactType);
registerSourceAdapter(inlineSourceAdapter);
registerSourceAdapter(nxGraphSourceAdapter);
registerSourceAdapter(uiFoundationSourceAdapter);
registerSourceAdapter(videoProjectSourceAdapter);
registerRenderer(codebaseMapHtmlRenderer);
registerRenderer(designTokensHtmlRenderer);
registerRenderer(reportHtmlRenderer);
registerRenderer(videoMp4Renderer);
registerValidator(htmlOutputValidator);
registerValidator(videoMp4OutputValidator);

const SIGNAL_EXIT_CODES: Partial<Record<NodeJS.Signals, number>> = {
  SIGINT: 130,
  SIGTERM: 143,
};

let signalHandled = false;

function handleExitSignal(signal: NodeJS.Signals): void {
  if (signalHandled) {
    return;
  }
  signalHandled = true;
  void terminateActiveVideoChildren().then(() => {
    cleanupRegisteredTempDirs();
    process.exit(SIGNAL_EXIT_CODES[signal] ?? 1);
  });
}

process.on('SIGINT', handleExitSignal);
process.on('SIGTERM', handleExitSignal);

const app = defineCommand({
  meta: {
    name: 'visual-artifacts',
    description:
      'Visual artifacts CLI: build, validate, inspect structured visual artifacts.',
    version: GENERATOR_VERSION,
  },
  subCommands: {
    build: buildCommand,
    validate: validateCommand,
    inspect: inspectCommand,
    list: listCommand,
  },
});

export default app;
