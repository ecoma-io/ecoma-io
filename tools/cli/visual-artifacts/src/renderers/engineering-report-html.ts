import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import {
  citationAnchorHtml,
  escapeHtmlAttr,
  escapeHtmlText,
} from '../domain/html';
import {
  ENG_CONFIDENCES,
  ENG_SEVERITIES,
  ENG_STATUSES,
  type EngEnvelope,
  type EngFinding,
  type EngSection,
  type EngSource,
  type EngVerification,
} from '../domain/engineering-report';
import { embeddedMetadataOf } from '../domain/metadata';
import type { RenderContext, RenderedOutput, Renderer } from '../domain/types';
import { renderStandaloneHtml } from './html-document';

const SEVERITY_RANK: Readonly<Record<string, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

function severityRank(severity: string): number {
  return SEVERITY_RANK[severity] ?? 4;
}

export interface EngineeringReportView<T> {
  readonly tabLabel: string;
  readonly render: (payload: T) => string;
  readonly overview?: (payload: T) => string;
  readonly sources?: (payload: T) => readonly EngSource[];
}

export interface EngineeringReportProfile<T extends EngEnvelope> {
  readonly typeId: string;
  readonly kindLabel: string;
  readonly parse: (value: unknown) => T;
  readonly findings: (payload: T) => readonly EngFinding[];
  readonly view: EngineeringReportView<T>;
}

function sortedFindings(findings: readonly EngFinding[]): EngFinding[] {
  return [...findings].sort(
    (left, right) =>
      severityRank(left.severity) - severityRank(right.severity) ||
      (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
  );
}

function countBy<T>(
  values: readonly T[],
  key: (value: T) => string,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(key(value), (counts.get(key(value)) ?? 0) + 1);
  }
  return counts;
}

function countLine(
  counts: Map<string, number>,
  order: readonly string[],
  label: string,
): string {
  const parts = order
    .filter((value) => (counts.get(value) ?? 0) > 0)
    .map((value) => `${counts.get(value)} ${value}`);
  if (parts.length === 0) {
    return `0 ${label}`;
  }
  return parts.join(', ');
}

function severityBarHtml(findings: readonly EngFinding[]): string {
  const total = findings.length;
  if (total === 0) {
    return '';
  }
  const counts = countBy(findings, (finding) => finding.severity);
  const segments = ENG_SEVERITIES.filter(
    (severity) => (counts.get(severity) ?? 0) > 0,
  ).map(
    (severity) =>
      `<span class="va-seg va-seg-${severity}" style="width:${(
        ((counts.get(severity) ?? 0) / total) *
        100
      ).toFixed(2)}%"></span>`,
  );
  const label = ENG_SEVERITIES.map(
    (severity) => `${severity} ${counts.get(severity) ?? 0}`,
  ).join(', ');
  return [
    `<div class="va-bar" aria-hidden="true">${segments.join('')}</div>`,
    `<p class="va-counts">${escapeHtmlText(label)}</p>`,
  ].join('');
}

function chip(className: string, text: string): string {
  return `<span class="va-chip ${className}">${escapeHtmlText(text)}</span>`;
}

const SEVERITY_CHIP_VARIANTS = new Set([
  'critical',
  'high',
  'medium',
  'low',
  'info',
]);

function severityChip(severity: string): string {
  const className = SEVERITY_CHIP_VARIANTS.has(severity)
    ? `va-severity-${severity}`
    : 'va-severity-info';
  return chip(className, severity);
}

function evidenceListHtml(
  evidence: readonly {
    readonly kind: string;
    readonly ref: string;
    readonly path?: string;
    readonly line?: number;
    readonly detail?: string;
  }[],
): string {
  const items = evidence.map((entry) => {
    const place =
      entry.path === undefined
        ? ''
        : `<span class="va-ev-place">${escapeHtmlText(entry.path)}${entry.line === undefined ? '' : `:${entry.line}`}</span>`;
    const detail =
      entry.detail === undefined
        ? ''
        : `<span class="va-ev-detail">${escapeHtmlText(entry.detail)}</span>`;
    return [
      '<li>',
      chip('va-ev-kind', entry.kind),
      ` ${citationAnchorHtml(entry.kind, entry.ref)}`,
      place,
      detail,
      '</li>',
    ].join('');
  });
  return `<ul class="va-evidence">${items.join('')}</ul>`;
}

