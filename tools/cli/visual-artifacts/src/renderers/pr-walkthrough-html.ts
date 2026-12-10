import { errorMessage } from '@workspace/process';

import { ArtifactError } from '../domain/errors';
import { GENERATOR_NAME } from '../domain/versions';
import type {
  EmbeddedMetadata,
  RenderContext,
  RenderedOutput,
  Renderer,
} from '../domain/types';
import {
  parsePrWalkthroughPayload,
  type PrWalkthroughPayload,
} from '../domain/types/pr-walkthrough';
import { renderStandaloneHtml } from './html-document';
import { RUNTIME_LIBRARY_JS } from './html-runtime';

const STYLE_CSS = `:root {
  color-scheme: light dark;
  --va-bg: #f6f7f9;
  --va-surface: #ffffff;
  --va-fg: #14202e;
  --va-muted: #445264;
  --va-faint: #5b6b7f;
  --va-border: #dbe1e8;
  --va-code-bg: #eef1f5;
  --va-accent: #1d4ed8;
  --va-accent-fg: #ffffff;
  --va-pass: #166534;
  --va-fail: #b91c1c;
  --va-add-bg: #eaf7ef;
  --va-del-bg: #fbecec;
  --va-warn-bg: #fff4dc;
  --va-warn-fg: #7a4c07;
  --va-radius: 8px;
}
@media (prefers-color-scheme: dark) {
  :root {
    --va-bg: #0c131d;
    --va-surface: #131c29;
    --va-fg: #e4e9ef;
    --va-muted: #a6b2c1;
    --va-faint: #8e9cae;
    --va-border: #273344;
    --va-code-bg: #1b2634;
    --va-accent: #93c5fd;
    --va-accent-fg: #0f172a;
    --va-pass: #4ade80;
    --va-fail: #f87171;
    --va-add-bg: #10251a;
    --va-del-bg: #2a1717;
    --va-warn-bg: #2a2210;
    --va-warn-fg: #f4c96b;
  }
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; background: var(--va-bg); color: var(--va-fg); font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; line-height: 1.55; font-size: 16px; }
h1, h2, h3, h4 { line-height: 1.25; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.86em; overflow-wrap: anywhere; }
:focus-visible { outline: 2px solid var(--va-accent); outline-offset: 2px; }
.va-skip { position: absolute; left: 12px; top: -48px; z-index: 60; padding: 8px 14px; border: 1px solid var(--va-border); border-radius: var(--va-radius); background: var(--va-surface); color: var(--va-fg); font: inherit; cursor: pointer; }
.va-skip:focus-visible { top: 12px; }
.va-walk { max-width: 1080px; margin: 0 auto; padding: 40px 24px 80px; }
.va-header { border-bottom: 1px solid var(--va-border); padding-bottom: 24px; margin-bottom: 20px; }
.va-title { margin: 0 0 12px; font-size: 32px; letter-spacing: -0.01em; }
.va-range { margin: 10px 0 16px; font-size: 13px; color: var(--va-muted); }
.va-chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.va-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 9px; border-radius: 999px; border: 1px solid var(--va-border); background: var(--va-code-bg); color: var(--va-fg); font-size: 12px; white-space: nowrap; }
.va-chip-sev-critical { background: #b91c1c; border-color: transparent; color: #ffffff; text-transform: uppercase; font-weight: 700; letter-spacing: 0.04em; }
.va-chip-sev-major { background: #c2410c; border-color: transparent; color: #ffffff; text-transform: uppercase; font-weight: 700; letter-spacing: 0.04em; }
.va-chip-sev-minor { background: #0e7490; border-color: transparent; color: #ffffff; text-transform: uppercase; font-weight: 700; letter-spacing: 0.04em; }
.va-chip-sev-info { background: #475569; border-color: transparent; color: #ffffff; text-transform: uppercase; font-weight: 700; letter-spacing: 0.04em; }
.va-chip-bucket-pass { background: #166534; border-color: transparent; color: #ffffff; }
.va-chip-bucket-fail { background: #b91c1c; border-color: transparent; color: #ffffff; }
.va-chip-bucket-pending { background: #a16207; border-color: transparent; color: #ffffff; }
.va-chip-bucket-skipping { background: #475569; border-color: transparent; color: #ffffff; }
.va-chip-bucket-cancel { background: #7c2d12; border-color: transparent; color: #ffffff; }
.va-chip-cmd-pass { border-color: var(--va-pass); color: var(--va-pass); }
.va-chip-cmd-fail { border-color: var(--va-fail); color: var(--va-fail); }
.va-chip-status { background: var(--va-surface); }
.va-chip-phase { background: var(--va-accent); border-color: transparent; color: var(--va-accent-fg); }
.va-chip-step { background: var(--va-accent); border-color: transparent; color: var(--va-accent-fg); }
.va-chip-area { background: var(--va-surface); }
.va-prov { font-size: 11px; }
.va-prov-verified { border-style: solid; border-color: var(--va-muted); }
.va-prov-derived { border-style: dashed; }
.va-prov-authored { border-style: dotted; }
.va-prov-glyph { font-size: 12px; }
.va-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 12px 20px; margin: 16px 0 20px; }
.va-stats dt { font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--va-faint); }
.va-stats dd { margin: 0; font-size: 22px; font-variant-numeric: tabular-nums; }
.va-legend { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--va-muted); margin-top: 18px; }
.va-legend-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.va-legend-title { font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--va-faint); }
.va-toc-list { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; margin: 0 0 20px; padding: 0; }
.va-toc-link { border: 1px solid var(--va-border); background: var(--va-surface); border-radius: 999px; padding: 4px 12px; font: inherit; font-size: 13px; color: var(--va-fg); cursor: pointer; }
.va-toc-link:hover { background: var(--va-code-bg); }
.va-section { margin: 44px 0 0; }
.va-section-title { font-size: 22px; margin: 0 0 14px; }
.va-lead { font-size: 17px; margin: 12px 0 14px; }
.va-muted { color: var(--va-muted); font-size: 13px; }
.va-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--va-faint); }
.va-fact-refs { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 8px 0; }
.va-bullets { margin: 6px 0 10px; padding-left: 20px; }
.va-bullets li { margin-bottom: 4px; }
.va-subblock { margin-top: 22px; }
.va-subblock h3 { font-size: 16px; margin: 0 0 8px; }
.va-subblock h4 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--va-muted); margin: 12px 0 6px; }
.va-controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 8px; }
.va-timeline { list-style: none; margin: 14px 0 0; padding: 0 0 0 24px; border-left: 2px solid var(--va-border); }
.va-timeline-item { position: relative; padding: 0 0 22px 6px; }
.va-timeline-item::before { content: ''; position: absolute; left: -31px; top: 7px; width: 10px; height: 10px; border-radius: 50%; background: var(--va-surface); border: 2px solid var(--va-muted); }
.va-timeline-item.va-narrative::before { border-color: var(--va-accent); }
.va-commit-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; font-size: 12px; color: var(--va-muted); }
.va-commit-date { font-variant-numeric: tabular-nums; }
.va-commit-author { font-weight: 600; color: var(--va-fg); }
.va-commit-subject { margin: 4px 0; font-size: 15px; font-weight: 600; }
.va-commit-body summary { cursor: pointer; font-size: 12px; color: var(--va-muted); }
.va-commit-body p { margin: 6px 0 0; font-size: 13px; white-space: pre-wrap; color: var(--va-muted); }
.va-narrative { background: var(--va-surface); border: 1px solid var(--va-border); border-radius: var(--va-radius); padding: 12px 14px; margin: 10px 0 22px; }
.va-narrative-text { margin: 8px 0; }
.va-quote { margin: 8px 0; padding: 6px 14px; border-left: 3px solid var(--va-accent); color: var(--va-muted); }
.va-quote p { margin: 0; }
.va-toolbar { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: end; margin: 6px 0 12px; }
.va-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.va-field-label { font-weight: 600; color: var(--va-muted); }
.va-field select, .va-field input { padding: 6px 8px; border: 1px solid var(--va-border); border-radius: 6px; background: var(--va-surface); color: var(--va-fg); font: inherit; }
.va-field-grow { flex: 1 1 220px; }
.va-field-grow input { width: 100%; }
.va-checkbox { display: flex; gap: 6px; align-items: center; font-size: 13px; padding-bottom: 7px; }
.va-count { font-size: 13px; color: var(--va-muted); margin: 0 0 12px; }
.va-table { width: 100%; border-collapse: collapse; background: var(--va-surface); border: 1px solid var(--va-border); border-radius: var(--va-radius); overflow: hidden; font-size: 14px; }
.va-table-caption { text-align: left; font-size: 12px; color: var(--va-faint); padding: 8px 12px 0; }
.va-table th, .va-table td { padding: 8px 12px; border-top: 1px solid var(--va-border); text-align: left; vertical-align: top; }
.va-table thead th { background: var(--va-code-bg); font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
.va-table td.va-num, .va-table th.va-num { text-align: right; font-variant-numeric: tabular-nums; }
.va-sort { border: 0; background: none; padding: 0; margin: 0; font: inherit; color: inherit; text-transform: inherit; letter-spacing: inherit; cursor: pointer; }
.va-sort:hover { text-decoration: underline; }
.va-button { border: 1px solid var(--va-border); background: var(--va-surface); color: var(--va-fg); border-radius: 6px; padding: 5px 12px; font: inherit; font-size: 13px; cursor: pointer; }
.va-button:hover { background: var(--va-code-bg); }
.va-finding-list { margin-top: 4px; }
.va-finding { background: var(--va-surface); border: 1px solid var(--va-border); border-left: 4px solid var(--va-border); border-radius: var(--va-radius); padding: 14px 18px; margin: 0 0 14px; }
.va-finding[data-severity="critical"] { border-left-color: #b91c1c; }
.va-finding[data-severity="major"] { border-left-color: #c2410c; }
.va-finding[data-severity="minor"] { border-left-color: #0e7490; }
.va-finding[data-severity="info"] { border-left-color: #64748b; }
.va-finding-title { margin: 8px 0 4px; font-size: 17px; }
.va-finding-detail { margin: 8px 0; }
.va-suggestion h4 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--va-muted); margin: 0 0 4px; }
.va-empty { color: var(--va-muted); font-size: 14px; }
.va-warning { background: var(--va-warn-bg); color: var(--va-warn-fg); border-radius: 6px; padding: 8px 12px; font-size: 13px; }
.va-steps { margin: 8px 0 0; padding: 0; list-style: none; display: grid; gap: 12px; }
.va-step { background: var(--va-surface); border: 1px solid var(--va-border); border-radius: var(--va-radius); padding: 14px 16px; }
.va-step[data-current="true"] { outline: 2px solid var(--va-accent); outline-offset: 2px; }
.va-step-title { margin: 6px 0; font-size: 16px; }
.va-step-text { margin: 6px 0; }
.va-files-table { font-size: 13px; }
.va-diff-row td { background: var(--va-bg); }
.va-diff { margin: 8px 0; }
.va-hunk-header { margin: 10px 0 4px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: var(--va-muted); }
.va-hunk { border: 1px solid var(--va-border); border-radius: 6px; overflow: hidden; margin-bottom: 12px; }
.va-diff-line { display: grid; grid-template-columns: 3.2em 3.2em 1.4em 1fr; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.5; }
.va-diff-line[data-t="add"] { background: var(--va-add-bg); }
.va-diff-line[data-t="del"] { background: var(--va-del-bg); }
.va-line-old, .va-line-new { padding: 0 6px; text-align: right; color: var(--va-faint); font-variant-numeric: tabular-nums; user-select: none; }
.va-line-mark { padding: 0 2px; color: var(--va-muted); user-select: none; }
.va-line-text { padding: 0 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 2; }
.va-command-list { list-style: none; margin: 8px 0; padding: 0; display: grid; gap: 6px; }
.va-command-list li { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; }
.va-footer { margin-top: 56px; padding-top: 20px; border-top: 1px solid var(--va-border); font-size: 13px; }
.va-footer .va-section-title { font-size: 18px; }
.va-drawer-backdrop { position: fixed; inset: 0; background: rgba(11, 18, 32, 0.72); display: flex; justify-content: flex-end; z-index: 50; }
.va-drawer-backdrop[hidden] { display: none; }
.va-drawer { width: min(560px, 100%); height: 100%; overflow: auto; background: var(--va-surface); color: var(--va-fg); padding: 20px 22px; border-left: 1px solid var(--va-border); }
.va-drawer-title { margin: 0 0 10px; font-size: 18px; }
.va-drawer-close { margin-top: 16px; }
.va-evidence { margin: 0; padding-left: 18px; }
.va-evidence li { margin-bottom: 6px; }
.va-evidence-text { overflow-wrap: anywhere; }
@media (max-width: 720px) {
  .va-walk { padding: 24px 14px 56px; }
  .va-title { font-size: 25px; }
  .va-diff-line { grid-template-columns: 2.4em 2.4em 1.2em 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
  * { transition: none !important; animation: none !important; }
}`;

