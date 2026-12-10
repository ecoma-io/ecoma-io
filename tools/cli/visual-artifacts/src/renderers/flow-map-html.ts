import { errorMessage } from '@workspace/process';

import { escapeHtmlText } from '../domain/html';
import { ArtifactError } from '../domain/errors';
import type {
  FlowMapPayload,
  FlowParticipant,
  FlowStep,
} from '../domain/types/flow-map';
import { parseFlowMapPayload } from '../domain/types/flow-map';
import type { RenderContext, RenderedOutput, Renderer } from '../domain/types';
import { renderArtifactDocument } from './shared/html-shell';
import { CONTENT_CSS } from './shared/theme';

function participantName(
  participants: readonly FlowParticipant[],
  id: string,
): string {
  const participant = participants.find((candidate) => candidate.id === id);
  if (participant === undefined) {
    throw new ArtifactError(`unknown participant ${id}`);
  }
  return participant.name;
}

function stepHtml(payload: FlowMapPayload, step: FlowStep): string {
  const from = participantName(payload.participants, step.from);
  const to = participantName(payload.participants, step.to);
  const lines = [
    `<li class="va-flow-step" data-flow-step>`,
    `<h3>${escapeHtmlText(step.label)}</h3>`,
    `<p class="va-flow-route">${escapeHtmlText(from)} <span class="va-arrow">-&gt;</span> ${escapeHtmlText(to)} <span class="va-chip">${escapeHtmlText(step.kind)}</span></p>`,
  ];
  if (step.transfer !== undefined) {
    const shape =
      step.transfer.shape === undefined
        ? ''
        : ` — ${escapeHtmlText(step.transfer.shape)}`;
    lines.push(
      `<p class="va-flow-transfer">Transfer: <code>${escapeHtmlText(step.transfer.name)}</code>${shape}</p>`,
    );
  }
  if (step.note !== undefined) {
    lines.push(`<p class="va-flow-transfer">${escapeHtmlText(step.note)}</p>`);
  }
  lines.push('</li>');
  return lines.join('');
}

function participantsHtml(payload: FlowMapPayload): string {
  const items = payload.participants
    .map((participant) => {
      const description =
        participant.description === undefined
          ? ''
          : ` — ${escapeHtmlText(participant.description)}`;
      return `<li>${escapeHtmlText(participant.name)} <span class="va-chip">${escapeHtmlText(participant.kind)}</span>${description}</li>`;
    })
    .join('');
  return [
    '<h2>Participants</h2>',
    `<ul class="va-events" aria-label="Participants">${items}</ul>`,
  ].join('');
}

export const flowMapHtmlRenderer: Renderer = {
  typeId: 'flow-map',
  formatId: 'html',
  render(payload: unknown, context: RenderContext): Promise<RenderedOutput> {
    return Promise.resolve().then(() => {
      try {
        const flow = parseFlowMapPayload(payload);
        const steps =
          flow.steps.length === 0
            ? '<p class="va-empty-scene">No steps to display.</p>'
            : `<ol class="va-flow-steps" aria-label="Ordered steps">${flow.steps
                .map((step) => stepHtml(flow, step))
                .join('')}</ol>`;
        const body = [
          '<div id="va-root">',
          '<div class="va-list-shell">',
          `<p><span class="va-chip">subject: ${escapeHtmlText(flow.subject)}</span></p>`,
          '<h2>Steps</h2>',
          steps,
          participantsHtml(flow),
          '</div>',
          '</div>',
        ].join('');
        const document = renderArtifactDocument({
          context,
          payload: flow,
          styles: CONTENT_CSS,
          runtimeScript: '',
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
          `flow-map render failed: ${errorMessage(error)}`,
        );
      }
    });
  },
};
