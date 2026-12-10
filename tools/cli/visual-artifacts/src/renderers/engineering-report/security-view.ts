import { escapeHtmlText } from '../../domain/html';
import {
  createEngineeringReportRenderer,
  sourcesListHtml,
} from '../engineering-report-html';
import {
  parseSecurityReportPayload,
  type SecurityReportPayload,
} from '../../domain/types/security-report';

function threatsTableHtml(payload: SecurityReportPayload): string {
  const threats = payload.threat_analysis?.threats ?? [];
  if (threats.length === 0) {
    return '<p class="va-empty">No threats were recorded for this assessment.</p>';
  }
  const rows = threats.map((threat) => {
    const boundaries = threat.boundary_ids
      .map((id) => `<code>${escapeHtmlText(id)}</code>`)
      .join(' ');
    const findingRefs = (threat.finding_ids ?? [])
      .map((id) => `<code>${escapeHtmlText(id)}</code>`)
      .join(' ');
    return [
      '<tr>',
      `<td><code>${escapeHtmlText(threat.id)}</code></td>`,
      `<td>${escapeHtmlText(threat.category)}</td>`,
      `<td>${escapeHtmlText(threat.statement)}</td>`,
      `<td>${boundaries}</td>`,
      `<td>${escapeHtmlText(threat.status)}</td>`,
      `<td>${findingRefs}</td>`,
      '</tr>',
    ].join('');
  });
  return [
    '<table class="va-table">',
    '<thead><tr><th scope="col">Threat</th><th scope="col">Category</th><th scope="col">Statement</th><th scope="col">Boundaries</th><th scope="col">Status</th><th scope="col">Findings</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
  ].join('');
}

function renderSecurityView(payload: SecurityReportPayload): string {
  const surface = payload.attack_surface ?? [];
  const boundaries = payload.trust_boundaries ?? [];
  const surfaceItems = surface.map(
    (entry) =>
      `<li><code>${escapeHtmlText(entry.id)}</code> <strong>${escapeHtmlText(entry.entrypoint)}</strong> <span class="va-chip va-status-chip">${escapeHtmlText(entry.exposure)}</span></li>`,
  );
  const boundaryItems = boundaries.map(
    (boundary) =>
      `<li><strong>${escapeHtmlText(boundary.name)}</strong> — ${escapeHtmlText(boundary.description)} <span class="va-ev-place">crosses: ${escapeHtmlText(boundary.crosses.join(', '))}</span></li>`,
  );
  return [
    '<h2 class="va-panel-title">Threat model</h2>',
    '<h3 class="va-subtitle">Attack surface</h3>',
    surface.length === 0
      ? '<p class="va-empty">No attack surface entries were recorded.</p>'
      : `<ul class="va-surface">${surfaceItems.join('')}</ul>`,
    '<h3 class="va-subtitle">Trust boundaries</h3>',
    boundaries.length === 0
      ? '<p class="va-empty">No trust boundaries were recorded.</p>'
      : `<ul class="va-boundaries">${boundaryItems.join('')}</ul>`,
    '<h3 class="va-subtitle">Threats</h3>',
    threatsTableHtml(payload),
    '<h3 class="va-subtitle">Coverage</h3>',
    `<p class="va-note">Assessed: ${escapeHtmlText(payload.coverage.assessed.join('; '))}</p>`,
    `<p class="va-note">Not assessed: ${escapeHtmlText(payload.coverage.not_assessed.join('; '))}</p>`,
    sourcesListHtml(payload.coverage.tools),
  ].join('');
}

function renderSecurityOverview(payload: SecurityReportPayload): string {
  const tools = payload.coverage.tools
    .map((tool) => `${tool.tool} ${tool.version}`)
    .join(', ');
  return [
    `<p class="va-note">Attack surface entries: ${(payload.attack_surface ?? []).length} · trust boundaries: ${(payload.trust_boundaries ?? []).length} · threats: ${(payload.threat_analysis?.threats ?? []).length}</p>`,
    `<p class="va-note">Assessed: ${escapeHtmlText(payload.coverage.assessed.join('; '))}</p>`,
    `<p class="va-note">Not assessed: ${escapeHtmlText(payload.coverage.not_assessed.join('; '))}</p>`,
    `<p class="va-note">Tools: ${escapeHtmlText(tools)}</p>`,
  ].join('');
}

export const securityReportHtmlRenderer =
  createEngineeringReportRenderer<SecurityReportPayload>({
    typeId: 'security-report',
    kindLabel: 'Security report',
    parse: parseSecurityReportPayload,
    findings: (payload) => payload.findings,
    view: {
      tabLabel: 'Threat model',
      render: renderSecurityView,
      overview: renderSecurityOverview,
      sources: (payload) => payload.coverage.tools,
    },
  });
