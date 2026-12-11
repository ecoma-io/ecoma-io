import { serializeEmbeddedJson } from '../domain/canonical';
import type { RenderContext } from '../domain/types';
import { embeddedMetadataOf } from '../domain/metadata';
import { parseDiagramPayload } from '../domain/types/diagram';
import { parseSequencePayload } from '../domain/types/sequence';
import { renderStandaloneHtml } from './html-document';
import { GRAPH_RUNTIME_JS } from './shared/graph-runtime';
import { buildDiagramScene } from './shared/diagram-scene';
import { renderSequenceScene } from './shared/sequence-scene';
import { renderSvgScene } from './shared/svg-scene';
import { GRAPH_SCENE_CSS } from './shared/theme';

export type LearningMode = 'lesson' | 'book' | 'scenario' | 'quiz';

export interface LearningShellConfig {
  readonly mode: LearningMode;
  readonly artifactType: string;
  readonly contentKey: string;
  readonly storagePrefix: string;
  readonly masteryPercentage?: number;
  readonly allowRetry?: boolean;
  readonly maxScore?: number;
}

export const CONTENT_KEY_HEX_LENGTH = 8;

export function learningContentKey(payloadJson: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < payloadJson.length; index += 1) {
    hash ^= payloadJson.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(CONTENT_KEY_HEX_LENGTH, '0');
}

export function learningBodyHtml(config: LearningShellConfig): string {
  return [
    '<main id="va-root" class="va-learning"></main>',
    '<script type="application/json" id="va-learning-config">',
    serializeEmbeddedJson(config),
    '</script>',
  ].join('\n');
}

interface DiagramScenePreparation {
  readonly embed: unknown;
  readonly templatesHtml: string;
}

function diagramSceneKey(prefix: string, scene: unknown): string {
  return `${prefix}${learningContentKey(serializeEmbeddedJson(scene))}`;
}

async function prepareDiagramScenes(
  value: unknown,
  clone: unknown,
  scenes: Map<string, string>,
): Promise<void> {
  if (Array.isArray(value)) {
    const cloneArray = clone as unknown[];
    for (const [index, item] of value.entries()) {
      await prepareDiagramScenes(item, cloneArray[index], scenes);
    }
    return;
  }
  if (
    value === null ||
    typeof value !== 'object' ||
    clone === null ||
    typeof clone !== 'object'
  ) {
    return;
  }
  const record = value as Record<string, unknown>;
  const cloneRecord = clone as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    await prepareDiagramScenes(record[key], cloneRecord[key], scenes);
  }
  if (record.kind === 'diagram' && record.diagram !== undefined) {
    const sceneKey = diagramSceneKey('d', record.diagram);
    if (!scenes.has(sceneKey)) {
      const payload = parseDiagramPayload(record.diagram, 'diagram');
      const scene = await buildDiagramScene(payload, `diagram-${sceneKey}`);
      scenes.set(sceneKey, renderSvgScene(scene));
    }
    cloneRecord.sceneKey = sceneKey;
    return;
  }
  if (record.kind === 'sequence' && record.sequence !== undefined) {
    const sceneKey = diagramSceneKey('s', record.sequence);
    if (!scenes.has(sceneKey)) {
      const payload = parseSequencePayload(record.sequence, 'sequence');
      scenes.set(
        sceneKey,
        renderSequenceScene(payload, `sequence-${sceneKey}`),
      );
    }
    cloneRecord.sceneKey = sceneKey;
  }
}

export async function prepareLearningDiagramScenes(
  payload: unknown,
): Promise<DiagramScenePreparation> {
  const embed = structuredClone(payload);
  const scenes = new Map<string, string>();
  await prepareDiagramScenes(payload, embed, scenes);
  const templatesHtml = [...scenes.entries()]
    .map(
      ([key, markup]) =>
        `<template data-va-diagram-scene="${key}">${markup}</template>`,
    )
    .join('');
  return { embed, templatesHtml };
}

export async function serializeLearningDocument(
  payload: unknown,
  context: RenderContext,
  config: LearningShellConfig,
): Promise<string> {
  const { embed, templatesHtml } = await prepareLearningDiagramScenes(payload);
  const metadata = embeddedMetadataOf(context);
  return renderStandaloneHtml({
    title: context.artifactTitle,
    metadata,
    payload: embed,
    styles: `${LEARNING_STYLE_CSS}
${GRAPH_SCENE_CSS}`,
    runtimeScript: `${LEARNING_RUNTIME_JS}
${GRAPH_RUNTIME_JS}`,
    bodyHtml: `${learningBodyHtml(config)}${templatesHtml}`,
  });
}

export interface ProgressStorage {
  getItem(name: string): string | null;
  setItem(name: string, value: string): void;
  removeItem(name: string): void;
}

export interface ProgressStore {
  readonly key: string;
  available(): boolean;
  load(): Record<string, unknown> | null;
  save(state: unknown): boolean;
  clear(): void;
}

