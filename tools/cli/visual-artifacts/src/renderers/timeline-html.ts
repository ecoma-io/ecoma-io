import { errorMessage } from '@workspace/process';

import { escapeHtmlAttr, escapeHtmlText } from '../domain/html';
import { ArtifactError } from '../domain/errors';
import type { TimelineEvent } from '../domain/types/timeline';
import {
  parseTimelinePayload,
  sortTimelineEvents,
} from '../domain/types/timeline';
import type { RenderContext, RenderedOutput, Renderer } from '../domain/types';
import { renderArtifactDocument } from './shared/html-shell';
import { TIMELINE_RUNTIME_JS } from './shared/timeline-runtime';
import { CONTENT_CSS, nodeFillFor } from './shared/theme';

const ONTOLOGY_LABELS: Record<string, string> = {
  'architecture-decisions': 'Architecture decisions',
  'development-history': 'Development history',
};

const STATUS_ORDER = [
  'proposed',
  'accepted',
  'superseded',
  'deprecated',
  'rejected',
] as const;

function searchKey(event: TimelineEvent): string {
  const refs = (event.refs ?? [])
    .map((ref) => `${ref.ref} ${ref.path ?? ''} ${ref.detail ?? ''}`)
    .join(' ');
  return [event.title, event.summary ?? '', refs]
    .join(' ')
    .replaceAll('"', ' ');
}

function refsHtml(event: TimelineEvent): string {
  const refs = event.refs ?? [];
  if (refs.length === 0) {
    return '';
  }
  const items = refs
    .map((ref) => {
      const place =
        ref.path === undefined
          ? ''
          : ` (${escapeHtmlText(ref.path)}${ref.line === undefined ? '' : `:${ref.line}`})`;
      const detail =
        ref.detail === undefined ? '' : ` — ${escapeHtmlText(ref.detail)}`;
      return `<li><code>${escapeHtmlText(ref.ref)}</code>${place}${detail}</li>`;
    })
    .join('');
  return `<ul class="va-event-refs" aria-label="Evidence">${items}</ul>`;
}

function eventHtml(event: TimelineEvent): string {
  const badge =
    event.status === undefined
      ? ''
      : `<span class="va-badge" style="background-color: ${escapeHtmlAttr(nodeFillFor(event.status))}">${escapeHtmlText(event.status)}</span>`;
  const summary =
    event.summary === undefined
      ? ''
      : `<p class="va-event-summary">${escapeHtmlText(event.summary)}</p>`;
  return [
    `<li class="va-event" data-event data-status="${escapeHtmlAttr(event.status ?? 'none')}" data-search="${escapeHtmlAttr(searchKey(event))}">`,
    `<div class="va-event-head"><span class="va-event-date"><time datetime="${escapeHtmlAttr(event.date)}">${escapeHtmlText(event.date)}</time></span> <h3>${escapeHtmlText(event.title)}</h3> ${badge}</div>`,
    summary,
    refsHtml(event),
    '</li>',
  ].join('');
}

function toolbarHtml(statuses: readonly string[]): string {
  const statusFilter =
    statuses.length === 0
      ? ''
      : `<label class="va-filter"><span>Status</span><select id="va-status-filter" aria-label="Filter by status"><option value="all">All statuses</option>${statuses
          .map(
            (status) =>
              `<option value="${escapeHtmlAttr(status)}">${escapeHtmlText(status)}</option>`,
          )
          .join('')}</select></label>`;
  return [
    '<div class="va-list-toolbar">',
    '<label class="va-filter va-filter-search"><span>Search</span><input id="va-search" type="search" placeholder="Search entries" aria-label="Search entries"></label>',
    statusFilter,
    '</div>',
    '<p class="va-list-count" id="va-count" role="status" aria-live="polite"></p>',
  ].join('');
}

function presentStatuses(events: readonly TimelineEvent[]): string[] {
  return STATUS_ORDER.filter((status) =>
    events.some((event) => event.status === status),
  );
}

export const timelineHtmlRenderer: Renderer = {
  typeId: 'timeline',
  formatId: 'html',
  render(payload: unknown, context: RenderContext): Promise<RenderedOutput> {
    return Promise.resolve().then(() => {
      try {
        const timeline = parseTimelinePayload(payload);
        const events = sortTimelineEvents(timeline.events);
        const list =
          events.length === 0
            ? '<p class="va-empty-scene">No entries to display.</p>'
            : `<ol class="va-events" aria-label="${escapeHtmlAttr(ONTOLOGY_LABELS[timeline.ontology] ?? timeline.ontology)}">${events
                .map(eventHtml)
                .join('')}</ol>`;
        const body = [
          '<div id="va-root">',
          '<div class="va-list-shell">',
          `<p><span class="va-chip">${escapeHtmlText(ONTOLOGY_LABELS[timeline.ontology] ?? timeline.ontology)}</span></p>`,
          toolbarHtml(presentStatuses(events)),
          list,
          '</div>',
          '</div>',
        ].join('');
        const document = renderArtifactDocument({
          context,
          payload: timeline,
          styles: CONTENT_CSS,
          runtimeScript: TIMELINE_RUNTIME_JS,
          bodyHtml: body,
        });
        return {
          formatId: 'html',
          bytes: new TextEncoder().encode(document),
          sidecarPatch: {},
        };
      } catch (error) {
        if (error instanceof ArtifactError) {
          throw error;
        }
        throw new ArtifactError(
          `timeline render failed: ${errorMessage(error)}`,
        );
      }
    });
  },
};
