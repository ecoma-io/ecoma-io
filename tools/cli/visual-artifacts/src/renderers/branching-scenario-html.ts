import { errorMessage } from '@workspace/process';

import { serializeEmbeddedJson } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import {
  parseBranchingScenarioPayload,
  scenarioMaxScore,
} from '../domain/types/branching-scenario';
import type { RenderContext, RenderedOutput, Renderer } from '../domain/types';
import {
  type LearningShellConfig,
  learningContentKey,
  serializeLearningDocument,
} from './learning-shell';

export const branchingScenarioHtmlRenderer: Renderer = {
  typeId: 'branching-scenario',
  formatId: 'html',
  async render(
    payload: unknown,
    context: RenderContext,
  ): Promise<RenderedOutput> {
    try {
      const scenario = parseBranchingScenarioPayload(payload);
      const config: LearningShellConfig = {
        mode: 'scenario',
        artifactType: 'branching-scenario',
        contentKey: learningContentKey(serializeEmbeddedJson(scenario)),
        storagePrefix: 'va-learning',
        masteryPercentage: scenario.assessment?.masteryPercentage,
        maxScore: scenarioMaxScore(scenario),
      };
      const document = await serializeLearningDocument(
        scenario,
        context,
        config,
      );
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
        `branching-scenario render failed: ${errorMessage(error)}`,
      );
    }
  },
};