export function createProgressStore(
  storage: ProgressStorage | null,
  prefix: string,
  artifactType: string,
  contentKey: string,
): ProgressStore {
  const key = `${prefix}/${artifactType}/${contentKey}`;
  return {
    key,
    available() {
      return storage !== null;
    },
    load() {
      if (storage === null) {
        return null;
      }
      try {
        const raw = storage.getItem(key);
        if (raw === null) {
          return null;
        }
        const parsed: unknown = JSON.parse(raw);
        return typeof parsed === 'object' &&
          parsed !== null &&
          !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    },
    save(state) {
      if (storage === null) {
        return false;
      }
      try {
        storage.setItem(key, JSON.stringify(state));
        return true;
      } catch {
        return false;
      }
    },
    clear() {
      if (storage === null) {
        return;
      }
      try {
        storage.removeItem(key);
      } catch {
        return;
      }
    },
  };
}

export const LEARNING_PROGRESS_STORE_FACTORY_JS =
  createProgressStore.toString();

export const LEARNING_STYLE_CSS = `:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font-family: Noto Sans, system-ui, sans-serif; color: #0f172a; background: #f8fafc; line-height: 1.6; }
button, input, textarea { font: inherit; }
.va-learning { max-width: 860px; margin: 0 auto; padding: 32px 24px 72px; }
.va-header { margin-bottom: 20px; }
.va-title { margin: 0 0 8px; font-size: 30px; line-height: 1.2; }
.va-summary { margin: 0 0 12px; font-size: 16px; color: #334155; }
.va-objectives-label { margin: 12px 0 4px; font-size: 12px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #475569; }
.va-objectives { margin: 0 0 12px; padding-left: 20px; font-size: 14px; color: #334155; }
.va-objectives li { margin-bottom: 4px; }
.va-bar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; padding: 10px 14px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }
.va-chip { font-size: 13px; font-weight: 700; color: #1e40af; }
.va-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.va-notice { margin: 8px 0 0; padding: 8px 12px; font-size: 13px; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; }
.va-content { margin: 20px 0; max-width: 72ch; }
.va-section-heading, .va-node-heading { margin: 0 0 12px; font-size: 22px; line-height: 1.3; outline: none; }
.va-section-heading:focus-visible, .va-node-heading:focus-visible { outline: 3px solid #2563eb; outline-offset: 2px; }
.va-block { margin: 0 0 20px; }
.va-prose { margin: 0 0 16px; font-size: 16px; }
.va-prose code, .va-callout code, .va-explanation code, .va-option-feedback code, .va-stimulus code { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 0.92em; background: #f1f5f9; padding: 1px 5px; border-radius: 4px; }
.va-callout { padding: 14px 16px; background: #ffffff; border: 1px solid #e2e8f0; border-left-width: 4px; border-radius: 8px; }
.va-callout-note { border-left-color: #475569; }
.va-callout-tip { border-left-color: #2563eb; }
.va-callout-warning { border-left-color: #b45309; }
.va-callout-title { margin: 0 0 4px; font-weight: 700; font-size: 14px; }
.va-callout-text { margin: 0; font-size: 15px; }
.va-code { margin: 0 0 20px; }
.va-code pre { margin: 0; padding: 14px 16px; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 8px; overflow-x: auto; }
.va-code code { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 13px; }
.va-caption { margin: 6px 0 0; font-size: 12px; color: #64748b; }
.va-walkthrough, .va-terminal { margin: 0 0 24px; padding: 16px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }
.va-step-index { margin: 0 0 10px; font-size: 13px; font-weight: 700; color: #1e40af; }
.va-step-text { margin: 10px 0 0; font-size: 14px; color: #334155; }
.va-code-pane { display: block; padding: 10px 0; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 8px; overflow-x: auto; }
.va-code-line { display: flex; gap: 12px; padding: 1px 12px; font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 13px; white-space: pre; }
.va-code-number { width: 2.4ch; text-align: right; color: #475569; user-select: none; }
.va-code-line-active { background: #dbeafe; }
.va-controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
.va-button { padding: 6px 14px; min-height: 32px; min-width: 32px; background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; }
.va-button:hover { background: #f1f5f9; }
.va-button:focus-visible { outline: 3px solid #2563eb; outline-offset: 2px; }
.va-button:disabled { opacity: 0.55; cursor: default; }
.va-button-primary { background: #2563eb; border-color: #2563eb; color: #ffffff; }
.va-button-primary:hover { background: #1d4ed8; }
.va-terminal-title { margin: 0 0 4px; font-weight: 700; font-size: 14px; }
.va-terminal-label { margin: 0 0 12px; padding: 6px 10px; font-size: 12px; font-weight: 700; letter-spacing: 0.02em; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px; }
.va-terminal-step { margin-bottom: 12px; }
.va-terminal-command { margin: 0; padding: 6px 10px; font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 13px; color: #e2e8f0; background: #0f172a; border-radius: 6px 6px 0 0; overflow-wrap: anywhere; }
.va-terminal-output { margin: 0; padding: 8px 10px; font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 13px; color: #e2e8f0; background: #1e293b; border-radius: 0 0 6px 6px; white-space: pre-wrap; overflow-wrap: anywhere; }
.va-terminal-note { margin: 6px 0 0; font-size: 13px; color: #475569; font-style: italic; }
.va-reveal { margin: 0 0 20px; padding: 14px 16px; background: #ffffff; border: 1px dashed #cbd5e1; border-radius: 8px; }
.va-reveal-summary { margin: 0 0 8px; font-size: 15px; font-weight: 600; }
.va-reveal-detail { margin: 10px 0 0; padding: 10px 12px; background: #f8fafc; border-left: 3px solid #2563eb; font-size: 15px; }
.va-quiz { margin: 0 0 24px; padding: 16px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }
.va-quiz-heading { margin: 0 0 12px; font-size: 18px; }
.va-question { margin: 0 0 20px; padding-bottom: 16px; border-bottom: 1px solid #e2e8f0; }
.va-question:last-of-type { border-bottom: none; }
.va-question-prompt { margin: 0 0 8px; font-size: 15px; font-weight: 700; }
.va-stimulus { margin: 0 0 10px; padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 14px; }
.va-stimulus-code { margin: 0 0 10px; padding: 10px 12px; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 8px; overflow-x: auto; }
.va-stimulus-code code { font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 13px; }
.va-option { display: flex; gap: 8px; align-items: flex-start; margin: 0 0 6px; padding: 6px 8px; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 14px; cursor: pointer; }
.va-option:focus-within { outline: 3px solid #2563eb; outline-offset: 1px; }
.va-option input { margin-top: 4px; }
.va-option-feedback { margin: 6px 0 0; font-size: 13px; color: #475569; }
.va-question-result { margin: 10px 0 0; }
.va-result-correct { margin: 0; font-size: 14px; font-weight: 700; color: #166534; }
.va-result-incorrect { margin: 0; font-size: 14px; font-weight: 700; color: #991b1b; }
.va-explanation { margin: 6px 0 0; font-size: 14px; color: #334155; }
.va-quiz-summary { margin: 12px 0 0; font-size: 14px; font-weight: 700; color: #1e40af; }
.va-nav { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; padding: 12px 14px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }
.va-nav-status { font-size: 13px; color: #475569; }
.va-book { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 24px; align-items: start; }
.va-toc { position: sticky; top: 16px; padding: 12px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }
.va-toc-title { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; }
.va-toc-chapter { margin: 10px 0 4px; font-size: 12px; font-weight: 700; color: #334155; }
.va-toc-list { margin: 0; padding: 0; list-style: none; }
.va-toc-section { display: block; width: 100%; padding: 4px 6px; margin: 0 0 2px; text-align: left; font-size: 13px; color: #334155; background: transparent; border: 1px solid transparent; border-radius: 6px; cursor: pointer; }
.va-toc-section:hover { background: #f1f5f9; }
.va-toc-section:focus-visible { outline: 3px solid #2563eb; outline-offset: 1px; }
.va-toc-section[aria-current='true'] { background: #dbeafe; color: #1e40af; font-weight: 700; }
.va-breadcrumb { margin: 0 0 12px; font-size: 13px; color: #475569; }
.va-breadcrumb ol { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 6px; }
.va-breadcrumb-separator { color: #475569; }
.va-choices { margin: 12px 0 0; padding: 0; list-style: none; }
.va-choices li { margin-bottom: 8px; }
.va-choice { display: block; width: 100%; text-align: left; }
.va-feedback { margin: 16px 0 0; padding: 12px 14px; background: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid #2563eb; border-radius: 8px; }
.va-feedback-text { margin: 0 0 10px; font-size: 14px; color: #334155; }
.va-scenario-score { margin: 16px 0 0; font-size: 16px; font-weight: 700; color: #1e40af; }
.va-copy-panel { margin: 12px 0; padding: 12px 14px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }
.va-copy-text { width: 100%; min-height: 140px; padding: 8px 10px; font-family: DejaVu Sans Mono, ui-monospace, monospace; font-size: 12px; border: 1px solid #cbd5e1; border-radius: 6px; }
.va-diagram { margin: 0 0 24px; padding: 16px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }
.va-diagram-head { display: flex; gap: 12px; align-items: center; justify-content: space-between; margin: 0 0 10px; }
.va-diagram-title { margin: 0; font-size: 16px; }
.va-diagram-viewport { height: 380px; border: 1px solid #e2e8f0; border-radius: 8px; }
.va-diagram-caption { margin: 8px 0 0; font-size: 12px; color: #64748b; }
.va-visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 720px) { .va-learning { padding: 20px 14px 56px; } .va-title { font-size: 24px; } .va-book { grid-template-columns: 1fr; } .va-toc { position: static; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }`;

export const LEARNING_RUNTIME_JS = `(function () {
  'use strict';
  var payloadElement = document.getElementById('va-payload');
  var rootElement = document.getElementById('va-root');
  var configElement = document.getElementById('va-learning-config');
  if (payloadElement === null || rootElement === null || configElement === null) {
    return;
  }
  var data = JSON.parse(payloadElement.textContent);
  var config = JSON.parse(configElement.textContent);
  var createProgressStore = ${LEARNING_PROGRESS_STORE_FACTORY_JS};
  var storage = null;
  try {
    storage = window.localStorage;
  } catch (error) {
    storage = null;
  }
  var store = createProgressStore(storage, config.storagePrefix, config.artifactType, config.contentKey);
  var state = normalizeState(store.load());
  var storageNoticeShown = false;
  var noticeElement = null;
  var announcerElement = null;
  var chipElement = null;
  var contentElement = null;
  var panelElement = null;
  var navigation = null;

  function el(tag, className) {
    var node = document.createElement(tag);
    if (typeof className === 'string' && className !== '') {
      node.className = className;
    }
    return node;
  }

  function textEl(tag, className, text) {
    var node = el(tag, className);
    node.textContent = text;
    return node;
  }

  function buttonEl(label, className) {
    var node = el('button', className);
    node.type = 'button';
    node.textContent = label;
    return node;
  }

  function appendInline(parent, text) {
    if (typeof text !== 'string') {
      return parent;
    }
    var cursor = 0;
    while (cursor < text.length) {
      var strongStart = text.indexOf('**', cursor);
      var codeStart = text.indexOf('\`', cursor);
      var opener = -1;
      var kind = '';
      if (strongStart !== -1 && (codeStart === -1 || strongStart <= codeStart)) {
        opener = strongStart;
        kind = 'strong';
      } else if (codeStart !== -1) {
        opener = codeStart;
        kind = 'code';
      }
      if (opener === -1) {
        parent.appendChild(document.createTextNode(text.slice(cursor)));
        cursor = text.length;
        break;
      }
      if (opener > cursor) {
        parent.appendChild(document.createTextNode(text.slice(cursor, opener)));
      }
      if (kind === 'strong') {
        var strongEnd = text.indexOf('**', opener + 2);
        if (strongEnd === -1) {
          parent.appendChild(document.createTextNode(text.slice(opener)));
          cursor = text.length;
          break;
        }
        var strong = el('strong');
        strong.textContent = text.slice(opener + 2, strongEnd);
        parent.appendChild(strong);
        cursor = strongEnd + 2;
      } else {
        var codeEnd = text.indexOf('\`', opener + 1);
        if (codeEnd === -1) {
          parent.appendChild(document.createTextNode(text.slice(opener)));
          cursor = text.length;
          break;
        }
        var code = el('code');
        code.textContent = text.slice(opener + 1, codeEnd);
        parent.appendChild(code);
        cursor = codeEnd + 1;
      }
    }
    return parent;
  }

  function objectOrEmpty(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
  }

  function normalizeState(raw) {
    var normalized = {
      sectionsVisited: {},
      blocks: {},
      scenario: { nodeId: '', score: 0, completed: false, path: [] },
      quiz: {}
    };
    var saved = objectOrEmpty(raw);
    if (saved === null) {
      return normalized;
    }
    var sections = objectOrEmpty(saved.sectionsVisited);
    if (sections !== null) {
      normalized.sectionsVisited = sections;
    }
    var blocks = objectOrEmpty(saved.blocks);
    if (blocks !== null) {
      normalized.blocks = blocks;
    }
    var scenario = objectOrEmpty(saved.scenario);
    if (scenario !== null) {
      normalized.scenario.nodeId = typeof scenario.nodeId === 'string' ? scenario.nodeId : '';
      normalized.scenario.score = typeof scenario.score === 'number' ? scenario.score : 0;
      normalized.scenario.completed = scenario.completed === true;
      normalized.scenario.path = Array.isArray(scenario.path) ? scenario.path : [];
    }
    var quiz = objectOrEmpty(saved.quiz);
    if (quiz !== null) {
      normalized.quiz = quiz;
    }
    return normalized;
  }

  function persist() {
    if (!store.save(state)) {
      showStorageNotice();
    }
  }

  function showStorageNotice() {
    if (storageNoticeShown || noticeElement === null) {
      return;
    }
    storageNoticeShown = true;
    noticeElement.textContent = 'Progress for this session only (browser storage unavailable).';
    noticeElement.hidden = false;
  }

  function announce(message) {
    if (announcerElement === null) {
      return;
    }
    announcerElement.textContent = '';
    announcerElement.textContent = message;
  }

  function focusHeading(heading) {
    if (heading === null) {
      return;
    }
    heading.focus();
    if (typeof heading.scrollIntoView === 'function') {
      heading.scrollIntoView({ block: 'start' });
    }
  }

  function isTextEntry(target) {
    if (target === null || typeof target !== 'object' || typeof target.tagName !== 'string') {
      return false;
    }
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
      return true;
    }
    return target.isContentEditable === true;
  }

  function setContent(node) {
    while (contentElement.firstChild !== null) {
      contentElement.removeChild(contentElement.firstChild);
    }
    contentElement.appendChild(node);
  }

  function blockProgress(blockId, kind) {
    var entry = objectOrEmpty(state.blocks[blockId]);
    if (entry === null || entry.kind !== kind) {
      entry = { kind: kind };
      state.blocks[blockId] = entry;
    }
    return entry;
  }

  function quizGroupState(groupKey) {
    var group = objectOrEmpty(state.quiz[groupKey]);
    if (group === null) {
      group = { questions: {} };
      state.quiz[groupKey] = group;
    }
    if (objectOrEmpty(group.questions) === null) {
      group.questions = {};
    }
    return group;
  }

  function groupScore(questions, group) {
    var points = 0;
    var maxPoints = 0;
    var answered = 0;
    var correctCount = 0;
    questions.forEach(function (question) {
      var worth = typeof question.points === 'number' ? question.points : 1;
      maxPoints += worth;
      var stored = objectOrEmpty(group.questions[question.id]);
      if (stored !== null && typeof stored.attempts === 'number' && stored.attempts > 0) {
        answered += 1;
        if (stored.correct === true) {
          correctCount += 1;
          points += worth;
        }
      }
    });
    var percent = maxPoints === 0 ? 0 : Math.round((points * 100) / maxPoints);
    return { points: points, maxPoints: maxPoints, answered: answered, correctCount: correctCount, percent: percent };
  }

  function isQuestionCorrect(question, selected) {
    var correctIds = question.options.filter(function (option) { return option.correct === true; }).map(function (option) { return option.id; }).sort();
    var chosen = selected.slice().sort();
    if (correctIds.length !== chosen.length) {
      return false;
    }
    for (var index = 0; index < correctIds.length; index += 1) {
      if (correctIds[index] !== chosen[index]) {
        return false;
      }
    }
    return true;
  }

  function visitedCount(keys) {
    var visited = 0;
    keys.forEach(function (key) {
      if (state.sectionsVisited[key] === true) {
        visited += 1;
      }
    });
    return visited;
  }

  function markVisited(key) {
    if (state.sectionsVisited[key] !== true) {
      state.sectionsVisited[key] = true;
      persist();
    }
  }

  function percentOf(part, total) {
    return total === 0 ? 0 : Math.round((part * 100) / total);
  }

  function buildHeader(options) {
    var header = el('header', 'va-header');
    header.appendChild(textEl('h1', 'va-title', options.title));
    if (typeof options.summary === 'string') {
      header.appendChild(appendInline(el('p', 'va-summary'), options.summary));
    }
    if (Array.isArray(options.objectives) && options.objectives.length > 0) {
      header.appendChild(textEl('p', 'va-objectives-label', 'Learning objectives'));
      var list = el('ul', 'va-objectives');
      options.objectives.forEach(function (objective) {
        list.appendChild(textEl('li', '', objective));
      });
      header.appendChild(list);
    }
    var bar = el('div', 'va-bar');
    chipElement = textEl('span', 'va-chip', '');
    chipElement.setAttribute('role', 'status');
    bar.appendChild(chipElement);
    var actions = el('div', 'va-actions');
    var copyButton = buttonEl('Copy progress JSON', 'va-button');
    copyButton.addEventListener('click', function () {
      toggleCopyPanel(copyButton);
    });
    actions.appendChild(copyButton);
    if (typeof options.onReset === 'function') {
      var resetButton = buttonEl('Reset progress', 'va-button');
      resetButton.addEventListener('click', options.onReset);
      actions.appendChild(resetButton);
    }
    bar.appendChild(actions);
    header.appendChild(bar);
    noticeElement = el('p', 'va-notice');
    noticeElement.hidden = true;
    header.appendChild(noticeElement);
    return header;
  }

  function closeCopyPanel(copyButton) {
    if (panelElement === null) {
      return;
    }
    rootElement.removeChild(panelElement);
    panelElement = null;
    copyButton.focus();
  }

  function toggleCopyPanel(copyButton) {
    if (panelElement !== null) {
      closeCopyPanel(copyButton);
      return;
    }
    var panel = el('section', 'va-copy-panel');
    panel.setAttribute('aria-label', 'Progress export');
    var textarea = el('textarea', 'va-copy-text');
    textarea.readOnly = true;
    textarea.rows = 8;
    textarea.setAttribute('aria-label', 'Progress JSON');
    textarea.value = JSON.stringify(state, null, 2);
    var controls = el('div', 'va-controls');
    var copyAction = buttonEl('Copy', 'va-button va-button-primary');
    copyAction.addEventListener('click', function () {
      textarea.focus();
      textarea.select();
      var copied = false;
      try {
        if (navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
          var attempt = navigator.clipboard.writeText(textarea.value);
          if (attempt !== undefined && typeof attempt.then === 'function') {
            attempt.then(function () {
              announce('Progress JSON copied to the clipboard.');
            }, function () {
              announce('Progress JSON selected; copy it from the text area.');
            });
            copied = true;
          }
        }
      } catch (error) {
        copied = false;
      }
      if (!copied) {
        announce('Progress JSON selected; copy it from the text area.');
      }
    });
    var closeAction = buttonEl('Close', 'va-button');
    closeAction.addEventListener('click', function () {
      closeCopyPanel(copyButton);
    });
    panel.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        closeCopyPanel(copyButton);
      }
    });
    controls.appendChild(copyAction);
    controls.appendChild(closeAction);
    panel.appendChild(textarea);
    panel.appendChild(controls);
    rootElement.appendChild(panel);
    panelElement = panel;
    textarea.focus();
  }

  function renderProse(block) {
    return appendInline(el('p', 'va-block va-prose'), block.text);
  }

  function renderCallout(block) {
    var aside = el('aside', 'va-block va-callout va-callout-' + block.variant);
    aside.setAttribute('role', 'note');
    if (typeof block.title === 'string') {
      aside.appendChild(textEl('p', 'va-callout-title', block.title));
    }
    aside.appendChild(appendInline(el('p', 'va-callout-text'), block.text));
    return aside;
  }

  function renderCode(block) {
    var figure = el('figure', 'va-block va-code');
    figure.setAttribute('data-language', block.language);
    var pre = el('pre');
    var code = el('code');
    code.textContent = block.code;
    pre.appendChild(code);
    figure.appendChild(pre);
    if (typeof block.caption === 'string') {
      figure.appendChild(textEl('figcaption', 'va-caption', block.caption));
    }
    return figure;
  }

  function renderWalkthrough(block) {
    var progress = blockProgress(block.id, 'walkthrough');
    var steps = block.steps;
    var current = 0;
    if (typeof progress.furthestStep === 'number' && progress.furthestStep >= 0 && progress.furthestStep < steps.length) {
      current = progress.furthestStep;
    }
    var container = el('section', 'va-block va-walkthrough');
    container.setAttribute('aria-label', 'Code walkthrough');
    var stepIndex = textEl('p', 'va-step-index', '');
    var description = textEl('p', 'va-step-text', '');
    var pane = el('div', 'va-code-pane');
    var lineElements = [];
    block.code.split('\\n').forEach(function (line, index) {
      var row = el('div', 'va-code-line');
      row.appendChild(textEl('span', 'va-code-number', String(index + 1)));
      row.appendChild(textEl('span', 'va-code-text', line));
      pane.appendChild(row);
      lineElements.push(row);
    });
    var controls = el('div', 'va-controls');
    var prev = buttonEl('Previous step', 'va-button');
    var next = buttonEl('Next step', 'va-button va-button-primary');
    controls.appendChild(prev);
    controls.appendChild(next);
    container.appendChild(stepIndex);
    container.appendChild(pane);
    container.appendChild(description);
    container.appendChild(controls);
    function apply(index, quiet) {
      current = index;
      var step = steps[index];
      lineElements.forEach(function (row, lineIndex) {
        var active = lineIndex + 1 >= step.lineStart && lineIndex + 1 <= step.lineEnd;
        row.className = active ? 'va-code-line va-code-line-active' : 'va-code-line';
      });
      stepIndex.textContent = 'Step ' + (index + 1) + ' of ' + steps.length + ': ' + step.title;
      description.textContent = step.text;
      prev.disabled = index === 0;
      next.disabled = index === steps.length - 1;
      var furthest = typeof progress.furthestStep === 'number' ? progress.furthestStep : 0;
      if (index > furthest) {
        progress.furthestStep = index;
        persist();
      }
      if (quiet !== true) {
        announce('Step ' + (index + 1) + ' of ' + steps.length + ': ' + step.title);
      }
    }
    prev.addEventListener('click', function () {
      if (current > 0) {
        apply(current - 1, false);
      }
    });
    next.addEventListener('click', function () {
      if (current < steps.length - 1) {
        apply(current + 1, false);
      }
    });
    apply(current, true);
    return container;
  }

  function renderTerminal(block) {
    var progress = blockProgress(block.id, 'terminal');
    var steps = block.steps;
    var visible = 1;
    if (typeof progress.furthestCommand === 'number' && progress.furthestCommand >= 0 && progress.furthestCommand < steps.length) {
      visible = progress.furthestCommand + 1;
    }
    var container = el('section', 'va-block va-terminal');
    container.setAttribute('aria-label', block.title);
    container.appendChild(textEl('p', 'va-terminal-title', block.title));
    container.appendChild(textEl('p', 'va-terminal-label', 'Simulated session — authored transcript, not live execution.'));
    var list = el('div', 'va-terminal-steps');
    var stepElements = [];
    steps.forEach(function (step) {
      var wrapper = el('div', 'va-terminal-step');
      wrapper.appendChild(textEl('p', 'va-terminal-command', '$ ' + step.command));
      wrapper.appendChild(textEl('pre', 'va-terminal-output', step.output));
      if (typeof step.note === 'string') {
        wrapper.appendChild(textEl('p', 'va-terminal-note', step.note));
      }
      list.appendChild(wrapper);
      stepElements.push(wrapper);
    });
    var next = buttonEl('Run next command', 'va-button va-button-primary');
    function refresh(quiet) {
      stepElements.forEach(function (wrapper, index) {
        wrapper.hidden = index >= visible;
      });
      next.disabled = visible >= steps.length;
      next.hidden = visible >= steps.length;
      progress.furthestCommand = visible - 1;
      persist();
      if (quiet !== true) {
        announce('Command ' + visible + ' of ' + steps.length + ' revealed.');
      }
    }
    next.addEventListener('click', function () {
      if (visible < steps.length) {
        visible += 1;
        refresh(false);
      }
    });
    refresh(true);
    container.appendChild(list);
    container.appendChild(next);
    return container;
  }

  function renderReveal(block) {
    var progress = blockProgress(block.id, 'reveal');
    var container = el('section', 'va-block va-reveal');
    container.appendChild(textEl('p', 'va-reveal-summary', block.summary));
    var detailId = 'va-reveal-' + block.id;
    var detail = el('div', 'va-reveal-detail');
    detail.id = detailId;
    detail.hidden = true;
    appendInline(detail, block.detail);
    var label = typeof block.label === 'string' ? block.label : 'Reveal';
    var expanded = progress.revealed === true;
    var toggle = buttonEl(label, 'va-button');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', detailId);
    function sync() {
      detail.hidden = !expanded;
      toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      toggle.textContent = expanded ? 'Hide' : label;
    }
    toggle.addEventListener('click', function () {
      expanded = !expanded;
      if (expanded && progress.revealed !== true) {
        progress.revealed = true;
        persist();
        announce('Detail revealed.');
      }
      sync();
    });
    sync();
    container.appendChild(toggle);
    container.appendChild(detail);
    return container;
  }

  function renderQuestion(question, index, groupKey, group, allowRetry, onChange) {
    var stored = objectOrEmpty(group.questions[question.id]);
    if (stored === null) {
      stored = { attempts: 0, correct: false, points: 0, selected: [] };
      group.questions[question.id] = stored;
    }
    if (!Array.isArray(stored.selected)) {
      stored.selected = [];
    }
    var block = el('div', 'va-question');
    var promptId = 'va-prompt-' + groupKey + '-' + question.id;
    block.setAttribute('role', 'group');
    block.setAttribute('aria-labelledby', promptId);
    var prompt = textEl('p', 'va-question-prompt', (index + 1) + '. ' + question.prompt);
    prompt.id = promptId;
    block.appendChild(prompt);
    if (question.stimulus !== undefined) {
      var stimulus = question.stimulus;
      if (stimulus.kind === 'prose') {
        block.appendChild(appendInline(el('p', 'va-stimulus'), stimulus.text));
      } else {
        var pre = el('pre', 'va-stimulus-code');
        var code = el('code');
        code.textContent = stimulus.text;
        pre.appendChild(code);
        block.appendChild(pre);
      }
    }
    var entries = [];
    question.options.forEach(function (option) {
      var label = el('label', 'va-option');
      var input = el('input');
      input.type = question.type === 'multiple' ? 'checkbox' : 'radio';
      input.name = groupKey + '-' + question.id;
      input.value = option.id;
      input.checked = stored.selected.indexOf(option.id) !== -1;
      label.appendChild(input);
      label.appendChild(textEl('span', 'va-option-label', option.label));
      block.appendChild(label);
      entries.push({ input: input, option: option });
    });
    var result = el('div', 'va-question-result');
    block.appendChild(result);
    var checkButton = buttonEl('Check answer', 'va-button va-button-primary');
    block.appendChild(checkButton);
    function selectedIds() {
      return entries.filter(function (entry) { return entry.input.checked; }).map(function (entry) { return entry.option.id; });
    }
    function isLocked() {
      return stored.correct === true || (allowRetry === false && stored.attempts > 0);
    }
    function syncLock() {
      var locked = isLocked();
      entries.forEach(function (entry) {
        entry.input.disabled = locked;
      });
      checkButton.hidden = locked;
      checkButton.disabled = locked || selectedIds().length === 0;
    }
    function renderResult() {
      result.textContent = '';
      result.appendChild(textEl('p', stored.correct ? 'va-result-correct' : 'va-result-incorrect', stored.correct ? 'Correct.' : 'Not quite.'));
      entries.forEach(function (entry) {
        if (stored.selected.indexOf(entry.option.id) !== -1 && typeof entry.option.feedback === 'string') {
          result.appendChild(appendInline(el('p', 'va-option-feedback'), entry.option.feedback));
        }
      });
      if (typeof question.explanation === 'string') {
        result.appendChild(appendInline(el('p', 'va-explanation'), question.explanation));
      }
    }
    checkButton.addEventListener('click', function () {
      var selected = selectedIds();
      if (selected.length === 0) {
        return;
      }
      stored.attempts += 1;
      stored.selected = selected;
      stored.correct = isQuestionCorrect(question, selected);
      stored.points = stored.correct ? (typeof question.points === 'number' ? question.points : 1) : 0;
      persist();
      renderResult();
      syncLock();
      onChange();
      announce(stored.correct ? 'Correct.' : 'Not quite.');
    });
    block.addEventListener('change', function () {
      checkButton.disabled = isLocked() || selectedIds().length === 0;
    });
    if (stored.attempts > 0) {
      renderResult();
    }
    syncLock();
    return block;
  }

  function renderQuizGroup(questions, groupKey, mastery, allowRetry, headingText, headingTag, onScoreChange) {
    var group = quizGroupState(groupKey);
    var section = el('section', 'va-quiz');
    section.appendChild(textEl(headingTag, 'va-quiz-heading', headingText));
    var summary = textEl('p', 'va-quiz-summary', '');
    function refresh() {
      var score = groupScore(questions, group);
      var passed = score.answered === questions.length && score.maxPoints > 0 && score.points * 100 >= mastery * score.maxPoints;
      summary.textContent = 'Score: ' + score.points + ' of ' + score.maxPoints + ' points (' + score.percent + '%)' + (passed ? ' — passed' : '');
      if (typeof onScoreChange === 'function') {
        onScoreChange(score);
      }
    }
    questions.forEach(function (question, index) {
      section.appendChild(renderQuestion(question, index, groupKey, group, allowRetry, refresh));
    });
    section.appendChild(summary);
    refresh();
    return section;
  }

  function renderQuizBlock(block) {
    var mastery = typeof block.masteryPercentage === 'number' ? block.masteryPercentage : 80;
    return renderQuizGroup(block.questions, block.id, mastery, true, 'Knowledge check', 'h3', null);
  }

  function zoomButton(label, glyph) {
    var button = textEl('button', '', glyph);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    return button;
  }

  function sceneFigure(block, payloadField, fallbackTitle, prefix) {
    var figure = el('figure', 'va-block va-diagram');
    var scene = block[payloadField] || {};
    var sceneKey = typeof block.sceneKey === 'string' ? block.sceneKey : '';
    var sceneId = prefix + '-' + sceneKey;
    var head = el('div', 'va-diagram-head');
    head.appendChild(
      textEl(
        'h3',
        'va-diagram-title',
        typeof scene.title === 'string' ? scene.title : fallbackTitle,
      ),
    );
    var zoom = el('div', 'va-zoom');
    zoom.setAttribute('data-zoom', sceneId);
    zoom.appendChild(zoomButton('Zoom in', '+'));
    zoom.appendChild(zoomButton('Zoom out', '-'));
    zoom.appendChild(zoomButton('Fit graph to view', 'Fit'));
    head.appendChild(zoom);
    figure.appendChild(head);
    var viewport = el('div', 'va-viewport va-diagram-viewport');
    viewport.setAttribute('data-scene', sceneId);
    var template =
      sceneKey === ''
        ? null
        : document.querySelector(
            'template[data-va-diagram-scene="' + sceneKey + '"]',
          );
    if (template !== null) {
      viewport.appendChild(template.content.cloneNode(true));
    }
    figure.appendChild(viewport);
    if (typeof block.caption === 'string') {
      figure.appendChild(textEl('figcaption', 'va-diagram-caption', block.caption));
    }
    return figure;
  }

  function renderDiagram(block) {
    return sceneFigure(block, 'diagram', 'Diagram', 'diagram');
  }

  function renderSequence(block) {
    return sceneFigure(block, 'sequence', 'Sequence', 'sequence');
  }

  function renderBlock(block) {
    if (block.kind === 'prose') {
      return renderProse(block);
    }
    if (block.kind === 'callout') {
      return renderCallout(block);
    }
    if (block.kind === 'code') {
      return renderCode(block);
    }
    if (block.kind === 'walkthrough') {
      return renderWalkthrough(block);
    }
    if (block.kind === 'terminal') {
      return renderTerminal(block);
    }
    if (block.kind === 'reveal') {
      return renderReveal(block);
    }
    if (block.kind === 'quiz') {
      return renderQuizBlock(block);
    }
    if (block.kind === 'diagram') {
      return renderDiagram(block);
    }
    if (block.kind === 'sequence') {
      return renderSequence(block);
    }
    return el('div', 'va-block');
  }

  function renderSectionBlocks(blocks) {
    var fragment = el('div', '');
    blocks.forEach(function (block) {
      fragment.appendChild(renderBlock(block));
    });
    return fragment;
  }

  function renderSection(key, headingText, blocks) {
    var container = el('section', 'va-section');
    var headingId = 'va-section-' + key;
    var heading = textEl('h2', 'va-section-heading', headingText);
    heading.id = headingId;
    heading.setAttribute('tabindex', '-1');
    container.setAttribute('aria-labelledby', headingId);
    container.appendChild(heading);
    container.appendChild(renderSectionBlocks(blocks));
    return container;
  }

  function bootLesson() {
    var sections = data.sections;
    var keys = sections.map(function (section) { return section.id; });
    rootElement.appendChild(buildHeader({ title: data.title, summary: data.summary, objectives: data.learningObjectives, onReset: resetAllProgress }));
    contentElement = el('main', 'va-content');
    rootElement.appendChild(contentElement);
    var nav = el('nav', 'va-nav');
    nav.setAttribute('aria-label', 'Lesson sections');
    var prev = buttonEl('Previous section', 'va-button');
    var next = buttonEl('Next section', 'va-button va-button-primary');
    var position = textEl('span', 'va-nav-status', '');
    nav.appendChild(prev);
    nav.appendChild(position);
    nav.appendChild(next);
    rootElement.appendChild(nav);
    var index = 0;
    for (var search = 0; search < sections.length; search += 1) {
      if (state.sectionsVisited[sections[search].id] !== true) {
        index = search;
        break;
      }
    }
    function updateChip() {
      var visited = visitedCount(keys);
      chipElement.textContent = visited + ' of ' + keys.length + ' sections (' + percentOf(visited, keys.length) + '%)';
    }
    function render() {
      var section = sections[index];
      setContent(renderSection(section.id, section.heading, section.blocks));
      markVisited(section.id);
      position.textContent = 'Section ' + (index + 1) + ' of ' + sections.length;
      prev.disabled = index === 0;
      next.disabled = index === sections.length - 1;
      updateChip();
      focusHeading(contentElement.querySelector('.va-section-heading'));
      announce('Section ' + (index + 1) + ' of ' + sections.length + ': ' + section.heading);
    }
    function go(target) {
      var clamped = Math.max(0, Math.min(target, sections.length - 1));
      if (clamped === index) {
        return;
      }
      index = clamped;
      render();
    }
    prev.addEventListener('click', function () {
      go(index - 1);
    });
    next.addEventListener('click', function () {
      go(index + 1);
    });
    navigation = function (direction) {
      go(index + direction);
    };
    render();
  }

  function bootBook() {
    var chapters = data.chapters;
    var flat = [];
    chapters.forEach(function (chapter) {
      chapter.sections.forEach(function (section) {
        flat.push({ chapter: chapter, section: section, key: chapter.id + '/' + section.id });
      });
    });
    var keys = flat.map(function (entry) { return entry.key; });
    rootElement.appendChild(buildHeader({ title: data.title, summary: data.summary, onReset: resetAllProgress }));
    var layout = el('div', 'va-book');
    var toc = el('nav', 'va-toc');
    toc.setAttribute('aria-label', 'Contents');
    toc.appendChild(textEl('h2', 'va-toc-title', 'Contents'));
    var tocButtons = [];
    var currentList = null;
    var currentChapterId = '';
    flat.forEach(function (entry, entryIndex) {
      if (entry.chapter.id !== currentChapterId) {
        currentChapterId = entry.chapter.id;
        toc.appendChild(textEl('p', 'va-toc-chapter', entry.chapter.heading));
        currentList = el('ul', 'va-toc-list');
        toc.appendChild(currentList);
      }
      var item = el('li', '');
      var itemButton = buttonEl(entry.section.heading, 'va-toc-section');
      itemButton.addEventListener('click', function () {
        go(entryIndex);
      });
      item.appendChild(itemButton);
      currentList.appendChild(item);
      tocButtons.push(itemButton);
    });
    var mainColumn = el('div', '');
    contentElement = el('main', 'va-content');
    var nav = el('nav', 'va-nav');
    nav.setAttribute('aria-label', 'Book sections');
    var prev = buttonEl('Previous section', 'va-button');
    var next = buttonEl('Next section', 'va-button va-button-primary');
    var position = textEl('span', 'va-nav-status', '');
    nav.appendChild(prev);
    nav.appendChild(position);
    nav.appendChild(next);
    mainColumn.appendChild(contentElement);
    mainColumn.appendChild(nav);
    layout.appendChild(toc);
    layout.appendChild(mainColumn);
    rootElement.appendChild(layout);
    var index = 0;
    for (var search = 0; search < flat.length; search += 1) {
      if (state.sectionsVisited[flat[search].key] !== true) {
        index = search;
        break;
      }
    }
    function updateChip() {
      var visited = visitedCount(keys);
      var completedChapters = chapters.filter(function (chapter) {
        return chapter.sections.every(function (section) {
          return state.sectionsVisited[chapter.id + '/' + section.id] === true;
        });
      }).length;
      chipElement.textContent = visited + ' of ' + keys.length + ' sections · ' + completedChapters + ' of ' + chapters.length + ' chapters';
    }
    function render() {
      var entry = flat[index];
      setContent(renderSection(entry.key, entry.section.heading, entry.section.blocks));
      markVisited(entry.key);
      tocButtons.forEach(function (button, buttonIndex) {
        button.setAttribute('aria-current', buttonIndex === index ? 'true' : 'false');
      });
      position.textContent = 'Section ' + (index + 1) + ' of ' + flat.length;
      prev.disabled = index === 0;
      next.disabled = index === flat.length - 1;
      updateChip();
      focusHeading(contentElement.querySelector('.va-section-heading'));
      announce('Section ' + (index + 1) + ' of ' + flat.length + ': ' + entry.section.heading);
    }
    function go(target) {
      var clamped = Math.max(0, Math.min(target, flat.length - 1));
      if (clamped === index) {
        return;
      }
      index = clamped;
      render();
    }
    prev.addEventListener('click', function () {
      go(index - 1);
    });
    next.addEventListener('click', function () {
      go(index + 1);
    });
    navigation = function (direction) {
      go(index + direction);
    };
    render();
  }

  function bootScenario() {
    var nodesById = {};
    data.nodes.forEach(function (node) {
      nodesById[node.id] = node;
    });
    var scenario = state.scenario;
    if (!Array.isArray(scenario.path)) {
      scenario.path = [];
    }
    if (nodesById[scenario.nodeId] === undefined) {
      scenario.nodeId = data.start;
      scenario.score = 0;
      scenario.completed = false;
      scenario.path = [];
    }
    rootElement.appendChild(buildHeader({ title: data.title, summary: data.brief, onReset: resetAllProgress }));
    var breadcrumb = el('nav', 'va-breadcrumb');
    breadcrumb.setAttribute('aria-label', 'Path');
    var trail = el('ol', '');
    breadcrumb.appendChild(trail);
    rootElement.appendChild(breadcrumb);
    contentElement = el('main', 'va-content');
    rootElement.appendChild(contentElement);
    function updateChip() {
      var maxScore = typeof config.maxScore === 'number' ? config.maxScore : 0;
      chipElement.textContent = maxScore > 0 ? 'Score ' + scenario.score + ' of ' + maxScore : 'Score ' + scenario.score;
    }
    function updateTrail() {
      trail.textContent = '';
      scenario.path.forEach(function (nodeId, pathIndex) {
        var node = nodesById[nodeId];
        if (node === undefined) {
          return;
        }
        var item = el('li', '');
        if (pathIndex > 0) {
          var separator = textEl('span', 'va-breadcrumb-separator', ' / ');
          separator.setAttribute('aria-hidden', 'true');
          item.appendChild(separator);
        }
        item.appendChild(document.createTextNode(node.heading));
        trail.appendChild(item);
      });
    }
    function showNode(nodeId, isAdvance) {
      var node = nodesById[nodeId];
      if (node === undefined) {
        return;
      }
      scenario.nodeId = node.id;
      if (scenario.path.length === 0) {
        scenario.path = [node.id];
      } else if (isAdvance === true && scenario.path.indexOf(node.id) === -1) {
        scenario.path.push(node.id);
      }
      var container = el('section', 'va-scenario');
      var headingId = 'va-node-' + node.id;
      var heading = textEl('h2', 'va-node-heading', node.heading);
      heading.id = headingId;
      heading.setAttribute('tabindex', '-1');
      container.setAttribute('aria-labelledby', headingId);
      container.appendChild(heading);
      if (Array.isArray(node.blocks)) {
        container.appendChild(renderSectionBlocks(node.blocks));
      }
      if (node.kind === 'end') {
        if (scenario.completed !== true) {
          scenario.score += typeof node.score === 'number' ? node.score : 0;
          scenario.completed = true;
        }
        var maxScore = typeof config.maxScore === 'number' ? config.maxScore : 0;
        var scoreLine = 'Final score: ' + scenario.score;
        if (maxScore > 0) {
          var percent = percentOf(scenario.score, maxScore);
          scoreLine += ' of ' + maxScore + ' points (' + percent + '%)';
          if (typeof config.masteryPercentage === 'number') {
            var passed = scenario.score * 100 >= config.masteryPercentage * maxScore;
            scoreLine += passed ? ' — passed' : ' — not passed yet';
          }
        }
        container.appendChild(textEl('p', 'va-scenario-score', scoreLine));
        var restartButton = buttonEl('Restart scenario', 'va-button');
        restartButton.addEventListener('click', resetAllProgress);
        container.appendChild(restartButton);
      } else {
        var list = el('ul', 'va-choices');
        var choiceButtons = [];
        (node.choices ?? []).forEach(function (choice) {
          var item = el('li', '');
          var choiceButton = buttonEl(choice.label, 'va-button va-choice');
          choiceButton.setAttribute('data-choice', choice.id);
          choiceButton.addEventListener('click', function () {
            choiceButtons.forEach(function (other) {
              other.disabled = true;
            });
            scenario.score += typeof choice.score === 'number' ? choice.score : 0;
            persist();
            var feedback = el('div', 'va-feedback');
            feedback.setAttribute('role', 'status');
            var message = typeof choice.feedback === 'string' ? choice.feedback : 'Choice recorded.';
            feedback.appendChild(textEl('p', 'va-feedback-text', message));
            var continueButton = buttonEl('Continue', 'va-button va-button-primary');
            continueButton.addEventListener('click', function () {
              showNode(choice.next, true);
            });
            feedback.appendChild(continueButton);
            container.appendChild(feedback);
            updateChip();
            focusHeading(continueButton);
            announce(message + ' Score ' + scenario.score + '.');
          });
          item.appendChild(choiceButton);
          list.appendChild(item);
          choiceButtons.push(choiceButton);
        });
        container.appendChild(list);
      }
      setContent(container);
      persist();
      updateChip();
      updateTrail();
      focusHeading(contentElement.querySelector('.va-node-heading'));
      announce(node.heading);
    }
    showNode(scenario.nodeId, false);
  }

  function bootQuiz() {
    var questions = data.questions;
    var mastery = typeof config.masteryPercentage === 'number' ? config.masteryPercentage : 80;
    rootElement.appendChild(buildHeader({ title: data.title, summary: data.summary, onReset: resetAllProgress }));
    contentElement = el('main', 'va-content');
    rootElement.appendChild(contentElement);
    function updateChip(score) {
      chipElement.textContent = 'Score ' + score.points + ' of ' + score.maxPoints + ' points';
    }
    setContent(renderQuizGroup(questions, 'artifact', mastery, config.allowRetry !== false, 'Questions', 'h2', updateChip));
  }

  function resetAllProgress() {
    state.sectionsVisited = {};
    state.blocks = {};
    state.scenario = { nodeId: '', score: 0, completed: false, path: [] };
    state.quiz = {};
    persist();
    restart();
  }

  function restart() {
    while (rootElement.firstChild !== null) {
      rootElement.removeChild(rootElement.firstChild);
    }
    panelElement = null;
    boot();
  }

  function boot() {
    navigation = null;
    announcerElement = el('div', 'va-visually-hidden');
    announcerElement.setAttribute('role', 'status');
    announcerElement.setAttribute('aria-live', 'polite');
    rootElement.appendChild(announcerElement);
    if (config.mode === 'lesson') {
      bootLesson();
      return;
    }
    if (config.mode === 'book') {
      bootBook();
      return;
    }
    if (config.mode === 'scenario') {
      bootScenario();
      return;
    }
    if (config.mode === 'quiz') {
      bootQuiz();
    }
  }

  document.addEventListener('keydown', function (event) {
    if (navigation === null || event.defaultPrevented === true || isTextEntry(event.target)) {
      return;
    }
    if (event.key === 'ArrowRight') {
      navigation(1);
    } else if (event.key === 'ArrowLeft') {
      navigation(-1);
    }
  });

  boot();
})();`;
