import { errorMessage } from '@workspace/process';

import { serializeEmbeddedJson } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import { parseLessonPayload } from '../domain/types/lesson';
import type { RenderContext, RenderedOutput, Renderer } from '../domain/types';
import {
  type LearningShellConfig,
  learningContentKey,
  serializeLearningDocument,
} from './learning-shell';

export const lessonHtmlRenderer: Renderer = {
  typeId: 'lesson',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    try {
      const lesson = parseLessonPayload(payload);
      const config: LearningShellConfig = {
        mode: 'lesson',
        artifactType: 'lesson',
        contentKey: learningContentKey(serializeEmbeddedJson(lesson)),
        storagePrefix: 'va-learning',
        masteryPercentage: lesson.assessment?.masteryPercentage,
      };
      const document = await serializeLearningDocument(lesson, context, config);
      return {
        formatId: 'html',
        bytes: new TextEncoder().encode(document),
        sidecarPatch: {},
      };
    } catch (error) {
      if (error instanceof ArtifactError) {
        throw error;
      }
      throw new ArtifactError(`lesson render failed: ${errorMessage(error)}`);
    }
  },
};
