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
import { videoArtifactType } from './domain/types/video';
import { GENERATOR_VERSION } from './domain/versions';
import { codebaseMapHtmlRenderer } from './renderers/codebase-map-html';
import { videoMp4Renderer } from './renderers/video-mp4';
import { inlineSourceAdapter } from './sources/inline';
import { nxGraphSourceAdapter } from './sources/nx-graph';
import { videoProjectSourceAdapter } from './sources/video-project';
import { htmlOutputValidator } from './validators/html';
import { videoMp4OutputValidator } from './validators/video-mp4';

registerArtifactType(codebaseMapArtifactType);
registerArtifactType(videoArtifactType);
registerSourceAdapter(inlineSourceAdapter);
registerSourceAdapter(nxGraphSourceAdapter);
registerSourceAdapter(videoProjectSourceAdapter);
registerRenderer(codebaseMapHtmlRenderer);
registerRenderer(videoMp4Renderer);
registerValidator(htmlOutputValidator);
registerValidator(videoMp4OutputValidator);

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
