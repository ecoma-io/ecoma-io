import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';

import { Field, FieldDescription, FieldError, FieldLabel } from '../index';

// Composite chứa state đăng ký id qua side-effect mount: unmount tự động
// sau mỗi test để id context không rò rỉ giữa các test.
enableAutoUnmount(afterEach);

// Composition tiêu chuẩn của consumer: control nhận id/describedBy qua slot
// scope, đúng pattern được tài liệu hóa (v-bind="field" của consumer).
const mountField = (
  props: Record<string, unknown> = {},
  parts?: { description?: string; error?: string },
) =>
  mount(
    {
      setup() {
        return () =>
          h(Field, props, {
            default: (scope: { id: string; describedBy?: string }) => [
              h(FieldLabel, () => 'Tên'),
              h('input', {
                id: scope.id,
                'aria-describedby': scope.describedBy,
              }),
              parts?.description
                ? h(FieldDescription, () => parts.description)
                : null,
              parts?.error ? h(FieldError, { error: parts.error }) : null,
            ],
          });
      },
    },
    { attachTo: document.body },
  );

// Guard ra khỏi test body (vitest/no-conditional-in-test chỉ quét thân `it`).
const requireDefined = <T>(value: T | null | undefined, missing: string): T => {
  if (value === null || value === undefined) {
    throw new Error(missing);
  }
  return value;
};

describe('Field', () => {
  it('renders a composite root div', () => {
    const wrapper = mountField();
    expect(wrapper.find('div').exists()).toBe(true);
  });

  it('generates one id shared by label[for] and control', () => {
    mountField();
    const htmlFor = document.querySelector('label')?.getAttribute('for');
    const inputId = document.querySelector('input')?.getAttribute('id');
    expect(htmlFor).toBeTruthy();
    expect(inputId).toBe(htmlFor);
  });

  it('keeps ids distinct across two fields on one page', () => {
    mount(
      {
        setup() {
          return () => [
            h(Field, () => [h(FieldLabel, () => 'A')]),
            h(Field, () => [h(FieldLabel, () => 'B')]),
          ];
        },
      },
      { attachTo: document.body },
    );
    const forAttrs = Array.from(document.querySelectorAll('label')).map(
      (label) => label.getAttribute('for'),
    );
    expect(forAttrs).toHaveLength(2);
    const [first, second] = forAttrs as [string, string];
    expect(first).not.toBe(second);
  });

  it('lets a consumer-supplied id prop override the generated id', () => {
    mountField({ id: 'custom-field' });
    expect(document.querySelector('label')?.getAttribute('for')).toBe(
      'custom-field',
    );
    expect(document.querySelector('input')?.getAttribute('id')).toBe(
      'custom-field',
    );
  });

  it('renders no error markup when there is no error', () => {
    mountField();
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('renders error with role=alert and an id derived from the field id', () => {
    mountField({}, { error: 'Trường bắt buộc' });
    const alert = document.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    const htmlFor = document.querySelector('label')?.getAttribute('for');
    expect(alert?.getAttribute('id')).toBe(`${htmlFor}-error`);
  });

  it('composes aria-describedby with description then error, in that order', async () => {
    mountField({}, { description: 'Định dạng số điện thoại', error: 'Sai' });
    // Đăng ký id của phần tử con kích hoạt lại describedBy qua một lần
    // render thêm, nên đợi nextTick trước khi đọc attr.
    await nextTick();
    const describedBy = requireDefined(
      document.querySelector('input')?.getAttribute('aria-describedby'),
      'field must compose aria-describedby',
    );
    const [first, second] = describedBy.split(' ') as [string, string];
    expect(document.getElementById(first)?.textContent).toBe(
      'Định dạng số điện thoại',
    );
    expect(document.getElementById(second)?.textContent.trim()).toBe('Sai');
  });

  it('clears the error and drops its id from describedby reactively', async () => {
    const wrapper = mount(
      defineComponent({
        setup() {
          const error = ref<string | undefined>('Sai định dạng');
          return { error };
        },
        render() {
          return h(
            Field,
            { invalid: true },
            {
              default: (scope: { id: string; describedBy?: string }) => [
                h(FieldLabel, () => 'Email'),
                h('input', {
                  id: scope.id,
                  'aria-describedby': scope.describedBy,
                }),
                // setup() trả ref; trong render() `this.error` đã được Vue
                // unwrap thành giá trị (không phải ref).
                h(FieldError, {
                  error: (this as unknown as { error?: string }).error,
                }),
                h(
                  'button',
                  {
                    type: 'button',
                    onClick: () => {
                      const vm = this as unknown as {
                        error?: string;
                      };
                      vm.error = undefined;
                    },
                  },
                  'Xoá lỗi',
                ),
              ],
            },
          );
        },
      }),
      { attachTo: document.body },
    );
    await nextTick();
    expect(wrapper.find('input').attributes('aria-describedby')).toContain(
      '-error',
    );
    await wrapper.find('button').trigger('click');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    // describedBy rỗng → attr bị gỡ hẳn (undefined là giá trị hợp lệ khi
    // không còn description nào khác); assert attr không chứa error id.
    const cleared = wrapper.find('input').attributes('aria-describedby');
    expect(cleared ?? '').not.toContain('-error');
  });

  it('unregisters the error id when FieldError unmounts', async () => {
    const wrapper = mount(
      defineComponent({
        setup() {
          const show = ref(true);
          return { show };
        },
        render() {
          const vm = this as unknown as { show: boolean };
          return h(
            Field,
            {},
            {
              default: (scope: { id: string; describedBy?: string }) => [
                h('input', {
                  id: scope.id,
                  'aria-describedby': scope.describedBy,
                }),
                vm.show ? h(FieldError, { error: 'Lỗi tạm thời' }) : null,
                h(
                  'button',
                  {
                    type: 'button',
                    onClick: () => {
                      vm.show = false;
                    },
                  },
                  'Gỡ lỗi',
                ),
              ],
            },
          );
        },
      }),
      { attachTo: document.body },
    );
    await nextTick();
    expect(wrapper.find('input').attributes('aria-describedby')).toContain(
      '-error',
    );
    await wrapper.find('button').trigger('click');
    const unregistered = wrapper.find('input').attributes('aria-describedby');
    expect(unregistered ?? '').not.toContain('-error');
  });

  it('exposes invalid state through the slot scope', () => {
    const seen: boolean[] = [];
    mount(
      {
        setup() {
          return () =>
            h(
              Field,
              { invalid: true },
              {
                default: (scope: { invalid: boolean }) => {
                  seen.push(scope.invalid);
                  return null;
                },
              },
            );
        },
      },
      { attachTo: document.body },
    );
    expect(seen.includes(true)).toBe(true);
  });

  it('throws an English error when a part is used outside Field', () => {
    expect(() => mount(FieldLabel, { slots: { default: 'Orphan' } })).toThrow(
      /must be used inside a Field component/,
    );
  });
});