export function sourcesListHtml(sources: readonly EngSource[]): string {
  if (sources.length === 0) {
    return '<p class="va-empty">No tool sources are recorded in this report.</p>';
  }
  const rows = sources.map((source) => {
    const command =
      source.command === undefined ? '' : escapeHtmlText(source.command);
    const artifact =
      source.output_artifact === undefined
        ? ''
        : escapeHtmlText(
            source.output_artifact.path +
              (source.output_artifact.sha256 === undefined
                ? ''
                : ` (sha256 ${source.output_artifact.sha256})`),
          );
    return [
      '<tr>',
      `<td>${escapeHtmlText(source.tool)}</td>`,
      `<td><code>${escapeHtmlText(source.version)}</code></td>`,
      `<td><code>${command}</code></td>`,
      `<td><code>${artifact}</code></td>`,
      '</tr>',
    ].join('');
  });
  return [
    '<table class="va-table va-sources-table">',
    '<thead><tr><th scope="col">Tool</th><th scope="col">Version</th><th scope="col">Command</th><th scope="col">Output artifact</th></tr></thead>',
    `<tbody>${rows.join('')}</tbody>`,
    '</table>',
  ].join('');
}

function sectionsHtml(sections: readonly EngSection[]): string {
  return sections
    .map((section) =>
      [
        '<section class="va-method-section">',
        `<h3>${escapeHtmlText(section.title)}</h3>`,
        section.paragraphs
          .map((paragraph) => `<p>${escapeHtmlText(paragraph)}</p>`)
          .join(''),
        '</section>',
      ].join(''),
    )
    .join('');
}

function detailBlock(title: string, body: string): string {
  return `<h4>${escapeHtmlText(title)}</h4>${body}`;
}

function verificationHtml(verification: EngVerification): string {
  const method =
    verification.method === undefined
      ? ''
      : ` — ${escapeHtmlText(verification.method)}`;
  const evidence =
    verification.evidence === undefined
      ? ''
      : evidenceListHtml(verification.evidence);
  return [
    `<p><strong>${escapeHtmlText(verification.state)}</strong>${method}</p>`,
    evidence,
  ].join('');
}

function remediationHtml(finding: EngFinding): string {
  if (finding.remediation === undefined) {
    return '';
  }
  const remediation = finding.remediation;
  const steps =
    remediation.steps === undefined
      ? ''
      : `<ol class="va-steps">${remediation.steps
          .map((step) => `<li>${escapeHtmlText(step)}</li>`)
          .join('')}</ol>`;
  const effort =
    remediation.effort === undefined
      ? ''
      : `<p class="va-effort">effort: ${escapeHtmlText(remediation.effort)}</p>`;
  return [`<p>${escapeHtmlText(remediation.summary)}</p>`, steps, effort].join(
    '',
  );
}

