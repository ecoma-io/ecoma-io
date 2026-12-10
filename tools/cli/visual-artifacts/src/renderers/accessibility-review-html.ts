import { errorMessage } from '@workspace/process';

import { BEHAVIOR_KIT_JS, UI_CHROME_CSS } from '../domain/behavior-kit';
import { ArtifactError } from '../domain/errors';
import { escapeHtmlAttr, escapeHtmlText } from '../domain/html';
import { GENERATOR_NAME } from '../domain/versions';
import {
  parseAccessibilityReviewPayload,
  wcagCriterion,
  wcagCriterionIds,
  type A11yFinding,
  type A11ySemantics,
  type A11yVerification,
  type AccessibilityReviewPayload,
} from '../domain/types/accessibility-review';
import type { EvidenceRef } from '../domain/types/report';
import type {
  EmbeddedMetadata,
  RenderContext,
  RenderedOutput,
  Renderer,
} from '../domain/types';
import { renderStandaloneHtml } from './html-document';

function criterionChip(id: string): string {
  const registered = wcagCriterion(id);
  const level =
    registered === undefined
      ? ''
      : `<span class="va-chip va-chip-level">${escapeHtmlText(registered.level)}</span>`;
  const title =
    registered === undefined ? '' : escapeHtmlText(registered.title);
  return `<li>${level} <span class="va-chip">${escapeHtmlText(id)}</span> ${title}</li>`;
}

function evidenceItem(evidence: EvidenceRef): string {
  const parts: string[] = [
    `<span class="va-chip">${escapeHtmlText(evidence.kind)}</span>`,
  ];
  if (evidence.path !== undefined) {
    parts.push(`<code>${escapeHtmlText(evidence.path)}</code>`);
    if (evidence.line !== undefined) {
      parts.push(`line ${evidence.line}`);
    }
  } else {
    parts.push(`<code>${escapeHtmlText(evidence.ref)}</code>`);
  }
  if (evidence.detail !== undefined) {
    parts.push(escapeHtmlText(evidence.detail));
  }
  return `<li>${parts.join(' · ')}</li>`;
}

function evidenceList(evidence: readonly EvidenceRef[]): string {
  return `<ul class="va-annotations">${evidence.map(evidenceItem).join('')}</ul>`;
}

function verificationCard(entry: A11yVerification): string {
  const resultClass = entry.result === 'pass' ? 'va-pass' : 'va-fail';
  return [
    `<li class="va-card" data-va-item data-va-aspect="${escapeHtmlAttr(entry.aspect)}">`,
    `<h3 class="va-h3">${escapeHtmlText(entry.aspect)} · <span class="${resultClass}">${escapeHtmlText(entry.result)}</span></h3>`,
    `<p class="va-muted"><code>${escapeHtmlText(entry.id)}</code></p>`,
    `<p class="va-muted">${escapeHtmlText(entry.method)}</p>`,
    evidenceList(entry.evidence),
    '</li>',
  ].join('\n');
}

function semanticsCard(entry: A11ySemantics): string {
  const source =
    entry.source.lineRange === undefined
      ? `<code>${escapeHtmlText(entry.source.path)}</code>`
      : `<code>${escapeHtmlText(entry.source.path)}</code> lines ${entry.source.lineRange[0]}-${entry.source.lineRange[1]}`;
  return [
    '<li class="va-card">',
    `<h3 class="va-h3">${escapeHtmlText(entry.part)}</h3>`,
    `<p class="va-muted"><code>${escapeHtmlText(entry.id)}</code></p>`,
    `<p>${escapeHtmlText(entry.claim)}</p>`,
    `<p class="va-muted">verified tokens: ${entry.expect
      .map((token) => `<span class="va-chip">${escapeHtmlText(token)}</span>`)
      .join(' ')}</p>`,
    `<p class="va-muted">source: ${source}</p>`,
    '</li>',
  ].join('\n');
}

