import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import type { InvestigationReportPayload } from '../domain/types/investigation-report';
import { parseInvestigationReportPayload } from '../domain/types/investigation-report';
import { GENERATOR_NAME } from '../domain/versions';
import { CLAIM_VIEW_CSS, CLAIM_VIEW_RUNTIME } from './claim-view';
import { renderStandaloneHtml } from './html-document';
import type {
  EmbeddedMetadata,
  RenderContext,
  RenderedOutput,
  Renderer,
} from '../domain/types';

const STYLE_CSS = `${CLAIM_VIEW_CSS}
.va-problem { margin-bottom: 8px; padding: 14px 18px; background: #ffffff; border: 1px solid #e2e8f0; border-left: 4px solid #b91c1c; border-radius: 8px; }
.va-problem p { margin: 0 0 6px; font-size: 14px; color: #334155; }
.va-problem p:last-child { margin-bottom: 0; }
.va-timeline { margin: 0; padding: 0; list-style: none; }
.va-timeline-entry { position: relative; margin: 0 0 12px; padding: 12px 16px 12px 24px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; }
.va-timeline-time { font-family: ui-monospace, monospace; font-size: 12px; color: #64748b; }
.va-timeline-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 4px; }
.va-timeline-entry h3 { margin: 4px 0; font-size: 15px; }
.va-timeline-entry p { margin: 0; font-size: 14px; color: #334155; }
.va-timeline-actor { margin-top: 4px; font-size: 12px; color: #64748b; }
.va-badge.va-phase-detection { background: #fee2e2; color: #7f1d1d; }
.va-badge.va-phase-diagnosis { background: #fef3c7; color: #713f12; }
.va-badge.va-phase-mitigation { background: #dbeafe; color: #1e3a8a; }
.va-badge.va-phase-repair { background: #dcfce7; color: #14532d; }
.va-badge.va-phase-follow-up { background: #e2e8f0; color: #0f172a; }
.va-observation { margin-bottom: 12px; padding: 12px 16px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; }
.va-observation-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 4px; }
.va-observation-id { font-family: ui-monospace, monospace; font-size: 12px; color: #64748b; }
.va-observation p { margin: 0 0 8px; font-size: 14px; }
.va-experiment { margin-bottom: 12px; padding: 14px 18px; background: #ffffff; border: 1px solid #e2e8f0; border-left: 4px solid #6d28d9; border-radius: 8px; }
.va-experiment-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 6px; }
.va-experiment-id { font-family: ui-monospace, monospace; font-size: 12px; color: #64748b; }
.va-badge.va-outcome-confirmed { background: #dcfce7; color: #14532d; }
.va-badge.va-outcome-refuted { background: #fee2e2; color: #7f1d1d; }
.va-badge.va-outcome-inconclusive { background: #fef3c7; color: #713f12; }
.va-experiment h3 { margin: 4px 0; font-size: 15px; }
.va-experiment-row { margin: 0 0 6px; font-size: 13px; color: #475569; }
.va-root-cause { padding: 14px 18px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; }
.va-root-cause p { margin: 0 0 8px; font-size: 14px; color: #7f1d1d; }
.va-root-cause-targets { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 12px; color: #7f1d1d; }
.va-resolution { padding: 14px 18px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; }
.va-resolution-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 6px; }
.va-resolution p { margin: 0 0 8px; font-size: 14px; color: #14532d; }
.va-badge.va-resolution-resolved { background: #dcfce7; color: #14532d; }
.va-badge.va-resolution-mitigated { background: #fef3c7; color: #713f12; }
.va-badge.va-resolution-monitoring { background: #dbeafe; color: #1e3a8a; }
.va-badge.va-resolution-unresolved { background: #fee2e2; color: #7f1d1d; }
.va-follow-ups { margin: 0; padding: 0; list-style: none; }
.va-follow-up { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 8px; padding: 10px 14px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 14px; }
.va-follow-up-meta { font-size: 12px; color: #64748b; }
.va-badge.va-follow-up-done { background: #dcfce7; color: #14532d; }
.va-badge.va-follow-up-in-progress { background: #dbeafe; color: #1e3a8a; }
.va-badge.va-follow-up-proposed { background: #e2e8f0; color: #0f172a; }
.va-badge.va-follow-up-dropped { background: #f1f5f9; color: #64748b; }
.va-limitations { padding: 12px 16px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; }
.va-limitations ul { margin: 0; padding-left: 18px; font-size: 14px; color: #713f12; }
.va-context { margin-top: 40px; }
.va-context h3 { margin: 20px 0 6px; font-size: 16px; }
.va-context p { margin: 0 0 10px; font-size: 15px; color: #334155; }`;