function findingCardHtml(finding: EngFinding): string {
  const haystack = [
    finding.id,
    finding.title,
    finding.summary,
    finding.category,
    ...(finding.tags ?? []),
  ]
    .join(' ')
    .toLowerCase();
  const idParts = [
    `<p class="va-finding-id">${escapeHtmlText(finding.id)}`,
    finding.introduced_in === undefined
      ? ''
      : ` · introduced <code>${escapeHtmlText(finding.introduced_in)}</code>`,
    '</p>',
  ].join('');
  const details: string[] = [];
  if (finding.impact !== undefined) {
    details.push(
      detailBlock('Impact', `<p>${escapeHtmlText(finding.impact)}</p>`),
    );
  }
  if (finding.disposition_rationale !== undefined) {
    details.push(
      detailBlock(
        'Disposition',
        `<p>${escapeHtmlText(finding.disposition_rationale)}</p>`,
      ),
    );
  }
  if (finding.resolution !== undefined) {
    details.push(
      detailBlock('Resolution', `<p>${escapeHtmlText(finding.resolution)}</p>`),
    );
  }
  if (finding.remediation !== undefined) {
    details.push(detailBlock('Remediation', remediationHtml(finding)));
  }
  if (finding.verification !== undefined) {
    details.push(
      detailBlock('Verification', verificationHtml(finding.verification)),
    );
  }
  details.push(detailBlock('Evidence', evidenceListHtml(finding.evidence)));
  if (finding.references !== undefined && finding.references.length > 0) {
    const items = finding.references
      .map(
        (reference) =>
          `<li><code>${escapeHtmlText(reference.system)}: ${escapeHtmlText(reference.id)}</code></li>`,
      )
      .join('');
    details.push(
      detailBlock('References', `<ul class="va-references">${items}</ul>`),
    );
  }
  if (finding.source !== undefined) {
    details.push(detailBlock('Source', sourcesListHtml([finding.source])));
  }
  const tags =
    finding.tags === undefined || finding.tags.length === 0
      ? ''
      : `<ul class="va-tags" aria-label="Tags">${finding.tags
          .map((tag) => `<li>${escapeHtmlText(tag)}</li>`)
          .join('')}</ul>`;
  return [
    '<article class="va-finding" tabindex="-1"',
    ` data-severity="${escapeHtmlAttr(finding.severity)}"`,
    ` data-status="${escapeHtmlAttr(finding.status)}"`,
    ` data-confidence="${escapeHtmlAttr(finding.confidence)}"`,
    ` data-category="${escapeHtmlAttr(finding.category)}"`,
    ` data-search="${escapeHtmlAttr(haystack)}">`,
    '<div class="va-finding-head">',
    severityChip(finding.severity),
    chip('va-status-chip', finding.status),
    chip('va-category-chip', finding.category),
    `<span class="va-confidence">confidence: ${escapeHtmlText(finding.confidence)}</span>`,
    '</div>',
    `<h3>${escapeHtmlText(finding.title)}</h3>`,
    idParts,
    `<p class="va-finding-summary">${escapeHtmlText(finding.summary)}</p>`,
    `<button type="button" class="va-toggle" aria-expanded="false" aria-controls="va-details-${escapeHtmlAttr(finding.id)}">Details</button>`,
    `<div class="va-details" id="va-details-${escapeHtmlAttr(finding.id)}" hidden>${details.join('')}</div>`,
    tags,
    '</article>',
  ].join('');
}

function findingsPanelHtml(findings: readonly EngFinding[]): string {
  const categories = [
    ...new Set(findings.map((finding) => finding.category)),
  ].sort();
  const select = (
    name: string,
    label: string,
    values: readonly string[],
    allLabel: string,
  ): string => {
    const options = values
      .map(
        (value) =>
          `<option value="${escapeHtmlAttr(value)}">${escapeHtmlText(value)}</option>`,
      )
      .join('');
    return [
      '<label class="va-filter">',
      `<span>${escapeHtmlText(label)}</span>`,
      `<select data-filter="${escapeHtmlAttr(name)}"><option value="all">${escapeHtmlText(allLabel)}</option>${options}</select>`,
      '</label>',
    ].join('');
  };
  const filterBar = [
    '<div class="va-filters">',
    select(
      'severity',
      'Severity',
      presentValues(findings, 'severity'),
      'All severities',
    ),
    select(
      'status',
      'Status',
      presentValues(findings, 'status'),
      'All statuses',
    ),
    select(
      'confidence',
      'Confidence',
      presentValues(findings, 'confidence'),
      'All confidence levels',
    ),
    select('category', 'Category', categories, 'All categories'),
    '<label class="va-filter va-filter-search">',
    '<span>Search</span>',
    '<input type="search" class="va-search-input" placeholder="Search findings" aria-label="Search findings" />',
    '</label>',
    '</div>',
    '<p class="va-result-count" role="status" aria-live="polite"></p>',
  ].join('');
  const cards =
    findings.length === 0
      ? '<p class="va-empty">No findings are recorded in this report.</p>'
      : findings.map(findingCardHtml).join('');
  return `<section aria-labelledby="va-panel-findings-heading" class="va-findings"><h2 id="va-panel-findings-heading" class="va-panel-title">Findings</h2>${filterBar}<div class="va-finding-list">${cards}</div></section>`;
}

