import { errorMessage } from '@workspace/process';

import { serializeEmbeddedJson } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import { parseQuizPayload } from '../domain/types/quiz';
import { DEFAULT_MASTERY_PERCENTAGE } from '../domain/types/questions';
import type { RenderContext, RenderedOutput, Renderer } from '../domain/types';
import {
  type LearningShellConfig,
  learningContentKey,
  serializeLearningDocument,
} from './learning-shell';

export const quizHtmlRenderer: Renderer = {
  typeId: 'quiz',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    try {
      const quiz = parseQuizPayload(payload);
      const config: LearningShellConfig = {
        mode: 'quiz',
        artifactType: 'quiz',
        contentKey: learningContentKey(serializeEmbeddedJson(quiz)),
        storagePrefix: 'va-learning',
        masteryPercentage:
          quiz.assessment?.masteryPercentage ?? DEFAULT_MASTERY_PERCENTAGE,
        allowRetry: quiz.assessment?.allowRetry ?? true,
      };
      const document = await serializeLearningDocument(quiz, context, config);
      return {
        formatId: 'html',
        bytes: new TextEncoder().encode(document),
        sidecarPatch: {},
      };
    } catch (error) {
      if (error instanceof ArtifactError) {
        throw error;
      }
      throw new ArtifactError(`quiz render failed: ${errorMessage(error)}`);
    }
  },
};
