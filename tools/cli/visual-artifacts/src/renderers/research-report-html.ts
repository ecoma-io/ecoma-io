import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import type { ResearchReportPayload } from '../domain/types/research-report';
import { parseResearchReportPayload } from '../domain/types/research-report';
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
.va-question { margin-bottom: 12px; padding: 14px 18px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; }
.va-question-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.va-question-id { font-family: ui-monospace, monospace; font-size: 12px; color: #64748b; }
.va-badge.va-question-answered { background: #dcfce7; color: #14532d; }
.va-badge.va-question-partial { background: #fef3c7; color: #713f12; }
.va-badge.va-question-open { background: #fee2e2; color: #7f1d1d; }
.va-question-text { margin: 6px 0 0; font-size: 15px; }
.va-question-targets { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; font-size: 12px; color: #64748b; }
.va-method-step { margin-bottom: 10px; padding: 12px 16px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; }
.va-method-step h3 { margin: 0 0 6px; font-size: 15px; }
.va-method-row { margin: 0; font-size: 13px; color: #475569; }
.va-compare { margin-bottom: 12px; padding: 12px 16px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; }
.va-compare-head { margin: 0 0 8px; font-size: 13px; font-weight: 600; color: #475569; }
.va-compare-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.va-compare-cell { padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; }
.va-compare-cell h4 { margin: 0 0 4px; font-family: ui-monospace, monospace; font-size: 12px; color: #64748b; }
.va-compare-cell p { margin: 0; font-size: 14px; }
.va-compare-meta { display: block; margin-top: 6px; font-size: 12px; color: #64748b; }
.va-limitations { padding: 12px 16px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; }
.va-limitations ul { margin: 0; padding-left: 18px; font-size: 14px; color: #713f12; }
.va-context { margin-top: 40px; }
.va-context h3 { margin: 20px 0 6px; font-size: 16px; }
.va-context p { margin: 0 0 10px; font-size: 15px; color: #334155; }
@media (max-width: 640px) { .va-compare-grid { grid-template-columns: minmax(0, 1fr); } }`;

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
  var questionsSection = vaSection('va-questions-title', 'Research questions', main);
  data.researchQuestions.forEach(function (question) {
    var card = vaCreate('div', 'va-question');
    var head = vaCreate('div', 'va-question-head');
    head.appendChild(vaBadge(question.status, 'va-question-' + question.status));
    head.appendChild(vaCreate('span', 'va-question-id', question.id));
    card.appendChild(head);
    card.appendChild(vaCreate('p', 'va-question-text', question.question));
    if (question.answeredBy && question.answeredBy.length > 0) {
      var targets = vaCreate('div', 'va-question-targets');
      targets.appendChild(vaCreate('span', 'va-question-targets-label', 'Answered by:'));
      question.answeredBy.forEach(function (targetId) {
        targets.appendChild(vaTargetButton(targetId, targetId));
      });
      card.appendChild(targets);
    }
    questionsSection.appendChild(card);
  });
  var methodology = data.methodology || [];
  if (methodology.length > 0) {
    var methodSection = vaSection('va-method-title', 'Methodology', main);
    methodology.forEach(function (step) {
      var block = vaCreate('div', 'va-method-step');
      block.appendChild(vaCreate('h3', 'va-method-title-text', step.title));
      if (step.tool) {
        block.appendChild(vaCreate('p', 'va-method-row', 'Tool: ' + step.tool));
      }
      if (step.query) {
        block.appendChild(vaCreate('p', 'va-method-row', 'Query: ' + step.query));
      }
      if (step.included) {
        block.appendChild(vaCreate('p', 'va-method-row', 'Included: ' + step.included));
      }
      if (step.excluded) {
        block.appendChild(vaCreate('p', 'va-method-row', 'Excluded: ' + step.excluded));
      }
      if (step.notes) {
        block.appendChild(vaCreate('p', 'va-method-row', step.notes));
      }
      methodSection.appendChild(block);
    });
  }
  var claimsSection = vaSection('va-claims-title', 'Claims', main);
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
  var comparisons = [];
  var seenPairs = {};
  claims.forEach(function (claim) {
    if (claim.kind !== 'hypothesis') {
      return;
    }
    (claim.links || []).forEach(function (link) {
      if (link.rel !== 'alternative_to') {
        return;
      }
      var target = null;
      claims.forEach(function (candidate) {
        if (candidate.id === link.target) {
          target = candidate;
        }
      });
      if (target === null) {
        return;
      }
      var pairKey = [claim.id, target.id].sort().join('|');
      if (seenPairs[pairKey]) {
        return;
      }
      seenPairs[pairKey] = true;
      comparisons.push([claim, target]);
    });
  });
  if (comparisons.length > 0) {
    var compareSection = vaSection('va-compare-title', 'Competing hypotheses', main);
    comparisons.forEach(function (pair) {
      var block = vaCreate('div', 'va-compare');
      block.appendChild(vaCreate('p', 'va-compare-head', pair[0].id + ' vs ' + pair[1].id));
      var grid = vaCreate('div', 'va-compare-grid');
      pair.forEach(function (hypothesis) {
        var cell = vaCreate('div', 'va-compare-cell');
        cell.appendChild(vaCreate('h4', 'va-compare-id', hypothesis.id + ' (' + hypothesis.status + ', confidence ' + hypothesis.confidence + ')'));
        cell.appendChild(vaCreate('p', 'va-compare-statement', hypothesis.statement));
        cell.appendChild(vaCreate('span', 'va-compare-meta', 'evidence ' + hypothesis.evidence.length + ', falsifiers ' + (hypothesis.falsifiers || []).length));
        grid.appendChild(cell);
      });
      block.appendChild(grid);
      compareSection.appendChild(block);
    });
  }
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

function serializeResearchReportDocument(
  payload: ResearchReportPayload,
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

export const researchReportHtmlRenderer: Renderer = {
  typeId: 'research-report',
  formatId: 'html',
  render(payload: unknown, context: RenderContext): Promise<RenderedOutput> {
    try {
      const report = parseResearchReportPayload(payload);
      const document = serializeResearchReportDocument(report, context);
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
        `research-report render failed: ${errorMessage(error)}`,
      );
    }
  },
};