function presentValues(
  findings: readonly EngFinding[],
  field: 'severity' | 'status' | 'confidence',
): string[] {
  const values = new Set(findings.map((finding) => finding[field]));
  const order =
    field === 'severity'
      ? ENG_SEVERITIES
      : field === 'status'
        ? ENG_STATUSES
        : ENG_CONFIDENCES;
  return order.filter((value) => values.has(value));
}

function tabButton(id: string, label: string, selected: boolean): string {
  return `<button type="button" role="tab" id="va-tab-${id}" aria-controls="va-panel-${id}" aria-selected="${selected ? 'true' : 'false'}" tabindex="${selected ? 0 : -1}">${escapeHtmlText(label)}</button>`;
}

function panel(id: string, hidden: boolean, body: string): string {
  return `<div class="va-panel" role="tabpanel" id="va-panel-${id}" aria-labelledby="va-tab-${id}"${hidden ? ' hidden' : ''}>${body}</div>`;
}

function overviewPanelHtml<T extends EngEnvelope>(
  profile: EngineeringReportProfile<T>,
  payload: T,
  findings: readonly EngFinding[],
): string {
  const severityCounts = countBy(findings, (finding) => finding.severity);
  const statusCounts = countBy(findings, (finding) => finding.status);
  const verdict =
    findings.length === 0
      ? '<p class="va-verdict">No findings are recorded in this report.</p>'
      : [
          `<p class="va-verdict">${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}: ${escapeHtmlText(countLine(severityCounts, ENG_SEVERITIES, 'findings'))}.</p>`,
          `<p class="va-verdict-aside">statuses: ${escapeHtmlText(countLine(statusCounts, ENG_STATUSES, 'open'))}</p>`,
        ].join('');
  const topRisks = findings.slice(0, 5);
  const topList =
    topRisks.length === 0
      ? ''
      : [
          '<ol class="va-top-list">',
          ...topRisks.map(
            (finding) =>
              `<li>${severityChip(finding.severity)} <strong>${escapeHtmlText(finding.title)}</strong> <span class="va-top-evidence">${finding.evidence.length} ${finding.evidence.length === 1 ? 'evidence ref' : 'evidence refs'}</span></li>`,
          ),
          '</ol>',
        ].join('');
  const extra =
    profile.view.overview === undefined ? '' : profile.view.overview(payload);
  return [
    `<h2 class="va-panel-title">Overview</h2>`,
    verdict,
    severityBarHtml(findings),
    `<h3 class="va-subtitle">Top risks</h3>`,
    topList,
    extra,
  ].join('');
}

function methodPanelHtml(payload: EngEnvelope): string {
  const sections = payload.sections ?? [];
  const limitations = payload.limitations ?? [];
  return [
    '<h2 class="va-panel-title">Method and evidence</h2>',
    sections.length === 0
      ? '<p class="va-empty">No method sections are recorded in this report.</p>'
      : sectionsHtml(sections),
    limitations.length === 0
      ? ''
      : [
          '<h3 class="va-subtitle">Limitations</h3>',
          `<ul class="va-limitations">${limitations
            .map((limitation) => `<li>${escapeHtmlText(limitation)}</li>`)
            .join('')}</ul>`,
        ].join(''),
  ].join('');
}

function sourcesPanelHtml(sources: readonly EngSource[]): string {
  return [
    '<h2 class="va-panel-title">Sources</h2>',
    '<p class="va-note">Every tool, version, command and saved output cited by this report.</p>',
    sourcesListHtml(sources),
  ].join('');
}

