import { escapeHtmlAttr, escapeHtmlText } from '../../domain/html';
import type { SequencePayload } from '../../domain/types/sequence';
import { nodeFillFor } from './theme';

const HEADER_WIDTH = 160;
const HEADER_HEIGHT = 48;
const HEADER_SUBLABEL_OFFSET = 16;
const COLUMN_GAP = 220;
const ROW_GAP = 56;
const PADDING = 40;
const ACTIVATION_HALF_WIDTH = 5;
const LIFELINE_TAIL = 48;
const FIRST_MESSAGE_OFFSET = 26;
const SELF_LOOP_WIDTH = 44;
const SELF_LOOP_HEIGHT = 20;

interface ActivationSpan {
  readonly first: number;
  readonly last: number;
  readonly top: number;
  readonly bottom: number;
}

interface SequenceLayout {
  readonly centerX: readonly number[];
  readonly messageY: readonly number[];
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly activations: ReadonlyMap<string, ActivationSpan>;
}

function at(values: readonly number[], index: number): number {
  const value = values[index];
  if (value === undefined) {
    throw new Error(`sequence layout is missing coordinate ${index}`);
  }
  return value;
}

function computeLayout(payload: SequencePayload): SequenceLayout {
  const centerX = payload.participants.map(
    (_, index) => PADDING + HEADER_WIDTH / 2 + index * COLUMN_GAP,
  );
  const messageY = payload.messages.map(
    (_, index) => HEADER_HEIGHT + FIRST_MESSAGE_OFFSET + index * ROW_GAP,
  );
  const firstReceive = new Map<string, number>();
  const lastTouch = new Map<string, number>();
  payload.messages.forEach((message, index) => {
    for (const [participant, role] of [
      [message.from, 'from'],
      [message.to, 'to'],
    ] as const) {
      const last = lastTouch.get(participant);
      if (last === undefined) {
        lastTouch.set(participant, index);
      }
      if (role === 'to' && !firstReceive.has(participant)) {
        firstReceive.set(participant, index);
      }
    }
  });
  const activations = new Map<string, ActivationSpan>();
  for (const [participant, first] of firstReceive) {
    const last = lastTouch.get(participant) ?? first;
    activations.set(participant, {
      first,
      last,
      top: at(messageY, first) - 14,
      bottom: at(messageY, last) + 14,
    });
  }
  const canvasWidth =
    PADDING * 2 + HEADER_WIDTH + (payload.participants.length - 1) * COLUMN_GAP;
  const lastY = messageY[messageY.length - 1] ?? HEADER_HEIGHT;
  const canvasHeight = lastY + LIFELINE_TAIL;
  return { centerX, messageY, canvasWidth, canvasHeight, activations };
}

function sequenceMarkers(sceneId: string): string {
  const filledId = `va-seq-arrow-${sceneId}`;
  const openId = `va-seq-arrow-open-${sceneId}`;
  return [
    '<defs>',
    `<marker id="${escapeHtmlAttr(filledId)}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="var(--va-muted)"></path></marker>`,
    `<marker id="${escapeHtmlAttr(openId)}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10" fill="none" stroke="var(--va-muted)" stroke-width="1.5"></path></marker>`,
    '</defs>',
  ].join('');
}

function messageClass(variant: string | undefined): string {
  if (variant === 'return') {
    return 'va-edge va-edge-return';
  }
  return 'va-edge';
}

function messageMarker(sceneId: string, variant: string | undefined): string {
  return variant === 'sync' || variant === undefined
    ? `va-seq-arrow-${sceneId}`
    : `va-seq-arrow-open-${sceneId}`;
}

