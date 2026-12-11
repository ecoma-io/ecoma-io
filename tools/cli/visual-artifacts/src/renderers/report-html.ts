import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import { embeddedMetadataOf } from '../domain/metadata';
import type { ReportPayload } from '../domain/types/report';
import { parseReportPayload } from '../domain/types/report';
import { renderStandaloneHtml } from './html-document';
import type { RenderContext, RenderedOutput, Renderer } from '../domain/types';

const STYLE_CSS = `:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font-family: Noto Sans, system-ui, sans-serif; color: #0f172a; background: #f8fafc; line-height: 1.55; }
.va-report { max-width: 960px; margin: 0 auto; padding: 32px 24px 64px; }
.va-report h1 { margin: 0 0 8px; font-size: 30px; line-height: 1.2; }
.va-summary { margin: 0 0 8px; font-size: 16px; color: #334155; }
.va-scope { margin: 0 0 8px; font-size: 14px; color: #475569; }
.va-stats { margin: 0 0 24px; font-size: 13px; color: #64748b; }
.va-filters { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; padding: 16px; margin-bottom: 16px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }
.va-filter { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-weight: 600; color: #475569; }
.va-filter select, .va-filter input { padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 6px; background: #ffffff; font: inherit; font-weight: 400; color: #0f172a; }
.va-filter-search { flex: 1 1 200px; }
.va-filter-search input { width: 100%; }
.va-result-count { margin: 0 0 12px; font-size: 13px; color: #475569; }
.va-section-title { margin: 32px 0 12px; font-size: 20px; }
.va-finding { margin-bottom: 16px; padding: 16px 20px; background: #ffffff; border: 1px solid #e2e8f0; border-left-width: 4px; border-radius: 8px; }
.va-finding[data-severity="critical"] { border-left-color: #b91c1c; }
.va-finding[data-severity="high"] { border-left-color: #c2410c; }
.va-finding[data-severity="medium"] { border-left-color: #a16207; }
.va-finding[data-severity="low"] { border-left-color: #0e7490; }
.va-finding[data-severity="info"] { border-left-color: #475569; }
.va-finding-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 6px; }
.va-finding h3 { margin: 0 0 4px; font-size: 17px; }
.va-badge { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #ffffff; }
.va-severity-critical { background: #b91c1c; }
.va-severity-high { background: #c2410c; }
.va-severity-medium { background: #a16207; }
.va-severity-low { background: #0e7490; }
.va-severity-info { background: #475569; }
.va-status { background: #e2e8f0; color: #0f172a; }
.va-confidence { font-size: 12px; color: #64748b; }
.va-finding-id { margin: 0 0 8px; font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 12px; color: #64748b; }
.va-finding p { margin: 0 0 8px; }
.va-finding h4 { margin: 12px 0 4px; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; }
.va-evidence { margin: 0; padding-left: 18px; }
.va-evidence li { margin-bottom: 6px; font-size: 14px; }
.va-evidence code { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 13px; background: #f1f5f9; padding: 1px 5px; border-radius: 4px; overflow-wrap: anywhere; }
.va-evidence-place { margin-left: 8px; font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 12px; color: #64748b; }
.va-evidence-detail { margin: 2px 0 0; font-size: 13px; color: #475569; }
.va-cite-link { color: #1d4ed8; text-decoration: underline; overflow-wrap: anywhere; }
.va-tags { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 0; padding: 0; list-style: none; }
.va-tags li { padding: 1px 8px; border-radius: 999px; background: #f1f5f9; font-size: 12px; color: #475569; }
.va-empty { margin: 16px 0; font-size: 14px; color: #64748b; }
.va-context { margin-top: 40px; }
.va-context h3 { margin: 20px 0 6px; font-size: 16px; }
.va-context p { margin: 0 0 10px; font-size: 15px; color: #334155; }
@media (max-width: 640px) { .va-report { padding: 20px 14px 48px; } .va-report h1 { font-size: 24px; } }`;

