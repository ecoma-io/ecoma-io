import { withThemeByClassName } from '@storybook/addon-themes';
import {
  darkThemeClassName,
  lightThemeClassName,
} from '@workspace/ui-foundation';
import './preview.css';
import type { Preview } from '@storybook/vue3-vite';

const preview: Preview = {
  parameters: {
    // axe chạy trong vitest browser mode cho mọi story; phát hiện violation
    // là fail test (CI đỏ), ngoài ra addon-a11y vẫn hiển thị chi tiết trong
    // panel khi duyệt stories thủ công.
    a11y: { test: 'error' },
    layout: 'centered',
    docs: {
      // Code panel (tab "Code" ở story view): snippet do docgen server
      // của SB11 sinh sẵn (template Vue từ template-object stories).
      // source 'dynamic': render 0-param nên __isArgsStory = false; không có
      // flag này useCode bỏ qua service snippet và rơi về originalSource.
      codePanel: true,
      source: { type: 'dynamic' },
    },
    backgrounds: {
      default: 'light',
      values: [
        // Giá trị var() nên token luôn khớp Foundation, kể cả khi token đổi.
        { name: 'light', value: 'var(--ecoma-color-background)' },
        { name: 'dark', value: 'var(--ecoma-color-background)' },
      ],
    },
  },
  decorators: [
    // Light/dark qua class trên <html> của iframe, khớp selector `:root,
    // .light` và `.dark` của tokens.css và @custom-variant dark của
    // Foundation. Light cũng đặt class tường minh: phần tử mang `.light` giữ
    // giá trị light kể cả khi tổ tiên mang `.dark`, nên section test gắn nhãn
    // light tính đúng giá trị light bất kể toolbar chọn theme nào.
    withThemeByClassName({
      themes: { light: lightThemeClassName, dark: darkThemeClassName },
      defaultTheme: 'light',
    }),
  ],
};

export default preview;
