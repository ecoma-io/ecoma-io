import { escapeHtmlText } from '../../domain/html';
import {
  createEngineeringReportRenderer,
  sourcesListHtml,
} from '../engineering-report-html';
import {
  parseArchitectureAssessmentPayload,
  type ArchitectureAssessmentPayload,
} from '../../domain/types/architecture-assessment';

function metricsTableHtml(payload: ArchitectureAssessmentPayload): string {
  const metrics = payload.metrics ?? [];
  if (metrics.length === 0) {
    return '<p class="va-empty">No coupling metrics were captured for this run.</p>';
  }
  const rows = metrics.map((metric) =>
    [
      '<tr>',
      `<td>${escapeHtmlText(metric.project)}</td>`,
      `<td>${escapeHtmlText(metric.metric)}</td>`,
      `<td>${escapeHtmlText(String(metric.value))}</td>`,
      `<td>${escapeHtmlText(metric.source.tool)} ${escapeHtmlText(metric.source.version)}</td>`,
      '</tr>',
    ].join(''),
  );
  return [
    '<table class="va-table">',
    '<thead><tr><th scope="col">Project</th><th scope="col">Metric</th><th scope="col">Value</th><th scope="col">Source</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
  ].join('');
}

function renderArchitectureView(
  payload: ArchitectureAssessmentPayload,
): string {
  const recommendations = payload.recommendations ?? [];
  const layerChips = payload.target_model.layers
    .map(
      (layer) =>
        `<span class="va-chip va-category-chip">${escapeHtmlText(layer)}</span>`,
    )
    .join(' ');
  const ruleRows = payload.target_model.rules.map((rule) =>
    [
      '<tr>',
      `<td><code>${escapeHtmlText(rule.id)}</code></td>`,
      `<td>${escapeHtmlText(rule.statement)}</td>`,
      `<td>${escapeHtmlText(rule.severity_if_violated)}</td>`,
      '</tr>',
    ].join(''),
  );
  const recommendationItems = recommendations.map(
    (recommendation) =>
      `<li><code>${escapeHtmlText(recommendation.id)}</code> ${escapeHtmlText(recommendation.statement)}${(recommendation.finding_ids ?? []).length === 0 ? '' : ` <span class="va-ev-place">addresses: ${(recommendation.finding_ids ?? []).map((id) => `<code>${escapeHtmlText(id)}</code>`).join(' ')}</span>`}</li>`,
  );
  return [
    '<h2 class="va-panel-title">Target model</h2>',
    `<p class="va-note">Layers: ${layerChips}</p>`,
    '<h3 class="va-subtitle">Rules</h3>',
    [
      '<table class="va-table">',
      '<thead><tr><th scope="col">Rule</th><th scope="col">Statement</th><th scope="col">Severity if violated</th></tr></thead>',
      `<tbody>${ruleRows.join('')}</tbody>`,
      '</table>',
    ].join(''),
    '<h3 class="va-subtitle">Metrics</h3>',
    metricsTableHtml(payload),
    recommendations.length === 0
      ? ''
      : [
          '<h3 class="va-subtitle">Recommendations</h3>',
          `<ul class="va-recommendations">${recommendationItems.join('')}</ul>`,
        ].join(''),
  ].join('');
}

function renderArchitectureOverview(
  payload: ArchitectureAssessmentPayload,
): string {
  const metrics = payload.metrics ?? [];
  const metricSources = metrics.map((metric) => metric.source);
  const seen = new Set<string>();
  const uniqueSources = metricSources.filter((source) => {
    const key = `${source.tool} ${source.version}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
  return [
    `<p class="va-note">Layers: ${escapeHtmlText(payload.target_model.layers.join(', '))}</p>`,
    `<p class="va-note">Rules: ${payload.target_model.rules.length} · metrics: ${metrics.length} · recommendations: ${(payload.recommendations ?? []).length}</p>`,
    uniqueSources.length === 0 ? '' : sourcesListHtml(uniqueSources),
  ].join('');
}

export const architectureAssessmentHtmlRenderer =
  createEngineeringReportRenderer<ArchitectureAssessmentPayload>({
    typeId: 'architecture-assessment',
    kindLabel: 'Architecture assessment',
    parse: parseArchitectureAssessmentPayload,
    findings: (payload) => payload.findings,
    view: {
      tabLabel: 'Target model',
      render: renderArchitectureView,
      overview: renderArchitectureOverview,
      sources: (payload) =>
        (payload.metrics ?? []).map((metric) => metric.source),
    },
  });