function renderMessages(
  sceneId: string,
  payload: SequencePayload,
  layout: SequenceLayout,
): string {
  const idByParticipant = new Map<string, number>();
  payload.participants.forEach((participant, index) => {
    idByParticipant.set(participant.id, index);
  });
  return payload.messages
    .flatMap((message, index) => {
      const fromIndex = idByParticipant.get(message.from) ?? 0;
      const toIndex = idByParticipant.get(message.to) ?? 0;
      const y = at(layout.messageY, index);
      const fromActivation = layout.activations.get(message.from);
      const toActivation = layout.activations.get(message.to);
      const parts: string[] = [];
      let endX: number;
      let labelX: number;
      let labelAnchor: string;
      let d: string;
      if (fromIndex === toIndex) {
        const x = at(layout.centerX, fromIndex) + ACTIVATION_HALF_WIDTH;
        d = `M ${x} ${y} h ${SELF_LOOP_WIDTH} v ${SELF_LOOP_HEIGHT} h -${SELF_LOOP_WIDTH}`;
        endX = x + SELF_LOOP_WIDTH;
        labelX = endX + 10;
        labelAnchor = 'start';
        parts.push(
          `<path class="${messageClass(message.variant)}" data-edge="${escapeHtmlAttr(String(index))}" data-from="${escapeHtmlAttr(message.from)}" data-to="${escapeHtmlAttr(message.to)}" d="${d}" marker-end="url(#${escapeHtmlAttr(messageMarker(sceneId, message.variant))})"></path>`,
        );
      } else {
        const direction = toIndex > fromIndex ? 1 : -1;
        const startX =
          at(layout.centerX, fromIndex) +
          direction *
            (fromActivation === undefined ? 0 : ACTIVATION_HALF_WIDTH);
        endX =
          at(layout.centerX, toIndex) -
          direction * (toActivation === undefined ? 2 : ACTIVATION_HALF_WIDTH);
        d = `M ${startX} ${y} L ${endX} ${y}`;
        labelX = (startX + endX) / 2;
        labelAnchor = 'middle';
        parts.push(
          `<path class="${messageClass(message.variant)}" data-edge="${escapeHtmlAttr(String(index))}" data-from="${escapeHtmlAttr(message.from)}" data-to="${escapeHtmlAttr(message.to)}" d="${d}" marker-end="url(#${escapeHtmlAttr(messageMarker(sceneId, message.variant))})"></path>`,
        );
      }
      parts.push(
        `<text class="va-edge-label" x="${labelX}" y="${y - 8}" text-anchor="${labelAnchor}">${escapeHtmlText(message.label)}</text>`,
      );
      return parts;
    })
    .join('');
}

function renderLifelines(
  payload: SequencePayload,
  layout: SequenceLayout,
): string {
  const lines = payload.participants
    .map(
      (participant, index) =>
        `<line class="va-lifeline" x1="${at(layout.centerX, index)}" y1="${HEADER_HEIGHT}" x2="${at(layout.centerX, index)}" y2="${layout.canvasHeight - 12}"></line>`,
    )
    .join('');
  const bars = payload.participants
    .flatMap((participant, index) => {
      const span = layout.activations.get(participant.id);
      if (span === undefined) {
        return [];
      }
      const x = at(layout.centerX, index) - ACTIVATION_HALF_WIDTH;
      return [
        `<rect class="va-activation" x="${x}" y="${span.top}" width="${ACTIVATION_HALF_WIDTH * 2}" height="${span.bottom - span.top}" rx="2"></rect>`,
      ];
    })
    .join('');
  return `<g class="va-lifelines">${lines}${bars}</g>`;
}

function renderParticipants(
  payload: SequencePayload,
  layout: SequenceLayout,
): string {
  return payload.participants
    .map((participant, index) => {
      const center = at(layout.centerX, index);
      const lines = [
        `<g class="va-node" data-node-id="${escapeHtmlAttr(participant.id)}" data-label="${escapeHtmlAttr(participant.label)}" data-kind="participant">`,
        `<rect x="${center - HEADER_WIDTH / 2}" y="0" width="${HEADER_WIDTH}" height="${HEADER_HEIGHT}" fill="${escapeHtmlAttr(nodeFillFor('module'))}" rx="8"></rect>`,
      ];
      const labelY =
        participant.sublabel === undefined
          ? HEADER_HEIGHT / 2 + 4
          : HEADER_HEIGHT / 2 - 4;
      lines.push(
        `<text x="${center}" y="${labelY}" text-anchor="middle">${escapeHtmlText(participant.label)}</text>`,
      );
      if (participant.sublabel !== undefined) {
        lines.push(
          `<text class="va-node-sublabel" x="${center}" y="${HEADER_HEIGHT / 2 + HEADER_SUBLABEL_OFFSET}" text-anchor="middle">${escapeHtmlText(participant.sublabel)}</text>`,
        );
      }
      lines.push('</g>');
      return lines.join('');
    })
    .join('');
}

export function renderSequenceScene(
  payload: SequencePayload,
  sceneId: string,
): string {
  const layout = computeLayout(payload);
  return [
    `<svg role="group" aria-label="${escapeHtmlAttr(payload.title)}">`,
    sequenceMarkers(sceneId),
    '<g class="va-world" data-world>',
    `<g class="va-boundary"><rect x="0" y="0" width="${layout.canvasWidth}" height="${layout.canvasHeight}" rx="12" fill="none"></rect></g>`,
    renderLifelines(payload, layout),
    `<g class="va-edges">${renderMessages(sceneId, payload, layout)}</g>`,
    `<g class="va-nodes">${renderParticipants(payload, layout)}</g>`,
    '</g>',
    '</svg>',
  ].join('');
}
