import { defineCommand } from 'citty';

import { buildCommand } from './commands/build';
import { inspectCommand } from './commands/inspect';
import { listCommand } from './commands/list';
import { narrateCommand } from './commands/narrate';
import { transcribeCommand } from './commands/transcribe';
import { validateCommand } from './commands/validate';
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from './domain/registry';
import { accessibilityReviewArtifactType } from './domain/types/accessibility-review';
import { architectureAssessmentArtifactType } from './domain/types/architecture-assessment';
import { architectureMapArtifactType } from './domain/types/architecture-map';
import { auditReportArtifactType } from './domain/types/audit-report';
import { branchingScenarioArtifactType } from './domain/types/branching-scenario';
import { codeQualityReportArtifactType } from './domain/types/code-quality-report';
import { codebaseMapArtifactType } from './domain/types/codebase-map';
import { contextMapArtifactType } from './domain/types/context-map';
import { dependencyAuditArtifactType } from './domain/types/dependency-audit';
import { designTokensArtifactType } from './domain/types/design-tokens';
import { domainModelArtifactType } from './domain/types/domain-model';
import { featureDesignArtifactType } from './domain/types/feature-design';
import { flowMapArtifactType } from './domain/types/flow-map';
import { interactiveBookArtifactType } from './domain/types/interactive-book';
import { investigationReportArtifactType } from './domain/types/investigation-report';
import { knowledgeMapArtifactType } from './domain/types/knowledge-map';
import { lessonArtifactType } from './domain/types/lesson';
import { prWalkthroughArtifactType } from './domain/types/pr-walkthrough';
import { quizArtifactType } from './domain/types/quiz';
import { reportArtifactType } from './domain/types/report';
import { researchReportArtifactType } from './domain/types/research-report';
import { securityReportArtifactType } from './domain/types/security-report';
import { timelineArtifactType } from './domain/types/timeline';
import { uiCatalogArtifactType } from './domain/types/ui-catalog';
import { uiPrototypeArtifactType } from './domain/types/ui-prototype';
import { videoArtifactType } from './domain/types/video';
import { GENERATOR_VERSION } from './domain/versions';
import { accessibilityReviewHtmlRenderer } from './renderers/accessibility-review-html';
import { architectureAssessmentHtmlRenderer } from './renderers/engineering-report/architecture-view';
import { architectureMapHtmlRenderer } from './renderers/architecture-map-html';
import { auditReportHtmlRenderer } from './renderers/engineering-report/audit-view';
import { branchingScenarioHtmlRenderer } from './renderers/branching-scenario-html';
import { codeQualityReportHtmlRenderer } from './renderers/engineering-report/quality-view';
import { codebaseMapHtmlRenderer } from './renderers/codebase-map-html';
import { contextMapHtmlRenderer } from './renderers/context-map-html';
import { dependencyAuditHtmlRenderer } from './renderers/engineering-report/dependency-view';
import { designTokensHtmlRenderer } from './renderers/design-tokens-html';
import { domainModelHtmlRenderer } from './renderers/domain-model-html';
import { featureDesignHtmlRenderer } from './renderers/feature-design-html';
import { flowMapHtmlRenderer } from './renderers/flow-map-html';
import { interactiveBookHtmlRenderer } from './renderers/interactive-book-html';
import { investigationReportHtmlRenderer } from './renderers/investigation-report-html';
import { knowledgeMapHtmlRenderer } from './renderers/knowledge-map-html';
import { lessonHtmlRenderer } from './renderers/lesson-html';
import { prWalkthroughHtmlRenderer } from './renderers/pr-walkthrough-html';
import { quizHtmlRenderer } from './renderers/quiz-html';
import { reportHtmlRenderer } from './renderers/report-html';
import { researchReportHtmlRenderer } from './renderers/research-report-html';
import { securityReportHtmlRenderer } from './renderers/engineering-report/security-view';
import { timelineHtmlRenderer } from './renderers/timeline-html';
import { uiCatalogHtmlRenderer } from './renderers/ui-catalog-html';
import { uiPrototypeHtmlRenderer } from './renderers/ui-prototype-html';
import { videoMp4Renderer } from './renderers/video-mp4';
import { adrLogSourceAdapter } from './sources/adr-log';
import { contextInventorySourceAdapter } from './sources/context-inventory';
import { gitHistorySourceAdapter } from './sources/git-history';
import { gitPrSourceAdapter } from './sources/git-pr';
import { inlineSourceAdapter } from './sources/inline';
import { knowledgeGraphSourceAdapter } from './sources/knowledge-graph';
import { nxArchitectureSourceAdapter } from './sources/nx-architecture';
import { nxGraphSourceAdapter } from './sources/nx-graph';
import { packageGraphSourceAdapter } from './sources/package-graph';
import { uiComponentSourceAdapter } from './sources/ui-component';
import { uiFoundationSourceAdapter } from './sources/ui-foundation';
import { videoProjectSourceAdapter } from './sources/video-project';
import { videoStoryboardSourceAdapter } from './sources/video-storyboard';
import {
  cleanupRegisteredTempDirs,
  terminateActiveVideoChildren,
} from './video-process';
import { htmlOutputValidator } from './validators/html';
import { videoMp4OutputValidator } from './validators/video-mp4';

