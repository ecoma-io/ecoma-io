// Stories của sound foundation: playground phát từng preset thật trong
// browser + enforcement cơ bản (mỗi preset click thật phải lập lịch
// oscillator; AudioContext lifecycle chi tiết nằm ở unit test của sound.ts).
// Cùng cấu trúc với motion.stories.ts: play function assert hành vi trình
// duyệt thay vì đọc source để kết luận.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { h } from 'vue';
import { playSound, soundPresetNames } from './sound';

const meta = {
  title: 'Foundation/Sound',
  parameters: { layout: 'padded' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

// Nút bấm thật (không phải Button primitive vì foundation không phụ thuộc
// component): click là user activation cho AudioContext.
const presetButton = (name: string) =>
  h(
    'button',
    {
      type: 'button',
      'data-testid': `preset-${name}`,
      class:
        'rounded-md border border-border bg-secondary px-3 py-1.5 text-sm duration-standard ease-standard transition-colors',
      onClick: () => {
        playSound(name as (typeof soundPresetNames)[number]);
      },
    },
    [`playSound('${name}')`],
  );

export const SoundPresets: Story = {
  render: () =>
    h('div', { class: 'flex flex-wrap gap-2 p-2' }, [
      ...soundPresetNames.map((name) => presetButton(name)),
    ]),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const proto = window.AudioContext.prototype;
    const original = proto.createOscillator.bind(proto);
    // Bộ đếm qua object property: require-atomic-updates cấm biến local
    // reassign qua closure sau await; property không chịu rule này.
    const counter = { scheduled: 0 };
    proto.createOscillator = function patchedCreateOscillator() {
      counter.scheduled += 1;
      return original();
    };
    // Chờ 70ms trước mỗi click để thoát cửa sổ throttle 60ms/preset mà
    // những story Button trước đó (click) có thể đã ghi.
    const settle = () =>
      new Promise((resolve) => {
        setTimeout(resolve, 70);
      });
    try {
      for (const name of soundPresetNames) {
        const before = counter.scheduled;
        await settle();
        await userEvent.click(canvas.getByTestId(`preset-${name}`));
        await expect(counter.scheduled).toBeGreaterThan(before);
      }
    } finally {
      proto.createOscillator = original;
    }
  },
};
