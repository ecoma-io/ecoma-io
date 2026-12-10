import { escapeHtmlText } from '../../domain/html';
import { createEngineeringReportRenderer } from '../engineering-report-html';
import {
  parseAuditReportPayload,
  type AuditReportPayload,
  type AuditControlStatus,
} from '../../domain/types/audit-report';

const CONTROL_STATUS_ORDER: readonly AuditControlStatus[] = [
  'satisfied',
  'partial',
  'violated',
  'not-applicable',
  'not-assessed',
];

function controlsTableHtml(payload: AuditReportPayload): string {
  const rows = payload.controls.map((control) => {
    const findingRefs = (control.finding_ids ?? [])
      .map((id) => `<code>${escapeHtmlText(id)}</code>`)
      .join(' ');
    return [
      '<tr>',
      `<td><code>${escapeHtmlText(control.id)}</code></td>`,
      `<td>${escapeHtmlText(control.title)}</td>`,
      `<td>${control.level === undefined ? '' : escapeHtmlText(String(control.level))}</td>`,
      `<td>${escapeHtmlText(control.status)}</td>`,
      `<td>${(control.evidence ?? []).length}</td>`,
      `<td>${findingRefs}</td>`,
      `<td>${control.exception_id === undefined ? '' : `<code>${escapeHtmlText(control.exception_id)}</code>`}</td>`,
      '</tr>',
    ].join('');
  });
  return [
    '<table class="va-table">',
    '<thead><tr><th scope="col">Control</th><th scope="col">Title</th><th scope="col">Level</th><th scope="col">Status</th><th scope="col">Evidence</th><th scope="col">Findings</th><th scope="col">Exception</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
  ].join('');
}

function renderAuditView(payload: AuditReportPayload): string {
  const exceptions = payload.exceptions ?? [];
  const history = payload.history ?? [];
  const exceptionItems = exceptions.map(
    (exception) =>
      `<li><code>${escapeHtmlText(exception.id)}</code> ${escapeHtmlText(exception.rationale)}${exception.expires_commit === undefined ? '' : ` <span class="va-ev-place">expires at commit <code>${escapeHtmlText(exception.expires_commit)}</code></span>`}</li>`,
  );
  const historyItems = history.map(
    (entry) =>
      `<li><code>${escapeHtmlText(entry.artifact_path)}</code>${entry.artifact_sha256 === undefined ? '' : ` (sha256 <code>${escapeHtmlText(entry.artifact_sha256)}</code>)`}${entry.commit === undefined ? '' : ` at commit <code>${escapeHtmlText(entry.commit)}</code>`}</li>`,
  );
  return [
    '<h2 class="va-panel-title">Controls</h2>',
    `<p class="va-note">Framework: ${escapeHtmlText(payload.framework.id)} ${escapeHtmlText(payload.framework.version)}${payload.framework.source_ref === undefined ? '' : ` (${escapeHtmlText(payload.framework.source_ref)})`}</p>`,
    controlsTableHtml(payload),
    exceptions.length === 0
      ? ''
      : [
          '<h3 class="va-subtitle">Exceptions</h3>',
          `<ul class="va-exceptions">${exceptionItems.join('')}</ul>`,
        ].join(''),
    history.length === 0
      ? ''
      : [
          '<h3 class="va-subtitle">Audit history</h3>',
          `<ul class="va-history">${historyItems.join('')}</ul>`,
        ].join(''),
  ].join('');
}

function renderAuditOverview(payload: AuditReportPayload): string {
  const statusCounts = new Map<string, number>();
  for (const control of payload.controls) {
    statusCounts.set(
      control.status,
      (statusCounts.get(control.status) ?? 0) + 1,
    );
  }
  const statusLine = CONTROL_STATUS_ORDER.filter(
    (status) => (statusCounts.get(status) ?? 0) > 0,
  )
    .map((status) => `${statusCounts.get(status)} ${status}`)
    .join(', ');
  return [
    `<p class="va-note">Controls: ${payload.controls.length} (${statusLine})</p>`,
    `<p class="va-note">Exceptions: ${(payload.exceptions ?? []).length} · history entries: ${(payload.history ?? []).length}${payload.supersedes === undefined ? '' : ' · supersedes a prior report'}</p>`,
  ].join('');
}

export const auditReportHtmlRenderer =
  createEngineeringReportRenderer<AuditReportPayload>({
    typeId: 'audit-report',
    kindLabel: 'Audit report',
    parse: parseAuditReportPayload,
    findings: (payload) => payload.findings,
    view: {
      tabLabel: 'Controls',
      render: renderAuditView,
      overview: renderAuditOverview,
    },
  });