registerArtifactType(accessibilityReviewArtifactType);
registerArtifactType(architectureAssessmentArtifactType);
registerArtifactType(architectureMapArtifactType);
registerArtifactType(auditReportArtifactType);
registerArtifactType(branchingScenarioArtifactType);
registerArtifactType(codeQualityReportArtifactType);
registerArtifactType(codebaseMapArtifactType);
registerArtifactType(contextMapArtifactType);
registerArtifactType(dependencyAuditArtifactType);
registerArtifactType(designTokensArtifactType);
registerArtifactType(domainModelArtifactType);
registerArtifactType(featureDesignArtifactType);
registerArtifactType(flowMapArtifactType);
registerArtifactType(interactiveBookArtifactType);
registerArtifactType(investigationReportArtifactType);
registerArtifactType(knowledgeMapArtifactType);
registerArtifactType(lessonArtifactType);
registerArtifactType(prWalkthroughArtifactType);
registerArtifactType(quizArtifactType);
registerArtifactType(reportArtifactType);
registerArtifactType(researchReportArtifactType);
registerArtifactType(securityReportArtifactType);
registerArtifactType(timelineArtifactType);
registerArtifactType(uiCatalogArtifactType);
registerArtifactType(uiPrototypeArtifactType);
registerArtifactType(videoArtifactType);
registerSourceAdapter(adrLogSourceAdapter);
registerSourceAdapter(contextInventorySourceAdapter);
registerSourceAdapter(gitHistorySourceAdapter);
registerSourceAdapter(gitPrSourceAdapter);
registerSourceAdapter(inlineSourceAdapter);
registerSourceAdapter(knowledgeGraphSourceAdapter);
registerSourceAdapter(nxArchitectureSourceAdapter);
registerSourceAdapter(nxGraphSourceAdapter);
registerSourceAdapter(packageGraphSourceAdapter);
registerSourceAdapter(uiComponentSourceAdapter);
registerSourceAdapter(uiFoundationSourceAdapter);
registerSourceAdapter(videoProjectSourceAdapter);
registerSourceAdapter(videoStoryboardSourceAdapter);
registerRenderer(accessibilityReviewHtmlRenderer);
registerRenderer(architectureAssessmentHtmlRenderer);
registerRenderer(architectureMapHtmlRenderer);
registerRenderer(auditReportHtmlRenderer);
registerRenderer(branchingScenarioHtmlRenderer);
registerRenderer(codeQualityReportHtmlRenderer);
registerRenderer(codebaseMapHtmlRenderer);
registerRenderer(contextMapHtmlRenderer);
registerRenderer(dependencyAuditHtmlRenderer);
registerRenderer(designTokensHtmlRenderer);
registerRenderer(domainModelHtmlRenderer);
registerRenderer(featureDesignHtmlRenderer);
registerRenderer(flowMapHtmlRenderer);
registerRenderer(interactiveBookHtmlRenderer);
registerRenderer(investigationReportHtmlRenderer);
registerRenderer(knowledgeMapHtmlRenderer);
registerRenderer(lessonHtmlRenderer);
registerRenderer(prWalkthroughHtmlRenderer);
registerRenderer(quizHtmlRenderer);
registerRenderer(reportHtmlRenderer);
registerRenderer(researchReportHtmlRenderer);
registerRenderer(securityReportHtmlRenderer);
registerRenderer(timelineHtmlRenderer);
registerRenderer(uiCatalogHtmlRenderer);
registerRenderer(uiPrototypeHtmlRenderer);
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
    narrate: narrateCommand,
    transcribe: transcribeCommand,
  },
});

export default app;
