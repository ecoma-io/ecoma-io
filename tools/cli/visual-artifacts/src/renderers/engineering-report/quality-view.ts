import { escapeHtmlText } from '../../domain/html';
import {
  createEngineeringReportRenderer,
  sourcesListHtml,
} from '../engineering-report-html';
import {
  parseCodeQualityReportPayload,
  type CodeQualityReportPayload,
  type QualityMeasurementStatus,
} from '../../domain/types/code-quality-report';

const MEASUREMENT_STATUS_ORDER: readonly QualityMeasurementStatus[] = [
  'measured',
  'not-measured',
  'tool-unavailable',
];

function measurementsTableHtml(payload: CodeQualityReportPayload): string {
  const rows = payload.measurements.map((measurement) => {
    const source =
      measurement.source === undefined
        ? ''
        : `<code>${escapeHtmlText(measurement.source.tool)} ${escapeHtmlText(measurement.source.version)}</code>`;
    return [
      '<tr>',
      `<td>${escapeHtmlText(measurement.project)}</td>`,
      `<td><code>${escapeHtmlText(measurement.metric)}</code></td>`,
      `<td>${measurement.value === undefined ? '—' : escapeHtmlText(String(measurement.value))}</td>`,
      `<td>${escapeHtmlText(measurement.status)}</td>`,
      `<td>${source}</td>`,
      '</tr>',
    ].join('');
  });
  return [
    '<table class="va-table">',
    '<thead><tr><th scope="col">Project</th><th scope="col">Metric</th><th scope="col">Value</th><th scope="col">Status</th><th scope="col">Source</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
  ].join('');
}

function renderQualityView(payload: CodeQualityReportPayload): string {
  const hotspots = payload.hotspots ?? [];
  const gaps = payload.testing_gaps ?? [];
  const trends = payload.trends ?? [];
  const hotspotItems = hotspots.map(
    (hotspot) =>
      `<li><code>${escapeHtmlText(hotspot.project)}</code> ${escapeHtmlText(hotspot.reason)}</li>`,
  );
  const gapItems = gaps.map(
    (gap) =>
      `<li><code>${escapeHtmlText(gap.project)}</code> ${escapeHtmlText(gap.gap)}</li>`,
  );
  const trendRows = trends.map((trend) =>
    [
      '<tr>',
      `<td><code>${escapeHtmlText(trend.metric)}</code></td>`,
      `<td><code>${escapeHtmlText(trend.baseline_artifact)}</code></td>`,
      `<td>${escapeHtmlText(String(trend.baseline_value))}</td>`,
      `<td>${escapeHtmlText(String(trend.current_value))}</td>`,
      `<td>${escapeHtmlText(trend.direction)}</td>`,
      '</tr>',
    ].join(''),
  );
  return [
    '<h2 class="va-panel-title">Measurements</h2>',
    measurementsTableHtml(payload),
    hotspots.length === 0
      ? ''
      : [
          '<h3 class="va-subtitle">Hotspots</h3>',
          `<ul class="va-hotspots">${hotspotItems.join('')}</ul>`,
        ].join(''),
    gaps.length === 0
      ? ''
      : [
          '<h3 class="va-subtitle">Testing gaps</h3>',
          `<ul class="va-testing-gaps">${gapItems.join('')}</ul>`,
        ].join(''),
    trends.length === 0
      ? ''
      : [
          '<h3 class="va-subtitle">Trends</h3>',
          '<table class="va-table">',
          '<thead><tr><th scope="col">Metric</th><th scope="col">Baseline</th><th scope="col">Baseline value</th><th scope="col">Current value</th><th scope="col">Direction</th></tr></thead>',
          `<tbody>${trendRows.join('')}</tbody>`,
          '</table>',
        ].join(''),
  ].join('');
}

function renderQualityOverview(payload: CodeQualityReportPayload): string {
  const statusCounts = new Map<string, number>();
  for (const measurement of payload.measurements) {
    statusCounts.set(
      measurement.status,
      (statusCounts.get(measurement.status) ?? 0) + 1,
    );
  }
  const statusLine = MEASUREMENT_STATUS_ORDER.filter(
    (status) => (statusCounts.get(status) ?? 0) > 0,
  )
    .map((status) => `${statusCounts.get(status)} ${status}`)
    .join(', ');
  const sources = payload.measurements
    .map((measurement) => measurement.source)
    .filter((source) => source !== undefined);
  return [
    `<p class="va-note">Measurements: ${payload.measurements.length} (${statusLine})</p>`,
    `<p class="va-note">Hotspots: ${(payload.hotspots ?? []).length} · testing gaps: ${(payload.testing_gaps ?? []).length} · trends: ${(payload.trends ?? []).length}</p>`,
    sources.length === 0 ? '' : sourcesListHtml(sources),
  ].join('');
}

export const codeQualityReportHtmlRenderer =
  createEngineeringReportRenderer<CodeQualityReportPayload>({
    typeId: 'code-quality-report',
    kindLabel: 'Code quality report',
    parse: parseCodeQualityReportPayload,
    findings: (payload) => payload.findings,
    view: {
      tabLabel: 'Measurements',
      render: renderQualityView,
      overview: renderQualityOverview,
      sources: (payload) =>
        payload.measurements
          .map((measurement) => measurement.source)
          .filter((source) => source !== undefined),
    },
  });