const RUNTIME_JS = `(function () {
  'use strict';
  var payloadElement = document.getElementById('va-payload');
  var rootElement = document.getElementById('va-root');
  if (payloadElement === null || rootElement === null) {
    return;
  }
  var data = JSON.parse(payloadElement.textContent);
  var findings = data.findings;
  var sections = data.sections === undefined ? [] : data.sections;
  var main = document.createElement('main');
  main.className = 'va-report';
  var title = document.createElement('h1');
  title.textContent = data.title;
  main.appendChild(title);
  var summary = document.createElement('p');
  summary.className = 'va-summary';
  summary.textContent = data.summary;
  main.appendChild(summary);
  if (data.scope !== undefined) {
    var scope = document.createElement('p');
    scope.className = 'va-scope';
    scope.textContent = 'Scope: ' + data.scope;
    main.appendChild(scope);
  }
  var confirmed = findings.filter(function (finding) { return finding.status === 'confirmed'; }).length;
  var stats = document.createElement('p');
  stats.className = 'va-stats';
  stats.textContent = findings.length + (findings.length === 1 ? ' finding, ' : ' findings, ') + confirmed + ' confirmed.';
  main.appendChild(stats);
  var filterBar = document.createElement('div');
  filterBar.className = 'va-filters';
  function addSelect(labelText, values, allLabel, onChange) {
    var wrapper = document.createElement('label');
    wrapper.className = 'va-filter';
    var label = document.createElement('span');
    label.textContent = labelText;
    var select = document.createElement('select');
    var allOption = document.createElement('option');
    allOption.value = 'all';
    allOption.textContent = allLabel;
    select.appendChild(allOption);
    values.forEach(function (value) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
    });
    select.addEventListener('change', function () {
      onChange(select.value);
    });
    wrapper.appendChild(label);
    wrapper.appendChild(select);
    filterBar.appendChild(wrapper);
  }
  function presentValues(field, order) {
    return order.filter(function (value) {
      return findings.some(function (finding) { return finding[field] === value; });
    });
  }
  var filters = { severity: 'all', status: 'all', confidence: 'all', query: '' };
  addSelect('Severity', presentValues('severity', ['critical', 'high', 'medium', 'low', 'info']), 'All severities', function (value) { filters.severity = value; applyFilters(); });
  addSelect('Status', presentValues('status', ['confirmed', 'disputed', 'open', 'resolved']), 'All statuses', function (value) { filters.status = value; applyFilters(); });
  addSelect('Confidence', presentValues('confidence', ['high', 'medium', 'low']), 'All confidence levels', function (value) { filters.confidence = value; applyFilters(); });
  var searchWrapper = document.createElement('label');
  searchWrapper.className = 'va-filter va-filter-search';
  var searchLabel = document.createElement('span');
  searchLabel.textContent = 'Search';
  var searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.placeholder = 'Search findings';
  searchInput.addEventListener('input', function () {
    filters.query = searchInput.value;
    applyFilters();
  });
  searchWrapper.appendChild(searchLabel);
  searchWrapper.appendChild(searchInput);
  filterBar.appendChild(searchWrapper);
  main.appendChild(filterBar);
  var resultCount = document.createElement('p');
  resultCount.className = 'va-result-count';
  resultCount.setAttribute('role', 'status');
  resultCount.setAttribute('aria-live', 'polite');
  main.appendChild(resultCount);
  var findingsSection = document.createElement('section');
  findingsSection.setAttribute('aria-labelledby', 'va-findings-title');
  var findingsTitle = document.createElement('h2');
  findingsTitle.id = 'va-findings-title';
  findingsTitle.className = 'va-section-title';
  findingsTitle.textContent = 'Findings';
  findingsSection.appendChild(findingsTitle);
  main.appendChild(findingsSection);
  var cards = [];
  findings.forEach(function (finding) {
    var article = document.createElement('article');
    article.className = 'va-finding';
    article.setAttribute('data-severity', finding.severity);
    var head = document.createElement('div');
    head.className = 'va-finding-head';
    var severity = document.createElement('span');
    severity.className = 'va-badge va-severity-' + finding.severity;
    severity.textContent = finding.severity;
    var status = document.createElement('span');
    status.className = 'va-badge va-status';
    status.textContent = finding.status;
    var confidence = document.createElement('span');
    confidence.className = 'va-confidence';
    confidence.textContent = 'confidence: ' + finding.confidence;
    head.appendChild(severity);
    head.appendChild(status);
    head.appendChild(confidence);
    article.appendChild(head);
    var heading = document.createElement('h3');
    heading.textContent = finding.title;
    article.appendChild(heading);
    var idLine = document.createElement('p');
    idLine.className = 'va-finding-id';
    idLine.textContent = finding.id;
    article.appendChild(idLine);
    var findingSummary = document.createElement('p');
    findingSummary.textContent = finding.summary;
    article.appendChild(findingSummary);
    if (finding.impact !== undefined) {
      var impactTitle = document.createElement('h4');
      impactTitle.textContent = 'Impact';
      var impact = document.createElement('p');
      impact.textContent = finding.impact;
      article.appendChild(impactTitle);
      article.appendChild(impact);
    }
    var evidenceTitle = document.createElement('h4');
    evidenceTitle.textContent = 'Evidence';
    article.appendChild(evidenceTitle);
    var evidenceList = document.createElement('ul');
    evidenceList.className = 'va-evidence';
    finding.evidence.forEach(function (evidence) {
      var item = document.createElement('li');
      var isHttpRef = /^https?:\\/\\/\\S+$/i.test(evidence.ref);
      var ref = document.createElement('code');
      if (isHttpRef) {
        var anchor = document.createElement('a');
        anchor.className = 'va-cite-link';
        anchor.href = evidence.ref;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = evidence.ref;
        ref.appendChild(anchor);
      } else {
        ref.textContent = evidence.ref;
      }
      item.appendChild(ref);
      if (evidence.path !== undefined || evidence.symbol !== undefined) {
        var place = document.createElement('span');
        place.className = 'va-evidence-place';
        place.textContent = (evidence.path === undefined ? '' : evidence.path + (evidence.line === undefined ? '' : ':' + evidence.line)) + (evidence.symbol === undefined ? '' : '#' + evidence.symbol);
        item.appendChild(place);
      }
      if (evidence.detail !== undefined) {
        var detail = document.createElement('p');
        detail.className = 'va-evidence-detail';
        detail.textContent = evidence.detail;
        item.appendChild(detail);
      }
      evidenceList.appendChild(item);
    });
    article.appendChild(evidenceList);
    if (finding.resolution !== undefined) {
      var resolutionTitle = document.createElement('h4');
      resolutionTitle.textContent = 'Resolution';
      var resolution = document.createElement('p');
      resolution.textContent = finding.resolution;
      article.appendChild(resolutionTitle);
      article.appendChild(resolution);
    }
    if (finding.tags !== undefined && finding.tags.length > 0) {
      var tags = document.createElement('ul');
      tags.className = 'va-tags';
      tags.setAttribute('aria-label', 'Tags');
      finding.tags.forEach(function (tag) {
        var tagItem = document.createElement('li');
        tagItem.textContent = tag;
        tags.appendChild(tagItem);
      });
      article.appendChild(tags);
    }
    findingsSection.appendChild(article);
    cards.push({ finding: finding, element: article });
  });
  var emptyState = document.createElement('p');
  emptyState.className = 'va-empty';
  emptyState.textContent = 'No findings match the current filters.';
  emptyState.hidden = true;
  findingsSection.appendChild(emptyState);
  if (sections.length > 0) {
    var context = document.createElement('section');
    context.className = 'va-context';
    context.setAttribute('aria-label', 'Context');
    var contextTitle = document.createElement('h2');
    contextTitle.className = 'va-section-title';
    contextTitle.textContent = 'Context';
    context.appendChild(contextTitle);
    sections.forEach(function (section) {
      var block = document.createElement('section');
      var blockTitle = document.createElement('h3');
      blockTitle.textContent = section.title;
      block.appendChild(blockTitle);
      section.paragraphs.forEach(function (paragraph) {
        var text = document.createElement('p');
        text.textContent = paragraph;
        block.appendChild(text);
      });
      context.appendChild(block);
    });
    main.appendChild(context);
  }
  function matchesQuery(finding) {
    var query = filters.query.trim().toLowerCase();
    if (query === '') {
      return true;
    }
    var haystack = [finding.id, finding.title, finding.summary];
    if (finding.tags !== undefined) {
      haystack = haystack.concat(finding.tags);
    }
    if (finding.impact !== undefined) {
      haystack.push(finding.impact);
    }
    return haystack.join(' ').toLowerCase().indexOf(query) !== -1;
  }
  function applyFilters() {
    var visibleCount = 0;
    cards.forEach(function (card) {
      var finding = card.finding;
      var visible = matchesQuery(finding) && (filters.severity === 'all' || finding.severity === filters.severity) && (filters.status === 'all' || finding.status === filters.status) && (filters.confidence === 'all' || finding.confidence === filters.confidence);
      card.element.hidden = !visible;
      if (visible) {
        visibleCount += 1;
      }
    });
    emptyState.hidden = visibleCount > 0;
    resultCount.textContent = visibleCount + ' of ' + findings.length + ' findings shown.';
  }
  applyFilters();
  rootElement.appendChild(main);
})();`;

function serializeReportDocument(
  payload: ReportPayload,
  context: RenderContext,
): string {
  const metadata = embeddedMetadataOf(context);
  return renderStandaloneHtml({
    title: context.artifactTitle,
    metadata,
    payload,
    styles: STYLE_CSS,
    runtimeScript: RUNTIME_JS,
    lang: payload.lang,
  });
}

export const reportHtmlRenderer: Renderer = {
  typeId: 'report',
  formatId: 'html',
  render(payload: unknown, context: RenderContext): Promise<RenderedOutput> {
    try {
      const report = parseReportPayload(payload);
      const document = serializeReportDocument(report, context);
      return Promise.resolve({
        formatId: 'html',
        bytes: new TextEncoder().encode(document),
        sidecarPatch: {},
      });
    } catch (error) {
      if (error instanceof ArtifactError) {
        throw error;
      }
      throw new ArtifactError(`report render failed: ${errorMessage(error)}`);
    }
  },
};
