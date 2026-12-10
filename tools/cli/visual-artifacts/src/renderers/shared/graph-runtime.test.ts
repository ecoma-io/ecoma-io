import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { GRAPH_RUNTIME_JS } from './graph-runtime';

function openGraphRuntime(): {
  dom: JSDOM;
  document: Document;
  pageErrors: unknown[];
} {
  const pageErrors: unknown[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error: unknown) => {
    pageErrors.push(error);
  });
  const html = [
    '<!doctype html><html><body>',
    '<div id="va-root"></div>',
    '<script type="application/json" id="va-payload">{}</script>',
    '<input id="va-search" />',
    '<span id="va-count"></span>',
    `<script>${GRAPH_RUNTIME_JS}</script>`,
    '</body></html>',
  ].join('');
  const dom = new JSDOM(html, { runScripts: 'dangerously', virtualConsole });
  return { dom, document: dom.window.document, pageErrors };
}

function keydownFrom(dom: JSDOM, element: Element, key: string): KeyboardEvent {
  const event = new dom.window.KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  });
  element.dispatchEvent(event);
  return event;
}

describe('graph runtime search shortcut target guard', () => {
  it('focuses the search field when / is pressed outside any field', () => {
    const { dom, document, pageErrors } = openGraphRuntime();
    const search = document.querySelector<HTMLInputElement>('#va-search');
    keydownFrom(dom, document.body, '/');
    expect(document.activeElement).toBe(search);
    expect(pageErrors).toEqual([]);
  });

  it('keeps the / shortcut inactive on select targets and leaves the key untouched', () => {
    const { dom, document } = openGraphRuntime();
    const search = document.querySelector<HTMLInputElement>('#va-search');
    const select = document.createElement('select');
    document.body.appendChild(select);
    const event = keydownFrom(dom, select, '/');
    expect(document.activeElement).not.toBe(search);
    expect(event.defaultPrevented).toBe(false);
  });

  it('keeps the / shortcut inactive on text entry targets', () => {
    const { dom, document } = openGraphRuntime();
    const search = document.querySelector<HTMLInputElement>('#va-search');
    const input = document.createElement('textarea');
    document.body.appendChild(input);
    const event = keydownFrom(dom, input, '/');
    expect(document.activeElement).not.toBe(search);
    expect(event.defaultPrevented).toBe(false);
  });
});