const STYLE_CSS = `:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font-family: Noto Sans, system-ui, sans-serif; color: #0f172a; background: #f8fafc; line-height: 1.55; }
.va-eng { max-width: 1000px; margin: 0 auto; padding: 32px 24px 64px; }
.va-eng h1 { margin: 0 0 4px; font-size: 28px; line-height: 1.2; }
.va-meta, .va-verdict-aside, .va-counts, .va-note, .va-confidence, .va-finding-id { margin: 0 0 6px; font-size: 13px; color: #64748b; }
.va-finding-id code, .va-ev-place, .va-evidence code, .va-sources-table code { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 12px; color: #475569; }
.va-verdict { margin: 8px 0 2px; font-size: 16px; font-weight: 600; color: #0f172a; }
.va-bar { display: flex; height: 10px; margin: 12px 0 4px; border-radius: 5px; overflow: hidden; background: #e2e8f0; }
.va-seg-critical { background: #b91c1c; }
.va-seg-high { background: #c2410c; }
.va-seg-medium { background: #a16207; }
.va-seg-low { background: #0e7490; }
.va-seg-info { background: #64748b; }
.va-subtitle { margin: 20px 0 8px; font-size: 15px; }
.va-top-list { margin: 0; padding-left: 20px; }
.va-top-list li { margin-bottom: 6px; font-size: 14px; }
.va-top-evidence { color: #64748b; font-size: 13px; }
.va-chip { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #ffffff; background: #475569; }
.va-chip.va-severity-critical { background: #b91c1c; }
.va-chip.va-severity-high { background: #c2410c; }
.va-chip.va-severity-medium { background: #a16207; }
.va-chip.va-severity-low { background: #0e7490; }
.va-chip.va-severity-info { background: #64748b; }
.va-status-chip { background: #cbd5e1; color: #0f172a; }
.va-category-chip { background: #e2e8f0; color: #0f172a; }
.va-ev-kind { background: #e2e8f0; color: #0f172a; }
.va-tabs { display: flex; flex-wrap: wrap; gap: 4px; margin: 24px 0 0; padding: 0; border-bottom: 2px solid #cbd5e1; }
.va-tabs [role="tab"] { padding: 8px 14px; min-width: 24px; min-height: 24px; border: 1px solid #cbd5e1; border-bottom: none; border-radius: 8px 8px 0 0; background: #f1f5f9; font: inherit; font-size: 14px; font-weight: 600; color: #475569; cursor: pointer; }
.va-tabs [role="tab"]:hover { background: #e2e8f0; }
.va-tabs [role="tab"][aria-selected="true"] { background: #ffffff; color: #0f172a; border-color: #94a3b8; border-bottom: 2px solid #ffffff; margin-bottom: -2px; }
.va-tabs [role="tab"]:focus-visible { outline: 2px solid #1d4ed8; outline-offset: -2px; }
.va-panel { padding: 20px 4px 8px; }
.va-panel-title { margin: 0 0 10px; font-size: 20px; }
.va-filters { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; padding: 14px; margin-bottom: 14px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }
.va-filter { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 600; color: #475569; }
.va-filter select, .va-filter input { padding: 6px 8px; min-height: 24px; border: 1px solid #cbd5e1; border-radius: 6px; background: #ffffff; font: inherit; font-weight: 400; color: #0f172a; }
.va-filter-search { flex: 1 1 200px; }
.va-filter-search input { width: 100%; }
.va-result-count { margin: 0 0 12px; font-size: 13px; color: #475569; }
.va-finding { margin-bottom: 14px; padding: 14px 18px; background: #ffffff; border: 1px solid #e2e8f0; border-left-width: 4px; border-radius: 8px; }
.va-finding[data-severity="critical"] { border-left-color: #b91c1c; }
.va-finding[data-severity="high"] { border-left-color: #c2410c; }
.va-finding[data-severity="medium"] { border-left-color: #a16207; }
.va-finding[data-severity="low"] { border-left-color: #0e7490; }
.va-finding[data-severity="info"] { border-left-color: #64748b; }
.va-finding-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 6px; }
.va-finding h3 { margin: 0 0 4px; font-size: 16px; }
.va-finding-summary { margin: 0 0 8px; font-size: 14px; color: #334155; }
.va-toggle { padding: 4px 12px; min-width: 24px; min-height: 24px; border: 1px solid #cbd5e1; border-radius: 6px; background: #ffffff; font: inherit; font-size: 13px; font-weight: 600; color: #1d4ed8; cursor: pointer; }
.va-toggle:hover { background: #f1f5f9; }
.va-toggle:focus-visible, .va-tabs [role="tab"]:focus-visible, .va-filter select:focus-visible, .va-filter input:focus-visible { outline: 2px solid #1d4ed8; outline-offset: 1px; }
.va-details { margin-top: 10px; padding-top: 8px; border-top: 1px solid #e2e8f0; }
.va-details h4 { margin: 12px 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; }
.va-details p { margin: 0 0 8px; font-size: 14px; color: #334155; }
.va-steps { margin: 0 0 8px; padding-left: 20px; font-size: 14px; color: #334155; }
.va-effort { font-size: 13px; color: #64748b; }
.va-evidence { margin: 0; padding-left: 18px; }
.va-evidence li { margin-bottom: 6px; font-size: 13px; }
.va-evidence code { background: #f1f5f9; padding: 1px 5px; border-radius: 4px; overflow-wrap: anywhere; }
.va-cite-link { color: #1d4ed8; text-decoration: underline; overflow-wrap: anywhere; }
.va-ev-place { margin-left: 8px; }
.va-ev-detail { display: block; margin: 2px 0 0; color: #475569; }
.va-references { margin: 0; padding-left: 18px; font-size: 13px; }
.va-references code { background: #f1f5f9; padding: 1px 5px; border-radius: 4px; }
.va-tags { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 0; padding: 0; list-style: none; }
.va-tags li { padding: 1px 8px; border-radius: 999px; background: #f1f5f9; font-size: 12px; color: #475569; }
.va-table { width: 100%; margin: 12px 0; border-collapse: collapse; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 14px; }
.va-table th { text-align: left; padding: 8px 12px; background: #f1f5f9; border-bottom: 1px solid #e2e8f0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; }
.va-table td { padding: 8px 12px; border-bottom: 1px solid #f1f5f9; vertical-align: top; overflow-wrap: anywhere; }
.va-method-section h3 { margin: 16px 0 6px; font-size: 15px; }
.va-method-section p { margin: 0 0 8px; font-size: 14px; color: #334155; }
.va-limitations { margin: 0; padding-left: 20px; font-size: 14px; color: #334155; }
.va-empty { margin: 12px 0; font-size: 14px; color: #64748b; }
@media print {
  .va-tabs { display: none; }
  .va-panel[hidden] { display: block; }
  .va-filters, .va-toggle { display: none; }
  .va-details[hidden] { display: block; }
}
@media (max-width: 640px) { .va-eng { padding: 20px 14px 48px; } .va-eng h1 { font-size: 22px; } }`;

