import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { h } from 'vue';

import { Tooltip, tooltipContentVariants } from '../index';

// Tooltip portal ra body: unmount tự động sau mỗi test để query không đụng
// mount cũ.
enableAutoUnmount(afterEach);

const mountTooltip = (extra?: Record<string, unknown>) =>
  mount(
    {
      setup() {
        return () =>
          h(Tooltip, extra, {
            default: () => [h('button', { type: 'button' }, 'Mẹo')],
            content: () => [h('span', 'Nội dung mẹo')],
          });
      },
    },
    { attachTo: document.body },
  );

// Trigger nhận aria-describedby trỏ tới element mang id contentId của reka
// ngay khi tooltip mở; trả về element đó.
const describedElement = (trigger: Element): Element | null => {
  const id = trigger.getAttribute('aria-describedby');
  return id ? document.getElementById(id) : null;
};

// Guard ra khỏi test body (vitest/no-conditional-in-test chỉ quét thân `it`).
const requireDefined = <T>(value: T | null | undefined, missing: string): T => {
  if (value === null || value === undefined) {
    throw new Error(missing);
  }
  return value;
};

const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 10);
  });

describe('Tooltip', () => {
  it('renders only the trigger with no tooltip while closed', () => {
    const wrapper = mountTooltip();
    const trigger = wrapper.find('button');
    expect(trigger.exists()).toBe(true);
    expect(trigger.attributes('aria-describedby')).toBeUndefined();
    expect(describedElement(trigger.element)).toBeNull();
  });

  it('opens on trigger focus and links content via aria-describedby', async () => {
    const wrapper = mountTooltip();
    const trigger = wrapper.find('button');
    trigger.element.focus();
    await settle();
    const content = describedElement(trigger.element);
    expect(content).not.toBeNull();
    // Container styled là phần tử cha trực tiếp của node mang id.
    expect(content?.parentElement?.textContent).toContain('Nội dung mẹo');
    trigger.element.blur();
    await settle();
  });

  it('closes on Escape key while open', async () => {
    const wrapper = mountTooltip();
    const trigger = wrapper.find('button');
    trigger.element.focus();
    await settle();
    expect(describedElement(trigger.element)).not.toBeNull();
    // Esc dismiss (1.4.13) qua DismissableLayer của reka.
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await settle();
    expect(describedElement(trigger.element)).toBeNull();
  });

  it('closes on blur', async () => {
    const wrapper = mountTooltip();
    const trigger = wrapper.find('button');
    trigger.element.focus();
    await settle();
    expect(describedElement(trigger.element)).not.toBeNull();
    trigger.element.blur();
    await settle();
    expect(describedElement(trigger.element)).toBeNull();
  });

  it('applies content variant classes and merges consumer class', async () => {
    const wrapper = mountTooltip({ class: 'custom-tooltip' });
    const trigger = wrapper.find('button');
    trigger.element.focus();
    await settle();
    const content = describedElement(trigger.element);
    expect(content).not.toBeNull();
    // Variant nằm trên container content, cha trực tiếp của node mang id.
    const container = content?.parentElement;
    const variantSample = requireDefined(
      tooltipContentVariants().split(' ')[0],
      'content variants must not be empty',
    );
    expect(container?.classList.contains(variantSample)).toBe(true);
    // Attrs của consumer (class) merge vào content, không ghi đè variant.
    expect(container?.classList.contains('custom-tooltip')).toBe(true);
    trigger.element.blur();
    await settle();
  });
});