const RUNTIME_JS = `(function () {
  'use strict';
  ${CLAIM_VIEW_RUNTIME}
  var payloadElement = document.getElementById('va-payload');
  var rootElement = document.getElementById('va-root');
  if (payloadElement === null || rootElement === null) {
    return;
  }
  var data = JSON.parse(payloadElement.textContent);
  var claims = data.claims;
  var sources = data.sources;
  var sourcesById = {};
  sources.forEach(function (source) {
    sourcesById[source.id] = source;
  });
  var relations = vaRelationsOf(claims);
  var main = vaCreate('main', 'va-report');
  main.appendChild(vaCreate('h1', 'va-title', data.title));
  main.appendChild(vaCreate('p', 'va-summary', data.summary));
  if (data.scope) {
    main.appendChild(vaCreate('p', 'va-scope', 'Scope: ' + data.scope));
  }
  var verified = claims.filter(function (claim) { return claim.status === 'verified'; }).length;
  var hypotheses = claims.filter(function (claim) { return claim.kind === 'hypothesis'; }).length;
  var stats = claims.length + (claims.length === 1 ? ' claim' : ' claims');
  if (verified > 0) {
    stats += ', ' + verified + ' verified';
  }
  if (hypotheses > 0) {
    stats += ', ' + hypotheses + (hypotheses === 1 ? ' hypothesis' : ' hypotheses');
  }
  stats += '.';
  main.appendChild(vaCreate('p', 'va-stats', stats));
  var problemSection = vaSection('va-problem-title', 'Problem', main);
  var problemBox = vaCreate('div', 'va-problem');
  if (data.problem.context) {
    problemBox.appendChild(vaCreate('p', 'va-problem-context', data.problem.context));
  }
  problemBox.appendChild(vaCreate('p', 'va-problem-impact', 'Impact: ' + data.problem.impact));
  if (data.problem.scope) {
    problemBox.appendChild(vaCreate('p', 'va-problem-scope', 'Scope: ' + data.problem.scope));
  }
  problemSection.appendChild(problemBox);
  var timelineSection = vaSection('va-timeline-title', 'Timeline', main);
  var timelineList = vaCreate('ul', 'va-timeline');
  data.timeline.forEach(function (entry) {
    var item = vaCreate('li', 'va-timeline-entry');
    var head = vaCreate('div', 'va-timeline-head');
    head.appendChild(vaBadge(entry.phase, 'va-phase-' + entry.phase));
    head.appendChild(vaCreate('span', 'va-timeline-time', entry.at));
    item.appendChild(head);
    item.appendChild(vaCreate('h3', 'va-timeline-entry-title', entry.title));
    item.appendChild(vaCreate('p', 'va-timeline-entry-detail', entry.detail));
    if (entry.actor) {
      item.appendChild(vaCreate('p', 'va-timeline-actor', 'Actor: ' + entry.actor));
    }
    timelineList.appendChild(item);
  });
  timelineSection.appendChild(timelineList);
  var observationsSection = vaSection('va-observations-title', 'Observations', main);
  data.observations.forEach(function (observation) {
    var card = vaCreate('div', 'va-observation');
    var head = vaCreate('div', 'va-observation-head');
    head.appendChild(vaCreate('span', 'va-observation-id', observation.id));
    if (observation.at) {
      head.appendChild(vaCreate('span', 'va-timeline-time', observation.at));
    }
    card.appendChild(head);
    card.appendChild(vaCreate('p', 'va-observation-summary', observation.summary));
    card.appendChild(vaEvidenceList(observation.evidence, sourcesById));
    observationsSection.appendChild(card);
  });
  var claimsSection = vaSection('va-claims-title', 'Claims and hypotheses', main);
  var filterBar = vaCreate('div', 'va-filters');
  var state = { kind: 'all', status: 'all', confidence: 'all', query: '' };
  var resultCount = vaCreate('p', 'va-result-count');
  resultCount.setAttribute('role', 'status');
  resultCount.setAttribute('aria-live', 'polite');
  var emptyState = vaCreate('p', 'va-empty', 'No claims match the current filters.');
  emptyState.hidden = true;
  var cards = [];
  function refresh() {
    vaFilterClaims(claims, cards, state, resultCount, emptyState, 'claims');
  }
  vaAddSelect(filterBar, 'Kind', vaPresentValues(claims, 'kind', ['fact', 'assumption', 'hypothesis', 'decision', 'recommendation']), 'All kinds', function (value) {
    state.kind = value;
    refresh();
  });
  vaAddSelect(filterBar, 'Status', vaPresentValues(claims, 'status', ['verified', 'reported', 'disputed', 'declared', 'open', 'supported', 'contradicted', 'rejected', 'confirmed', 'adopted', 'superseded', 'proposed', 'accepted', 'deferred']), 'All statuses', function (value) {
    state.status = value;
    refresh();
  });
  vaAddSelect(filterBar, 'Confidence', vaPresentValues(claims, 'confidence', ['high', 'medium', 'low']), 'All confidence levels', function (value) {
    state.confidence = value;
    refresh();
  });
  vaAddSearch(filterBar, 'Search claims', function (value) {
    state.query = value;
    refresh();
  });
  claimsSection.appendChild(filterBar);
  claimsSection.appendChild(resultCount);
  claims.forEach(function (claim) {
    var card = vaClaimCard(claim, sourcesById, relations);
    claimsSection.appendChild(card);
    cards.push(card);
  });
  claimsSection.appendChild(emptyState);
  refresh();
  var experimentsSection = vaSection('va-experiments-title', 'Experiments', main);
  data.experiments.forEach(function (experiment) {
    var card = vaCreate('div', 'va-experiment');
    var head = vaCreate('div', 'va-experiment-head');
    head.appendChild(vaBadge(experiment.outcome, 'va-outcome-' + experiment.outcome));
    head.appendChild(vaCreate('span', 'va-experiment-id', experiment.id));
    head.appendChild(vaTargetButton('hypothesis ' + experiment.hypothesisId, experiment.hypothesisId));
    card.appendChild(head);
    card.appendChild(vaCreate('h3', 'va-experiment-question', experiment.question));
    card.appendChild(vaCreate('p', 'va-experiment-row', 'Method: ' + experiment.method));
    if (experiment.outcomeDetail) {
      card.appendChild(vaCreate('p', 'va-experiment-row', experiment.outcomeDetail));
    }
    card.appendChild(vaEvidenceList(experiment.evidence, sourcesById));
    experimentsSection.appendChild(card);
  });
  var rootCauseSection = vaSection('va-root-cause-title', 'Root cause', main);
  var rootCauseBox = vaCreate('div', 'va-root-cause');
  rootCauseBox.appendChild(vaCreate('p', 'va-root-cause-narrative', data.rootCause.narrative));
  var rootTargets = vaCreate('div', 'va-root-cause-targets');
  rootTargets.appendChild(vaCreate('span', 'va-root-cause-label', 'Root cause claim:'));
  rootTargets.appendChild(vaTargetButton(data.rootCause.claimId, data.rootCause.claimId));
  var factors = data.rootCause.contributingFactors || [];
  if (factors.length > 0) {
    rootTargets.appendChild(vaCreate('span', 'va-root-cause-label', 'Contributing factors:'));
    factors.forEach(function (factorId) {
      rootTargets.appendChild(vaTargetButton(factorId, factorId));
    });
  }
  rootCauseBox.appendChild(rootTargets);
  rootCauseSection.appendChild(rootCauseBox);
  var resolutionSection = vaSection('va-resolution-title', 'Resolution', main);
  var resolutionBox = vaCreate('div', 'va-resolution');
  var resolutionHead = vaCreate('div', 'va-resolution-head');
  resolutionHead.appendChild(vaBadge(data.resolution.status, 'va-resolution-' + data.resolution.status));
  resolutionBox.appendChild(resolutionHead);
  resolutionBox.appendChild(vaCreate('p', 'va-resolution-summary', data.resolution.summary));
  resolutionBox.appendChild(vaEvidenceList(data.resolution.evidence, sourcesById));
  resolutionSection.appendChild(resolutionBox);
  var followUpSection = vaSection('va-follow-ups-title', 'Follow-ups', main);
  var followUpList = vaCreate('ul', 'va-follow-ups');
  data.followUps.forEach(function (followUp) {
    var item = vaCreate('li', 'va-follow-up');
    item.appendChild(vaBadge(followUp.status, 'va-follow-up-' + followUp.status));
    item.appendChild(vaCreate('span', 'va-follow-up-action', followUp.action));
    if (followUp.owner) {
      item.appendChild(vaCreate('span', 'va-follow-up-meta', 'owner ' + followUp.owner));
    }
    if (followUp.tracking) {
      item.appendChild(vaCreate('span', 'va-follow-up-meta', followUp.tracking));
    }
    followUpList.appendChild(item);
  });
  followUpSection.appendChild(followUpList);
  var limitationsSection = vaSection('va-limitations-title', 'Limitations', main);
  var limitationsBox = vaCreate('div', 'va-limitations');
  var limitationList = vaCreate('ul', 'va-limitation-list');
  data.limitations.forEach(function (limitation) {
    limitationList.appendChild(vaCreate('li', 'va-limitation', limitation));
  });
  limitationsBox.appendChild(limitationList);
  limitationsSection.appendChild(limitationsBox);
  var sourcesSection = vaSection('va-sources-title', 'Sources', main);
  sourcesSection.appendChild(vaSourceList(sources));
  var sections = data.sections || [];
  if (sections.length > 0) {
    var contextSection = vaSection('va-context-title', 'Context', main);
    contextSection.className = 'va-context';
    sections.forEach(function (section) {
      contextSection.appendChild(vaCreate('h3', 'va-context-title-text', section.title));
      section.paragraphs.forEach(function (paragraph) {
        contextSection.appendChild(vaCreate('p', 'va-context-paragraph', paragraph));
      });
    });
  }
  rootElement.appendChild(main);
})();`;

function serializeInvestigationReportDocument(
  payload: InvestigationReportPayload,
  context: RenderContext,
): string {
  const metadata: EmbeddedMetadata = {
    schema_version: context.schemaVersion,
    artifact_type: context.artifactType,
    generator: GENERATOR_NAME,
    generator_version: context.generatorVersion,
    payload_schema_version: context.payloadSchemaVersion,
  };
  return renderStandaloneHtml({
    title: context.artifactTitle,
    metadata,
    payload,
    styles: STYLE_CSS,
    runtimeScript: RUNTIME_JS,
    lang: payload.lang,
  });
}

export const investigationReportHtmlRenderer: Renderer = {
  typeId: 'investigation-report',
  formatId: 'html',
  render(payload: unknown, context: RenderContext): Promise<RenderedOutput> {
    try {
      const report = parseInvestigationReportPayload(payload);
      const document = serializeInvestigationReportDocument(report, context);
      return Promise.resolve({
        formatId: 'html',
        bytes: new TextEncoder().encode(document),
        sidecarPatch: {},
      });
    } catch (error) {
      if (error instanceof ArtifactError) {
        throw error;
      }
      throw new ArtifactError(
        `investigation-report render failed: ${errorMessage(error)}`,
      );
    }
  },
};