const RUNTIME_JS = `(function () {
  'use strict';
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.va-tabs [role="tab"]'));
  function activate(selectedTab, moveFocus) {
    tabs.forEach(function (tab) {
      var selected = tab === selectedTab;
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.tabIndex = selected ? 0 : -1;
      var panel = document.getElementById(tab.getAttribute('aria-controls'));
      if (panel !== null) {
        panel.hidden = !selected;
      }
    });
    if (moveFocus) {
      selectedTab.focus();
    }
  }
  tabs.forEach(function (tab, index) {
    tab.addEventListener('click', function () {
      activate(tab, false);
    });
    tab.addEventListener('keydown', function (event) {
      var target = null;
      if (event.key === 'ArrowRight') {
        target = tabs[(index + 1) % tabs.length];
      } else if (event.key === 'ArrowLeft') {
        target = tabs[(index - 1 + tabs.length) % tabs.length];
      } else if (event.key === 'Home') {
        target = tabs[0];
      } else if (event.key === 'End') {
        target = tabs[tabs.length - 1];
      }
      if (target !== null) {
        event.preventDefault();
        activate(target, true);
      }
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('.va-toggle'), function (button) {
    button.addEventListener('click', function () {
      var expanded = button.getAttribute('aria-expanded') === 'true';
      var region = document.getElementById(button.getAttribute('aria-controls'));
      button.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      if (region !== null) {
        region.hidden = expanded;
      }
    });
  });
  var rows = Array.prototype.slice.call(document.querySelectorAll('article.va-finding'));
  var countRegion = document.querySelector('.va-result-count');
  var searchInput = document.querySelector('.va-filter-search input');
  var filters = { severity: 'all', status: 'all', confidence: 'all', category: 'all', query: '' };
  function applyFilters() {
    var visible = 0;
    var query = filters.query.trim().toLowerCase();
    rows.forEach(function (row) {
      var matches = (filters.severity === 'all' || row.getAttribute('data-severity') === filters.severity)
        && (filters.status === 'all' || row.getAttribute('data-status') === filters.status)
        && (filters.confidence === 'all' || row.getAttribute('data-confidence') === filters.confidence)
        && (filters.category === 'all' || row.getAttribute('data-category') === filters.category)
        && (query === '' || row.getAttribute('data-search').indexOf(query) !== -1);
      row.hidden = !matches;
      if (matches) {
        visible += 1;
      }
    });
    if (countRegion !== null) {
      countRegion.textContent = visible + ' of ' + rows.length + ' findings shown.';
    }
  }
  Array.prototype.forEach.call(document.querySelectorAll('select[data-filter]'), function (select) {
    select.addEventListener('change', function () {
      filters[select.getAttribute('data-filter')] = select.value;
      applyFilters();
    });
  });
  if (searchInput !== null) {
    searchInput.addEventListener('input', function () {
      filters.query = searchInput.value;
      applyFilters();
    });
  }
  applyFilters();
})();`;

