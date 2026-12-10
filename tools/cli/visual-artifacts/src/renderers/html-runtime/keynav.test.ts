import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

import { EDITABLE_TARGET_GUARD_JS, KEYNAV_RUNTIME_JS } from './keynav';

const RUNTIME = `var VA = {};\n${KEYNAV_RUNTIME_JS}`;

function openKeynav(): { dom: JSDOM; document: Document } {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'outside-only',
  });
  dom.window.eval(RUNTIME);
  return { dom, document: dom.window.document };
}

function registerCountingHandler(dom: JSDOM): void {
  dom.window.eval(`
    window.__handled = 0;
    VA.onKey(function (event) {
      window.__handled += 1;
      event.preventDefault();
    });
  `);
}

function keydownFrom(
  dom: JSDOM,
  element: Element,
  key: string,
  modifiers: { altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = {},
): KeyboardEvent {
  const event = new dom.window.KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...modifiers,
  });
  element.dispatchEvent(event);
  return event;
}

function handledCount(dom: JSDOM): number {
  return dom.window.eval('window.__handled') as number;
}

describe('keynav runtime editable target guard', () => {
  it('runs single character shortcuts when no element holds focus', () => {
    const { dom, document } = openKeynav();
    registerCountingHandler(dom);
    const event = keydownFrom(dom, document.body, 'j');
    expect(handledCount(dom)).toBe(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('runs single character shortcuts while a button or non-entry element holds focus', () => {
    const { dom, document } = openKeynav();
    registerCountingHandler(dom);
    const button = document.createElement('button');
    document.body.appendChild(button);
    keydownFrom(dom, button, 'k');
    expect(handledCount(dom)).toBe(1);
  });

  it('ignores single character shortcuts on text entry elements and leaves their keys untouched', () => {
    const { dom, document } = openKeynav();
    registerCountingHandler(dom);
    const targets = ['input', 'textarea', 'select'].map((tag) => {
      const element = document.createElement(tag);
      document.body.appendChild(element);
      return element;
    });
    for (const target of targets) {
      const event = keydownFrom(dom, target, 'j');
      expect(handledCount(dom), target.tagName).toBe(0);
      expect(event.defaultPrevented, target.tagName).toBe(false);
    }
  });

  it('ignores single character shortcuts on contenteditable targets', () => {
    const { dom } = openKeynav();
    const treatedAsEditable = dom.window.eval(
      `vaIsEditableTarget({ tagName: 'DIV', isContentEditable: true })`,
    ) as boolean;
    expect(treatedAsEditable).toBe(true);
  });

  it('treats non editable and absent targets as shortcut eligible', () => {
    const { dom } = openKeynav();
    expect(
      dom.window.eval(
        `vaIsEditableTarget({ tagName: 'BUTTON', isContentEditable: false })`,
      ),
    ).toBe(false);
    expect(dom.window.eval('vaIsEditableTarget(null)')).toBe(false);
    expect(dom.window.eval('vaIsEditableTarget(undefined)')).toBe(false);
  });

  it('does not register shortcuts when a modifier key is held', () => {
    const { dom, document } = openKeynav();
    registerCountingHandler(dom);
    for (const modifiers of [
      { altKey: true },
      { ctrlKey: true },
      { metaKey: true },
    ]) {
      keydownFrom(dom, document.body, 'j', modifiers);
      expect(handledCount(dom), JSON.stringify(modifiers)).toBe(0);
    }
  });
});

describe('keynav runtime script composition', () => {
  it('defines the editable target guard before VA.onKey', () => {
    expect(EDITABLE_TARGET_GUARD_JS).toContain('function vaIsEditableTarget');
    const { dom } = openKeynav();
    expect(dom.window.eval('typeof vaIsEditableTarget')).toBe('function');
    expect(dom.window.eval('typeof VA.onKey')).toBe('function');
  });
});