function findingCard(finding: A11yFinding): string {
  const criteria = finding.criteria
    .map((id) => `<span class="va-chip">${escapeHtmlText(id)}</span>`)
    .join(' ');
  return [
    `<li class="va-card" data-va-item data-va-aspect="finding">`,
    `<h3 class="va-h3">${escapeHtmlText(finding.title)}</h3>`,
    `<p><span class="va-severity va-severity-${escapeHtmlAttr(finding.severity)}">${escapeHtmlText(finding.severity)}</span> · ${escapeHtmlText(finding.status)} · criteria ${criteria}</p>`,
    `<p>${escapeHtmlText(finding.summary)}</p>`,
    finding.resolution === undefined
      ? ''
      : `<p class="va-muted">resolution: ${escapeHtmlText(finding.resolution)}</p>`,
    evidenceList(finding.evidence),
    '</li>',
  ].join('\n');
}

function serializeBodyHtml(payload: AccessibilityReviewPayload): string {
  const criteria = payload.criteria.map(criterionChip).join('');
  const verification = payload.verification.map(verificationCard).join('\n');
  const semantics =
    payload.semantics.length === 0
      ? '<p class="va-muted">No semantics claims recorded.</p>'
      : `<ul class="va-grid">${payload.semantics.map(semanticsCard).join('\n')}</ul>`;
  const findings =
    payload.findings.length === 0
      ? '<p class="va-muted">No findings are recorded in this review.</p>'
      : `<ul class="va-grid">${payload.findings.map(findingCard).join('\n')}</ul>`;
  const criteriaScope = `<p class="va-muted">claimed ${payload.criteria.length} of ${wcagCriterionIds().length} WCAG 2.2 A+AA criteria; unclaimed criteria are not assessed</p>`;
  return [
    '<main class="va-page">',
    `<h1 class="va-h1">${escapeHtmlText(payload.title)}</h1>`,
    `<p class="va-source">subject: ${escapeHtmlText(payload.subject)}</p>`,
    `<p class="va-lede">${escapeHtmlText(payload.summary)}</p>`,
    '<div class="va-toolbar">',
    '<div class="va-toolbar-group">',
    '<button type="button" class="va-button" data-va-action="theme" aria-pressed="false">Toggle dark theme</button>',
    '</div>',
    '<div class="va-toolbar-group">',
    '<label for="va-aspect-filter">Aspect</label>',
    '<select id="va-aspect-filter" data-va-filter="aspect">',
    '<option value="all">All</option>',
    '<option value="focus">Focus</option>',
    '<option value="keyboard">Keyboard</option>',
    '<option value="contrast">Contrast</option>',
    '<option value="finding">Findings</option>',
    '</select>',
    '<label for="va-search">Search</label>',
    '<input id="va-search" type="search" data-va-search placeholder="criterion, token or path" />',
    '<span class="va-muted" data-va-count></span>',
    '</div>',
    '</div>',
    '<h2 class="va-h2">Claimed criteria (WCAG 2.2 A+AA)</h2>',
    criteriaScope,
    `<ul class="va-annotations">${criteria}</ul>`,
    '<h2 class="va-h2">Verification</h2>',
    `<ul class="va-grid">${verification}</ul>`,
    '<h2 class="va-h2">Semantics backing</h2>',
    semantics,
    '<h2 class="va-h2">Findings</h2>',
    findings,
    '</main>',
  ].join('\n');
}

export const accessibilityReviewHtmlRenderer: Renderer = {
  typeId: 'accessibility-review',
  formatId: 'html',
  render(payload: unknown, context: RenderContext): Promise<RenderedOutput> {
    try {
      const parsed = parseAccessibilityReviewPayload(payload);
      const metadata: EmbeddedMetadata = {
        schema_version: context.schemaVersion,
        artifact_type: context.artifactType,
        generator: GENERATOR_NAME,
        generator_version: context.generatorVersion,
        payload_schema_version: context.payloadSchemaVersion,
      };
      const document = renderStandaloneHtml({
        title: context.artifactTitle,
        metadata,
        payload: parsed,
        styles: UI_CHROME_CSS,
        runtimeScript: BEHAVIOR_KIT_JS,
        bodyHtml: serializeBodyHtml(parsed),
      });
      return Promise.resolve({
        formatId: 'html',
        bytes: new TextEncoder().encode(document),
        sidecarPatch: {},
      });
    } catch (error) {
      if (error instanceof ArtifactError) {
        throw error;
      }
      return Promise.reject(
        new ArtifactError(
          `accessibility-review render failed: ${errorMessage(error)}`,
        ),
      );
    }
  },
};