function collectSources<T extends EngEnvelope>(
  profile: EngineeringReportProfile<T>,
  payload: T,
): EngSource[] {
  const collected = [
    ...(profile.view.sources?.(payload) ?? []),
    ...profile
      .findings(payload)
      .map((finding) => finding.source)
      .filter((source): source is EngSource => source !== undefined),
  ];
  const seen = new Set<string>();
  const unique: EngSource[] = [];
  for (const source of collected) {
    const key = [
      source.tool,
      source.version,
      source.command ?? '',
      source.output_artifact?.path ?? '',
    ].join('\u0000');
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(source);
    }
  }
  return unique;
}

function serializeEngDocument<T extends EngEnvelope>(
  profile: EngineeringReportProfile<T>,
  payload: unknown,
  context: RenderContext,
): string {
  const parsed = profile.parse(payload);
  const findings = sortedFindings(profile.findings(parsed));
  const subject = parsed.subject;
  const metaParts = [
    profile.kindLabel,
    `subject ${subject.commit.slice(0, 7)}`,
    ...(subject.scope === undefined ? [] : [subject.scope]),
    ...(subject.projects === undefined || subject.projects.length === 0
      ? []
      : [`projects ${subject.projects.join(', ')}`]),
  ];
  const tabs = [
    tabButton('overview', 'Overview', true),
    tabButton('findings', `Findings (${findings.length})`, false),
    tabButton('domain', profile.view.tabLabel, false),
    tabButton('method', 'Method and evidence', false),
    tabButton('sources', 'Sources', false),
  ].join('');
  const panels = [
    panel('overview', false, overviewPanelHtml(profile, parsed, findings)),
    panel('findings', true, findingsPanelHtml(findings)),
    panel('domain', true, profile.view.render(parsed)),
    panel('method', true, methodPanelHtml(parsed)),
    panel('sources', true, sourcesPanelHtml(collectSources(profile, parsed))),
  ].join('');
  const body = [
    '<main class="va-eng">',
    `<h1>${escapeHtmlText(context.artifactTitle)}</h1>`,
    `<p class="va-meta">${metaParts.map((part) => escapeHtmlText(part)).join(' · ')}</p>`,
    `<div class="va-tabs" role="tablist" aria-label="Report sections">${tabs}</div>`,
    panels,
    '</main>',
  ].join('');
  const metadata = embeddedMetadataOf(context);
  return renderStandaloneHtml({
    title: context.artifactTitle,
    metadata,
    payload: parsed,
    styles: STYLE_CSS,
    runtimeScript: RUNTIME_JS,
    bodyHtml: body,
    lang: parsed.lang,
  });
}

export function createEngineeringReportRenderer<T extends EngEnvelope>(
  profile: EngineeringReportProfile<T>,
): Renderer {
  return {
    typeId: profile.typeId,
    formatId: 'html',
    render(payload: unknown, context: RenderContext): Promise<RenderedOutput> {
      try {
        const document = serializeEngDocument(profile, payload, context);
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
          `${profile.typeId} render failed: ${errorMessage(error)}`,
        );
      }
    },
  };
}