const RUNTIME_JS = [
  `(function () {
  'use strict';
  var payloadElement = document.getElementById('va-payload');
  var rootElement = document.getElementById('va-root');
  if (payloadElement === null || rootElement === null) {
    return;
  }
  var data = JSON.parse(payloadElement.textContent);
  var facts = data.facts;
  var interpretation = data.interpretation;
  var pr = data.pr;
  var budget = data.budget;
${RUNTIME_LIBRARY_JS}
  var main = VA.el('main', 'va-walk');
  main.id = 'va-main';
  main.tabIndex = -1;
  var drawer = VA.createDrawer();
  var sections = [];
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function scrollBehavior() {
    return reducedMotion ? 'auto' : 'smooth';
  }
  function scrollToSection(id) {
    var target = document.getElementById(id);
    if (target !== null) {
      target.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    }
  }
  function shortOid(oid) {
    return oid.slice(0, 12);
  }
  function dayOf(iso) {
    return iso.slice(0, 10);
  }
  function formatBytes(count) {
    if (count < 1024) {
      return count + ' B';
    }
    var kib = Math.round(count / 102.4) / 10;
    if (kib < 1024) {
      return kib + ' KiB';
    }
    return Math.round(count / 104857.6) / 10 + ' MiB';
  }
  function createSection(id, label) {
    var node = VA.section(id, label);
    sections.push({ id: id, label: label });
    main.appendChild(node);
    return node;
  }
  function buildHeader() {
    var header = VA.el('header', 'va-header');
    header.appendChild(VA.el('h1', 'va-title', data.title));
    header.appendChild(VA.chipLine([
      VA.chip(pr.platform === 'github' ? 'GitHub pull request' : 'Local commit range', 'muted'),
      pr.repository !== undefined ? VA.code(pr.repository) : undefined,
      pr.number !== undefined ? VA.chip('#' + pr.number, 'muted') : undefined,
      VA.chip(pr.base_ref + ' into ' + pr.head_ref, 'muted')
    ]));
    var range = VA.el('p', 'va-range', 'base ' + shortOid(pr.base_oid) + ' / head ' + shortOid(pr.head_oid) + ' / merge-base ' + shortOid(pr.merge_base_oid));
    header.appendChild(range);
    var summary = facts.diff_summary;
    var stats = VA.el('dl', 'va-stats');
    function stat(label, value) {
      stats.appendChild(VA.el('dt', '', label));
      stats.appendChild(VA.el('dd', '', String(value)));
    }
    stat('Files changed', summary.files_changed);
    stat('Additions', summary.additions);
    stat('Deletions', summary.deletions);
    stat('Commits', summary.commits_count);
    stat('Merge commits', summary.merges_count);
    stat('Binary files', summary.binary_files);
    stat('Renames', summary.renames);
    header.appendChild(stats);
    var legend = VA.el('div', 'va-legend');
    legend.appendChild(VA.el('span', 'va-legend-title', 'Provenance'));
    ['verified', 'derived', 'authored'].forEach(function (kind) {
      var row = VA.el('div', 'va-legend-row');
      row.appendChild(VA.provenanceChip({ kind: kind }));
      row.appendChild(VA.el('span', 'va-prov-note', VA.provenanceDescriptions[kind]));
      legend.appendChild(row);
    });
    header.appendChild(legend);
    return header;
  }
  function buildToc() {
    var nav = VA.el('nav', 'va-toc');
    nav.setAttribute('aria-label', 'Walkthrough sections');
    var list = VA.el('ol', 'va-toc-list');
    sections.forEach(function (entry) {
      var item = VA.el('li');
      item.appendChild(VA.button(entry.label, 'va-toc-link', function () {
        scrollToSection(entry.id);
      }));
      list.appendChild(item);
    });
    nav.appendChild(list);
    return nav;
  }
  function describeEvidence(evidence) {
    if (evidence.kind === 'file') {
      var text = evidence.path + ' at ' + evidence.revision;
      if (evidence.line_start !== undefined) {
        text += ':' + evidence.line_start;
        if (evidence.line_end !== undefined && evidence.line_end !== evidence.line_start) {
          text += '-' + evidence.line_end;
        }
      }
      return text;
    }
    if (evidence.kind === 'commit') {
      return 'commit ' + shortOid(evidence.oid);
    }
    if (evidence.kind === 'diff_hunk') {
      return evidence.path + ' hunk #' + evidence.hunk_index;
    }
    if (evidence.kind === 'command') {
      return 'command ' + evidence.name + ' (exit ' + evidence.exit_code + ', ' + evidence.origin + ')';
    }
    if (evidence.kind === 'gh') {
      return 'gh ' + evidence.resource + ' ' + evidence.id;
    }
    if (evidence.kind === 'artifact') {
      return 'artifact ' + evidence.path;
    }
    return 'observation: ' + evidence.note;
  }
  function buildEvidenceControl(evidence, title) {
    var button = VA.button('Evidence (' + evidence.length + ')', 'va-button va-evidence-button', function () {
      var items = evidence.map(function (ref) {
        return VA.item(VA.el('span', 'va-evidence-text', describeEvidence(ref)));
      });
      drawer.show(button, title, [VA.list('va-evidence', items)]);
    });
    return button;
  }
  function buildFactRefs(refs) {
    var wrap = VA.el('div', 'va-fact-refs');
    wrap.appendChild(VA.el('span', 'va-label', 'Facts'));
    refs.forEach(function (ref) {
      wrap.appendChild(VA.code(ref, 'va-ref'));
    });
    return wrap;
  }
  function buildOverview() {
    var section = createSection('va-overview', 'Overview');
    var summary = interpretation.executive_summary;
    var head = VA.chipLine([
      VA.provenanceChip(summary.provenance),
      summary.risk_level !== undefined ? VA.chip('risk: ' + summary.risk_level, 'muted') : undefined,
      summary.merge_readiness !== undefined ? VA.chip('merge readiness: ' + summary.merge_readiness.split('_').join(' '), 'muted') : undefined,
      summary.review_effort !== undefined ? VA.chip('review effort: ' + summary.review_effort, 'muted') : undefined
    ]);
    section.appendChild(head);
    section.appendChild(VA.el('p', 'va-lead', summary.text));
    if (summary.fact_refs !== undefined && summary.fact_refs.length > 0) {
      section.appendChild(buildFactRefs(summary.fact_refs));
    }
    if (summary.evidence !== undefined && summary.evidence.length > 0) {
      section.appendChild(buildEvidenceControl(summary.evidence, 'Executive summary evidence'));
    }
    var questions = interpretation.open_questions;
    if (questions !== undefined && questions.length > 0) {
      var block = VA.el('div', 'va-subblock');
      block.appendChild(VA.el('h3', '', 'Open questions'));
      block.appendChild(VA.list('va-bullets', questions.map(function (text) {
        return VA.item(VA.el('span', '', text));
      })));
      section.appendChild(block);
    }
    return section;
  }
  function buildCommitItem(commit) {
    var item = VA.el('li', 'va-timeline-item');
    var head = VA.el('div', 'va-commit-head');
    head.appendChild(VA.el('span', 'va-commit-date', dayOf(commit.authored_at)));
    head.appendChild(VA.el('span', 'va-commit-author', commit.author_name));
    head.appendChild(VA.code(shortOid(commit.oid), 'va-oid'));
    item.appendChild(head);
    item.appendChild(VA.el('p', 'va-commit-subject', commit.subject));
    if (commit.body_excerpt !== undefined) {
      var details = document.createElement('details');
      details.className = 'va-commit-body';
      var summary = document.createElement('summary');
      summary.textContent = 'Commit message body';
      details.appendChild(summary);
      details.appendChild(VA.el('p', '', commit.body_excerpt));
      item.appendChild(details);
    }
    return item;
  }
  function buildNarrativeItem(row) {
    var item = VA.el('li', 'va-timeline-item va-narrative');
    var head = VA.chipLine([
      VA.provenanceChip({ kind: 'authored', method: 'agent-reasoning' }),
      row.phase_label !== undefined ? VA.chip(row.phase_label, 'phase') : undefined
    ]);
    item.appendChild(head);
    item.appendChild(VA.el('p', 'va-narrative-text', row.text));
    if (row.quote !== undefined) {
      var quote = document.createElement('blockquote');
      quote.className = 'va-quote';
      quote.appendChild(VA.el('p', '', row.quote));
      item.appendChild(quote);
    }
    if (row.evidence !== undefined && row.evidence.length > 0) {
      item.appendChild(buildEvidenceControl(row.evidence, 'Narrative evidence'));
    }
    return item;
  }
  function buildTimeline() {
    var section = createSection('va-commits', 'Commit timeline');
    var commits = facts.commits.rows;
    if (commits.length === 0) {
      section.appendChild(VA.empty('No commits were collected for this range.'));
      return section;
    }
    var head = VA.chipLine([
      VA.provenanceChip(facts.commits.provenance),
      VA.el('span', 'va-muted', 'Commits are listed oldest first.')
    ]);
    section.appendChild(head);
    var narratives = interpretation.narrative === undefined ? [] : interpretation.narrative.rows;
    var indexByOid = {};
    commits.forEach(function (commit, index) {
      indexByOid[commit.oid] = index;
    });
    var attached = {};
    narratives.forEach(function (row) {
      var target = -1;
      row.commit_oids.forEach(function (oid) {
        if (indexByOid[oid] !== undefined && indexByOid[oid] > target) {
          target = indexByOid[oid];
        }
      });
      if (target >= 0) {
        if (attached[target] === undefined) {
          attached[target] = [];
        }
        attached[target].push(row);
      }
    });
    var list = VA.el('ol', 'va-timeline');
    commits.forEach(function (commit, index) {
      list.appendChild(buildCommitItem(commit));
      (attached[index] === undefined ? [] : attached[index]).forEach(function (row) {
        list.appendChild(buildNarrativeItem(row));
      });
    });
    section.appendChild(list);
    return section;
  }
  function buildDirectorySection() {
    var section = createSection('va-directories', 'Directory impact');
    var groups = {};
    facts.files.rows.forEach(function (file) {
      var group = groups[file.directory];
      if (group === undefined) {
        group = { directory: file.directory, files: 0, additions: 0, deletions: 0, focus: 0 };
        groups[file.directory] = group;
      }
      group.files += 1;
      group.additions += file.additions;
      group.deletions += file.deletions;
      if (file.has_hunks) {
        group.focus += 1;
      }
    });
    var rows = Object.keys(groups).map(function (key) {
      return groups[key];
    });
    rows.sort(function (left, right) {
      var leftChurn = left.additions + left.deletions;
      var rightChurn = right.additions + right.deletions;
      return rightChurn - leftChurn || (left.directory < right.directory ? -1 : left.directory > right.directory ? 1 : 0);
    });
    section.appendChild(VA.el('p', 'va-muted', 'Directories are rolled up by the renderer from the verified file list.'));
    section.appendChild(VA.createTable({
      caption: 'Changes grouped by directory',
      columns: [
        { label: 'Directory', value: function (row) { return row.directory; }, render: function (row) { return VA.code(row.directory); } },
        { label: 'Files', numeric: true, value: function (row) { return row.files; } },
        { label: 'Additions', numeric: true, value: function (row) { return row.additions; } },
        { label: 'Deletions', numeric: true, value: function (row) { return row.deletions; } },
        { label: 'Focus files', numeric: true, value: function (row) { return row.focus; } }
      ],
      rows: rows
    }));
    return section;
  }
  function buildFindingCard(finding) {
    var article = VA.el('article', 'va-finding');
    article.setAttribute('data-severity', finding.severity);
    article.appendChild(VA.chipLine([
      VA.chip(finding.severity, 'sev-' + finding.severity),
      VA.chip(finding.status, 'status'),
      VA.chip('confidence: ' + finding.confidence, 'muted'),
      VA.provenanceChip({ kind: 'authored', method: 'agent-reasoning' })
    ]));
    article.appendChild(VA.el('h3', 'va-finding-title', finding.title));
    article.appendChild(VA.code(finding.id, 'va-ref'));
    article.appendChild(VA.el('p', 'va-finding-detail', finding.detail));
    if (finding.areas !== undefined && finding.areas.length > 0) {
      article.appendChild(VA.chipLine(finding.areas.map(function (area) {
        return VA.chip(area, 'area');
      })));
    }
    if (finding.fact_refs !== undefined && finding.fact_refs.length > 0) {
      article.appendChild(buildFactRefs(finding.fact_refs));
    }
    if (finding.evidence.length > 0) {
      article.appendChild(buildEvidenceControl(finding.evidence, 'Evidence for ' + finding.id));
    }
    if (finding.suggestion !== undefined) {
      var suggestion = VA.el('div', 'va-subblock');
      suggestion.appendChild(VA.el('h4', '', 'Suggestion'));
      suggestion.appendChild(VA.el('p', '', finding.suggestion));
      article.appendChild(suggestion);
    }
    return { finding: finding, element: article };
  }
  function buildFindingsSection() {
    var section = createSection('va-findings', 'Findings');
    var block = interpretation.findings;
    if (block === undefined || block.rows.length === 0) {
      section.appendChild(VA.empty('The interpretation does not record findings.'));
      return section;
    }
    var rows = block.rows.slice();
    var severityOrder = { critical: 0, major: 1, minor: 2, info: 3 };
    var confidenceOrder = { high: 0, medium: 1, low: 2 };
    rows.sort(function (left, right) {
      var severityDelta = severityOrder[left.severity] - severityOrder[right.severity];
      if (severityDelta !== 0) {
        return severityDelta;
      }
      var confidenceDelta = confidenceOrder[left.confidence] - confidenceOrder[right.confidence];
      if (confidenceDelta !== 0) {
        return confidenceDelta;
      }
      return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    });
    var filters = { severity: 'all', status: 'all', query: '' };
    var toolbar = VA.el('div', 'va-toolbar');
    function addSelect(labelText, values, onChange) {
      var wrapper = VA.el('label', 'va-field');
      wrapper.appendChild(VA.el('span', 'va-field-label', labelText));
      var select = document.createElement('select');
      var all = document.createElement('option');
      all.value = 'all';
      all.textContent = 'All';
      select.appendChild(all);
      values.forEach(function (value) {
        var option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        select.appendChild(option);
      });
      select.addEventListener('change', function () {
        onChange(select.value);
      });
      wrapper.appendChild(select);
      toolbar.appendChild(wrapper);
    }
    addSelect('Severity', ['critical', 'major', 'minor', 'info'], function (value) {
      filters.severity = value;
      apply();
    });
    addSelect('Status', ['open', 'confirmed', 'addressed', 'acknowledged'], function (value) {
      filters.status = value;
      apply();
    });
    var searchWrap = VA.el('label', 'va-field va-field-grow');
    searchWrap.appendChild(VA.el('span', 'va-field-label', 'Search'));
    var search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Title, detail, id, area';
    search.addEventListener('input', function () {
      filters.query = search.value;
      apply();
    });
    searchWrap.appendChild(search);
    toolbar.appendChild(searchWrap);
    section.appendChild(toolbar);
    var count = VA.el('p', 'va-count');
    count.setAttribute('role', 'status');
    count.setAttribute('aria-live', 'polite');
    section.appendChild(count);
    var list = VA.el('div', 'va-finding-list');
    var cards = rows.map(function (finding) {
      var card = buildFindingCard(finding);
      list.appendChild(card.element);
      return card;
    });
    section.appendChild(list);
    var emptyState = VA.empty('No findings match the current filters.');
    emptyState.hidden = true;
    section.appendChild(emptyState);
    function apply() {
      var query = filters.query.trim().toLowerCase();
      var visible = 0;
      cards.forEach(function (card) {
        var finding = card.finding;
        var matches = (filters.severity === 'all' || finding.severity === filters.severity) && (filters.status === 'all' || finding.status === filters.status);
        if (matches && query !== '') {
          var haystack = finding.id + ' ' + finding.title + ' ' + finding.detail + ' ' + (finding.areas === undefined ? '' : finding.areas.join(' '));
          matches = haystack.toLowerCase().indexOf(query) !== -1;
        }
        card.element.hidden = !matches;
        if (matches) {
          visible += 1;
        }
      });
      emptyState.hidden = visible > 0;
      count.textContent = visible + ' of ' + cards.length + ' findings shown.';
    }
    apply();
    return section;
  }
  function buildRiskSection() {
    var section = createSection('va-risk', 'Risk and regression');
    var risk = interpretation.risk;
    if (risk === undefined) {
      section.appendChild(VA.empty('The interpretation does not assess risk.'));
      return section;
    }
    section.appendChild(VA.chipLine([
      VA.provenanceChip(risk.provenance),
      VA.chip('overall risk: ' + risk.overall.split('_').join(' '), 'muted')
    ]));
    if (risk.areas !== undefined && risk.areas.length > 0) {
      section.appendChild(VA.createTable({
        caption: 'Risk areas',
        columns: [
          { label: 'Area', value: function (row) { return row.area; } },
          { label: 'Level', value: function (row) { return row.level; }, render: function (row) { return VA.chip(row.level, 'muted'); } },
          { label: 'Assessment', value: function (row) { return row.text; } },
          { label: 'Evidence', sortable: false, value: function () { return ''; }, render: function (row) { return row.evidence === undefined || row.evidence.length === 0 ? VA.el('span', 'va-muted', 'none listed') : buildEvidenceControl(row.evidence, 'Risk area evidence: ' + row.area); } }
        ],
        rows: risk.areas
      }));
    }
    if (risk.regression_analysis !== undefined) {
      var regression = VA.el('div', 'va-subblock');
      regression.appendChild(VA.el('h3', '', 'Regression analysis'));
      regression.appendChild(VA.el('p', '', risk.regression_analysis));
      section.appendChild(regression);
    }
    if (risk.rollback_notes !== undefined) {
      var rollback = VA.el('div', 'va-subblock');
      rollback.appendChild(VA.el('h3', '', 'Rollback notes'));
      rollback.appendChild(VA.el('p', '', risk.rollback_notes));
      section.appendChild(rollback);
    }
    if (risk.evidence !== undefined && risk.evidence.length > 0) {
      section.appendChild(buildEvidenceControl(risk.evidence, 'Risk evidence'));
    }
    return section;
  }
  function buildVerificationSection() {
    var section = createSection('va-verification', 'Tests and verification');
    var gh = facts.gh;
    var ghBlock = VA.el('div', 'va-subblock');
    ghBlock.appendChild(VA.el('h3', '', 'Continuous integration'));
    if (gh.collected === false) {
      ghBlock.appendChild(VA.empty('gh facts were not collected: ' + gh.reason));
    } else if (gh.checks.rows.length === 0) {
      ghBlock.appendChild(VA.empty('No checks were collected for this pull request.'));
    } else {
      ghBlock.appendChild(VA.el('p', 'va-muted', 'Check buckets are reported by gh and count as verified facts.'));
      ghBlock.appendChild(VA.createTable({
        caption: 'Pull request checks',
        columns: [
          { label: 'Check', value: function (row) { return row.name; }, render: function (row) { return VA.code(row.name); } },
          { label: 'Workflow', value: function (row) { return row.workflow === undefined ? '' : row.workflow; } },
          { label: 'Bucket', value: function (row) { return row.bucket; }, render: function (row) { return VA.chip(row.bucket, 'bucket-' + row.bucket); } }
        ],
        rows: gh.checks.rows
      }));
    }
    section.appendChild(ghBlock);
    var verification = interpretation.verification;
    var agentBlock = VA.el('div', 'va-subblock');
    agentBlock.appendChild(VA.el('h3', '', 'Reported verification'));
    if (verification === undefined) {
      agentBlock.appendChild(VA.empty('The interpretation does not record verification evidence.'));
    } else {
      agentBlock.appendChild(VA.chipLine([VA.provenanceChip(verification.provenance)]));
      if (verification.commands !== undefined && verification.commands.length > 0) {
        var commandList = VA.el('ul', 'va-command-list');
        verification.commands.forEach(function (command) {
          var item = VA.item(
            VA.code(command.name, 'va-command'),
            VA.chip('exit ' + command.exit_code, command.exit_code === 0 ? 'cmd-pass' : 'cmd-fail'),
            command.note === undefined ? undefined : VA.el('span', 'va-muted', command.note)
          );
          if (command.output_sha256 !== undefined) {
            item.appendChild(VA.code(command.output_sha256.slice(0, 12), 'va-oid'));
          }
          commandList.appendChild(item);
        });
        agentBlock.appendChild(commandList);
      }
      if (verification.coverage_notes !== undefined) {
        agentBlock.appendChild(VA.el('p', 'va-muted', verification.coverage_notes));
      }
      if (verification.not_reviewed !== undefined && verification.not_reviewed.length > 0) {
        var notReviewed = VA.el('div', 'va-subblock');
        notReviewed.appendChild(VA.el('h4', '', 'Not reviewed'));
        notReviewed.appendChild(VA.list('va-bullets', verification.not_reviewed.map(function (text) {
          return VA.item(VA.el('span', '', text));
        })));
        agentBlock.appendChild(notReviewed);
      }
    }
    section.appendChild(agentBlock);
    return section;
  }
  function buildDiff(focusFile) {
    var wrap = VA.el('div', 'va-diff');
    if (focusFile.truncated === true) {
      wrap.appendChild(VA.el('p', 'va-warning', 'This focus file was truncated to fit the payload budget; only the hunks that fit are shown.'));
    }
    focusFile.hunks.forEach(function (hunk) {
      var hunkBox = VA.el('div', 'va-hunk');
      hunkBox.appendChild(VA.el('p', 'va-hunk-header', hunk.header));
      hunk.lines.forEach(function (line) {
        var row = VA.el('div', 'va-diff-line');
        var type = line.t === '+' ? 'add' : line.t === '-' ? 'del' : 'ctx';
        row.setAttribute('data-t', type);
        row.appendChild(VA.el('span', 'va-line-old', line.o === undefined ? '' : String(line.o)));
        row.appendChild(VA.el('span', 'va-line-new', line.n === undefined ? '' : String(line.n)));
        row.appendChild(VA.el('span', 'va-line-mark', line.t === '+' ? '+' : line.t === '-' ? '-' : ''));
        row.appendChild(VA.el('span', 'va-line-text', line.x));
        hunkBox.appendChild(row);
      });
      wrap.appendChild(hunkBox);
    });
    return wrap;
  }
  function buildFilesSection(focusByPath) {
    var section = createSection('va-files', 'Changed files');
    var head = VA.chipLine([VA.provenanceChip(facts.files.provenance)]);
    section.appendChild(head);
    var filters = { status: 'all', focusOnly: false, query: '' };
    var toolbar = VA.el('div', 'va-toolbar');
    var statusWrap = VA.el('label', 'va-field');
    statusWrap.appendChild(VA.el('span', 'va-field-label', 'Status'));
    var statusSelect = document.createElement('select');
    var allOption = document.createElement('option');
    allOption.value = 'all';
    allOption.textContent = 'All';
    statusSelect.appendChild(allOption);
    ['added', 'modified', 'deleted', 'renamed', 'typechange'].forEach(function (value) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      statusSelect.appendChild(option);
    });
    statusSelect.addEventListener('change', function () {
      filters.status = statusSelect.value;
      apply();
    });
    statusWrap.appendChild(statusSelect);
    toolbar.appendChild(statusWrap);
    var focusWrap = VA.el('label', 'va-field va-checkbox-field');
    var focusCheck = document.createElement('input');
    focusCheck.type = 'checkbox';
    focusCheck.addEventListener('change', function () {
      filters.focusOnly = focusCheck.checked;
      apply();
    });
    focusWrap.appendChild(focusCheck);
    focusWrap.appendChild(VA.el('span', 'va-field-label', 'Focus files only'));
    toolbar.appendChild(focusWrap);
    var searchWrap = VA.el('label', 'va-field va-field-grow');
    searchWrap.appendChild(VA.el('span', 'va-field-label', 'Search'));
    var search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'File path';
    search.addEventListener('input', function () {
      filters.query = search.value;
      apply();
    });
    searchWrap.appendChild(search);
    toolbar.appendChild(searchWrap);
    section.appendChild(toolbar);
    var count = VA.el('p', 'va-count');
    count.setAttribute('role', 'status');
    count.setAttribute('aria-live', 'polite');
    section.appendChild(count);
    var table = VA.el('table', 'va-table');
    table.appendChild(VA.el('caption', 'va-table-caption', 'Changed files'));
    var thead = VA.el('thead');
    var headRow = VA.el('tr');
    ['File', 'Status', 'Additions', 'Deletions', 'Directory', 'Diff'].forEach(function (label, index) {
      var cell = VA.el('th', index >= 2 && index <= 3 ? 'va-num' : '');
      cell.setAttribute('scope', 'col');
      cell.textContent = label;
      headRow.appendChild(cell);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = VA.el('tbody');
    var entries = facts.files.rows.map(function (file, index) {
      var row = VA.el('tr');
      var nameCell = VA.el('td');
      nameCell.appendChild(VA.code(file.path));
      if (file.old_path !== undefined) {
        nameCell.appendChild(VA.el('span', 'va-muted', ' from ' + file.old_path));
      }
      if (file.binary === true) {
        nameCell.appendChild(VA.chip('binary', 'muted'));
      }
      row.appendChild(nameCell);
      row.appendChild((function () {
        var cell = VA.el('td');
        cell.appendChild(VA.chip(file.status, 'muted'));
        return cell;
      })());
      row.appendChild((function () {
        var cell = VA.el('td', 'va-num');
        cell.textContent = String(file.additions);
        return cell;
      })());
      row.appendChild((function () {
        var cell = VA.el('td', 'va-num');
        cell.textContent = String(file.deletions);
        return cell;
      })());
      row.appendChild((function () {
        var cell = VA.el('td');
        cell.appendChild(VA.el('span', 'va-muted', file.directory));
        return cell;
      })());
      var diffCell = VA.el('td');
      var diffRow = null;
      var focusFile = focusByPath[file.path];
      if (focusFile !== undefined && focusFile.hunks.length > 0) {
        var diffId = 'va-diff-' + index;
        var toggle = VA.button('View', 'va-button va-diff-toggle', function () {
          var expanded = toggle.getAttribute('aria-expanded') === 'true';
          setExpanded(!expanded);
        });
        function setExpanded(expanded) {
          toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
          if (diffRow !== null) {
            diffRow.hidden = !expanded;
          }
        }
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-controls', diffId);
        diffRow = document.createElement('tr');
        diffRow.className = 'va-diff-row';
        diffRow.id = diffId;
        diffRow.hidden = true;
        var holder = document.createElement('td');
        holder.colSpan = 6;
        holder.appendChild(buildDiff(focusFile));
        diffRow.appendChild(holder);
        diffCell.appendChild(toggle);
      } else if (focusFile !== undefined) {
        diffCell.appendChild(VA.el('span', 'va-muted', 'no hunks embedded'));
      } else {
        diffCell.appendChild(VA.el('span', 'va-muted', 'not in focus'));
      }
      row.appendChild(diffCell);
      tbody.appendChild(row);
      if (diffRow !== null) {
        tbody.appendChild(diffRow);
      }
      return { file: file, row: row, diffRow: diffRow, focusFile: focusFile };
    });
    table.appendChild(tbody);
    section.appendChild(table);
    var emptyState = VA.empty('No files match the current filters.');
    emptyState.hidden = true;
    section.appendChild(emptyState);
    function apply() {
      var query = filters.query.trim().toLowerCase();
      var visible = 0;
      entries.forEach(function (entry) {
        var file = entry.file;
        var matches = (filters.status === 'all' || file.status === filters.status) && (!filters.focusOnly || file.has_hunks === true);
        if (matches && query !== '') {
          var haystack = file.path + (file.old_path === undefined ? '' : ' ' + file.old_path);
          matches = haystack.toLowerCase().indexOf(query) !== -1;
        }
        entry.row.hidden = !matches;
        if (entry.diffRow !== null) {
          entry.diffRow.hidden = true;
          var toggle = entry.row.querySelector('button');
          if (toggle !== null) {
            toggle.setAttribute('aria-expanded', 'false');
          }
        }
        if (matches) {
          visible += 1;
        }
      });
      emptyState.hidden = visible > 0;
      count.textContent = visible + ' of ' + entries.length + ' files shown.';
    }
    apply();
    return section;
  }
  function buildWalkthroughSection() {
    var section = createSection('va-walkthrough', 'Guided walkthrough');
    var block = interpretation.walkthrough;
    if (block === undefined || block.rows.length === 0) {
      section.appendChild(VA.empty('The interpretation does not include a guided walkthrough.'));
      return section;
    }
    var controls = VA.el('div', 'va-walk-controls');
    var prevButton = VA.button('Previous step', 'va-button', function () {
      go(currentIndex - 1);
    });
    var nextButton = VA.button('Next step', 'va-button', function () {
      go(currentIndex + 1);
    });
    var status = VA.el('p', 'va-walk-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    controls.appendChild(prevButton);
    controls.appendChild(status);
    controls.appendChild(nextButton);
    section.appendChild(controls);
    var hint = VA.el('p', 'va-muted', 'Keyboard: J advances to the next step, K returns to the previous step.');
    section.appendChild(hint);
    var cards = block.rows.map(function (step) {
      var article = VA.el('article', 'va-step');
      article.setAttribute('data-current', 'false');
      article.appendChild(VA.chipLine([
        VA.chip('step ' + step.step, 'muted'),
        VA.provenanceChip({ kind: 'authored', method: 'agent-reasoning' })
      ]));
      article.appendChild(VA.el('h3', 'va-step-title', step.title));
      article.appendChild(VA.el('p', 'va-step-text', step.text));
      if (step.paths !== undefined && step.paths.length > 0) {
        article.appendChild(VA.chipLine(step.paths.map(function (path) {
          return VA.chip(path, 'path');
        })));
      }
      if (step.finding_ids !== undefined && step.finding_ids.length > 0) {
        var refs = VA.el('div', 'va-fact-refs');
        refs.appendChild(VA.el('span', 'va-label', 'Related findings'));
        step.finding_ids.forEach(function (findingId) {
          refs.appendChild(VA.code(findingId, 'va-ref'));
        });
        article.appendChild(refs);
      }
      section.appendChild(article);
      return article;
    });
    var currentIndex = 0;
    function setState() {
      cards.forEach(function (card, index) {
        card.setAttribute('data-current', index === currentIndex ? 'true' : 'false');
      });
      status.textContent = 'Step ' + (currentIndex + 1) + ' of ' + cards.length + ': ' + block.rows[currentIndex].title;
      prevButton.disabled = currentIndex === 0;
      nextButton.disabled = currentIndex === cards.length - 1;
    }
    function go(index) {
      if (index < 0 || index > cards.length - 1) {
        return;
      }
      currentIndex = index;
      setState();
      cards[index].scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
    }
    VA.onKey(function (event) {
      if (event.key === 'j' || event.key === 'J') {
        event.preventDefault();
        go(currentIndex + 1);
      }
      if (event.key === 'k' || event.key === 'K') {
        event.preventDefault();
        go(currentIndex - 1);
      }
    });
    setState();
    return section;
  }
  function buildFileIntentsSection() {
    var section = createSection('va-intents', 'File intents');
    var block = interpretation.file_intents;
    if (block === undefined || block.rows.length === 0) {
      section.appendChild(VA.empty('The interpretation does not record per-file intents.'));
      return section;
    }
    section.appendChild(VA.chipLine([VA.provenanceChip({ kind: 'authored', method: 'agent-reasoning' })]));
    section.appendChild(VA.createTable({
      caption: 'Per-file intent',
      columns: [
        { label: 'File', value: function (row) { return row.path; }, render: function (row) { return VA.code(row.path); } },
        { label: 'Intent', value: function (row) { return row.intent; } },
        { label: 'Evidence', sortable: false, value: function () { return ''; }, render: function (row) { return row.evidence === undefined || row.evidence.length === 0 ? VA.el('span', 'va-muted', 'none listed') : buildEvidenceControl(row.evidence, 'Intent evidence: ' + row.path); } }
      ],
      rows: block.rows
    }));
    return section;
  }
  function buildFooter() {
    var footer = VA.el('footer', 'va-footer');
    footer.appendChild(VA.el('h2', 'va-section-title', 'Provenance and collection'));
    footer.appendChild(VA.list('va-bullets', collection.notes.map(function (note) {
      return VA.item(VA.el('span', '', note));
    })));
    var budgetBlock = VA.el('div', 'va-subblock');
    budgetBlock.appendChild(VA.el('h3', '', 'Payload budget'));
    budgetBlock.appendChild(VA.el('p', '', 'Payload size: ' + formatBytes(budget.payload_bytes) + '. Focus file bytes: ' + formatBytes(budget.focus_bytes) + '.'));
    if (budget.truncated_sections.length > 0) {
      budgetBlock.appendChild(VA.el('p', 'va-warning', 'Facts were truncated to fit the budget: ' + budget.truncated_sections.join(', ')));
    } else {
      budgetBlock.appendChild(VA.el('p', 'va-muted', 'No facts were truncated.'));
    }
    footer.appendChild(budgetBlock);
    footer.appendChild(VA.el('p', 'va-trust', 'Verified facts are read from git and gh. Authored sections are an agent interpretation and may contain errors; open the evidence and check the cited source before acting on any finding.'));
    return footer;
  }
  var collection = data.collection;
  var focusByPath = {};
  facts.focus_files.rows.forEach(function (focusFile) {
    focusByPath[focusFile.path] = focusFile;
  });
  var skip = VA.button('Skip to content', 'va-skip', function () {
    main.focus();
  });
  main.appendChild(buildHeader());
  var tocSlot = VA.el('div', 'va-toc-slot');
  main.appendChild(tocSlot);
  buildOverview();
  buildTimeline();
  buildDirectorySection();
  buildFilesSection(focusByPath);
  buildWalkthroughSection();
  buildFileIntentsSection();
  buildFindingsSection();
  buildRiskSection();
  buildVerificationSection();
  main.appendChild(buildFooter());
  tocSlot.appendChild(buildToc());
  rootElement.appendChild(skip);
  rootElement.appendChild(main);
})();
`,
].join('\n');

function serializePrWalkthroughDocument(
  payload: PrWalkthroughPayload,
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
  });
}

export const prWalkthroughHtmlRenderer: Renderer = {
  typeId: 'pr-walkthrough',
  formatId: 'html',
  render(payload: unknown, context: RenderContext): Promise<RenderedOutput> {
    try {
      const walkthrough = parsePrWalkthroughPayload(payload);
      const document = serializePrWalkthroughDocument(walkthrough, context);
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
        `pr-walkthrough render failed: ${errorMessage(error)}`,
      );
    }
  },
};
