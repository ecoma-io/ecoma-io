import { errorMessage } from '@workspace/process';

import { serializeEmbeddedJson } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import { parseInteractiveBookPayload } from '../domain/types/interactive-book';
import type { RenderContext, RenderedOutput, Renderer } from '../domain/types';
import {
  type LearningShellConfig,
  learningContentKey,
  serializeLearningDocument,
} from './learning-shell';

export const interactiveBookHtmlRenderer: Renderer = {
  typeId: 'interactive-book',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    try {
      const book = parseInteractiveBookPayload(payload);
      const config: LearningShellConfig = {
        mode: 'book',
        artifactType: 'interactive-book',
        contentKey: learningContentKey(serializeEmbeddedJson(book)),
        storagePrefix: 'va-learning',
      };
      const document = await serializeLearningDocument(book, context, config);
      return {
        formatId: 'html',
        bytes: new TextEncoder().encode(document),
        sidecarPatch: {},
      };
    } catch (error) {
      if (error instanceof ArtifactError) {
        throw error;
      }
      throw new ArtifactError(
        `interactive-book render failed: ${errorMessage(error)}`,
      );
    }
  },
};
