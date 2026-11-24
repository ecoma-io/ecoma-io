import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { h } from 'vue';

import { Dialog, DialogClose, dialogContentVariants } from '../index';

// Mount có attachTo + portal teleport ra body: unmount tự động sau mỗi test
// để trigger/document query không đụng mount cũ.
enableAutoUnmount(afterEach);

const mountDialog = (extra?: Record<string, unknown>) =>
  mount(
    {
      setup() {
        return () =>
          h(
            Dialog,
            { title: 'Xoá tài khoản', ...extra },
            {
              trigger: () => [h('button', { type: 'button' }, 'Mở')],
              default: () => [h('p', 'Nội dung hộp thoại')],
              footer: () => [
                // asChild: gắn hành vi close lên nút của consumer, không lồng
                // button trong button (HTML sai, axe flags nested-interactive).
                h(DialogClose, { asChild: true }, () =>
                  h(
                    'button',
                    { type: 'button', 'data-testid': 'dialog-close' },
                    'Đóng',
                  ),
                ),
              ],
            },
          );
      },
    },
    { attachTo: document.body },
  );

const openDialog = async (wrapper: ReturnType<typeof mountDialog>) => {
  await wrapper.find('button').trigger('click');
  await new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
};

// Guard ra khỏi test body (vitest/no-conditional-in-test chỉ quét thân `it`).
const requireDefined = <T>(value: T | null | undefined, missing: string): T => {
  if (value === null || value === undefined) {
    throw new Error(missing);
  }
  return value;
};

describe('Dialog', () => {
  it('renders the trigger and no dialog markup while closed', () => {
    const wrapper = mountDialog();
    expect(wrapper.find('button').exists()).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('opens on trigger click and exposes role=dialog with title name', async () => {
    const wrapper = mountDialog();
    await openDialog(wrapper);
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const titleId = requireDefined(
      dialog?.getAttribute('aria-labelledby'),
      'dialog must reference its title via aria-labelledby',
    );
    expect(document.getElementById(titleId)?.textContent).toBe('Xoá tài khoản');
  });

  it('closes on close-button click and emits update:open=false', async () => {
    const events: boolean[] = [];
    const wrapper = mountDialog({
      'onUpdate:open': (value: boolean) => events.push(value),
    });
    await openDialog(wrapper);
    const close = requireDefined(
      document.querySelector<HTMLElement>('[data-testid="dialog-close"]'),
      'footer must render the close button',
    );
    close.click();
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(events.includes(false)).toBe(true);
  });

  it('renders the description and aria-describedby when provided', async () => {
    const wrapper = mountDialog({
      description: 'Hành động này không thể hoàn tác',
    });
    await openDialog(wrapper);
    const dialog = document.querySelector('[role="dialog"]');
    const describedBy = requireDefined(
      dialog?.getAttribute('aria-describedby'),
      'dialog must reference its description',
    );
    expect(document.getElementById(describedBy)?.textContent).toBe(
      'Hành động này không thể hoàn tác',
    );
  });

  it('omits aria-describedby when no description is provided', async () => {
    const wrapper = mountDialog();
    await openDialog(wrapper);
    expect(
      document
        .querySelector('[role="dialog"]')
        ?.getAttribute('aria-describedby') ?? null,
    ).toBeNull();
  });

  it('applies content variant classes and merges consumer class', async () => {
    const wrapper = mountDialog({ class: 'custom-dialog' });
    await openDialog(wrapper);
    const dialog = document.querySelector('[role="dialog"]');
    expect(Array.from(dialog?.classList ?? [])).toEqual(
      expect.arrayContaining(dialogContentVariants().split(' ')),
    );
    expect(dialog?.classList.contains('custom-dialog')).toBe(true);
  });

  it('respects controlled open prop', async () => {
    mountDialog({ open: true });
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });
});
