import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, onMounted } from 'vue';

import {
  ToastProvider,
  toastCloseVariants,
  toastRootVariants,
  toastViewportVariants,
  useToast,
} from './index';

// AutoAdd: con của provider (để inject được useToast), tự bắn một toast
// khi mount, fixture thay cho nút "Save" của app thật.
const AutoAdd = defineComponent({
  props: {
    title: { type: String, required: true },
    description: { type: String, default: undefined },
    status: { type: String, default: undefined },
  },
  setup(props) {
    const toast = useToast();
    onMounted(() => {
      toast.add({
        title: props.title,
        description: props.description,
        status: props.status,
      });
    });
    return () => null;
  },
});

// Provider duration ngắn (50ms) để auto-dismiss test chạy trên timer thật,
// không cần fake timers.
const ProviderFixture = defineComponent({
  components: { ToastProvider, AutoAdd },
  props: {
    duration: { type: Number, default: 50 },
    toasts: { type: Array, default: () => [] },
  },
  template: `
    <div data-testid="root">
      <ToastProvider :duration="duration" data-testid="provider">
        <AutoAdd
          v-for="(item, index) in toasts"
          :key="index"
          :title="item.title"
          :description="item.description"
          :status="item.status"
        />
      </ToastProvider>
    </div>
  `,
});

// Flush event loop để reka store + presence kịp render (setTimeout 0).
const FLUSH = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

async function waitFor(predicate: () => boolean, attempts = 20) {
  for (let i = 0; i < attempts; i += 1) {
    if (predicate()) {
      return;
    }
    await FLUSH();
  }
}

// enableAutoUnmount gỡ provider sau mỗi test để store không rò rỉ sang
// test sau (viewport render inline trong wrapper).
enableAutoUnmount(afterEach);

describe('Toast composition', () => {
  it('renders the viewport region with no toasts initially', () => {
    const wrapper = mount(ProviderFixture);

    // Cấu trúc viewport của reka: DIV role=region (aria-label + tabindex,
    // pointer-events:none khi rỗng) bọc OL danh sách toast.
    const region = wrapper.find('[role="region"]');
    expect(region.exists()).toBe(true);
    expect(region.element.tagName).toBe('DIV');
    expect(region.attributes('aria-label')).toBe('Notifications (F8)');
    expect(region.attributes('tabindex')).toBe('-1');
    const list = region.find('ol');
    expect(list.exists()).toBe(true);
    for (const cls of toastViewportVariants().split(' ')) {
      expect(list.classes()).toContain(cls);
    }
    expect(wrapper.findAll('li')).toHaveLength(0);
  });

  it('shows a toast with title, description, and close button after add', async () => {
    const wrapper = mount(ProviderFixture, {
      props: {
        toasts: [
          {
            title: 'Đã lưu',
            description: 'Bản ghi cập nhật thành công',
          },
        ],
      },
    });
    await FLUSH();

    const items = wrapper.findAll('li');
    expect(items).toHaveLength(1);
    expect(items[0]?.text()).toContain('Đã lưu');
    expect(items[0]?.text()).toContain('Bản ghi cập nhật thành công');
    // Item đang mở + nút close có accessible name "Close".
    expect(items[0]?.attributes('data-state')).toBe('open');
    expect(items[0]?.find('button').text()).toContain('Close');
  });

  it('renders the status icon only for success/error toasts', async () => {
    const wrapper = mount(ProviderFixture, {
      props: {
        toasts: [
          { title: 'OK', status: 'success' },
          { title: 'Lỗi', status: 'error' },
          { title: 'Trung tính', status: 'pending' },
        ],
      },
    });
    await FLUSH();

    const items = wrapper.findAll('li');
    expect(items).toHaveLength(3);
    // 2 item có icon trạng thái + 3 nút close (icon X mỗi nút) = 5 svg.
    const svgs = wrapper.findAll('li svg');
    expect(svgs).toHaveLength(5);
  });

  it('applies the root and close variant class contracts', async () => {
    const wrapper = mount(ProviderFixture, {
      props: { toasts: [{ title: 'Thông báo' }] },
    });
    await FLUSH();

    const item = wrapper.find('li');
    const itemClasses = item.classes();
    for (const cls of toastRootVariants().split(' ')) {
      expect(itemClasses).toContain(cls);
    }
    // Motion contract: enter + exit gate motion-safe.
    expect(toastRootVariants()).toContain(
      'motion-safe:data-[state=open]:animate-ecoma-fade-in',
    );
    expect(toastRootVariants()).toContain(
      'motion-safe:data-[state=closed]:animate-ecoma-fade-out',
    );

    const closeClasses = item.find('button').classes();
    for (const cls of toastCloseVariants().split(' ')) {
      expect(closeClasses).toContain(cls);
    }
  });

  it('closes on close-button click', async () => {
    const wrapper = mount(ProviderFixture, {
      props: { toasts: [{ title: 'Đóng thủ công' }] },
    });
    await FLUSH();
    expect(wrapper.findAll('li')).toHaveLength(1);

    await wrapper.find('li button').trigger('click');
    // reka xóa item khỏi store sau khi presence gỡ (không animation trong
    // happy-dom → gỡ tức thời nhưng vẫn cần vài flush).
    await waitFor(() => wrapper.findAll('li').length === 0);
    expect(wrapper.findAll('li')).toHaveLength(0);
  });

  it('auto-dismisses after the provider duration', async () => {
    const wrapper = mount(ProviderFixture, {
      props: { toasts: [{ title: 'Tự tắt' }] },
    });
    await FLUSH();
    expect(wrapper.findAll('li')).toHaveLength(1);

    // duration=50ms của provider + biên cho event loop.
    await waitFor(() => wrapper.findAll('li').length === 0, 60);
    expect(wrapper.findAll('li')).toHaveLength(0);
  });
});
