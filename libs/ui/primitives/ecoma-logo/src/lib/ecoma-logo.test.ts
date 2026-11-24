import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { ECOMA_LOGO_HORIZONTAL_SVG_URL, EcomaLogo } from '../index';
import {
  ECOMA_LOGO_MARK_PATH,
  ECOMA_LOGO_VIEWBOX,
  ECOMA_LOGO_WORDMARK_PATH,
} from './logo-artwork';

/**
 * Nội dung file artwork nguồn: nguồn sự thật của HÌNH HỌC logo. Đọc bằng
 * `resolve` + `import.meta.dirname` chứ không `new URL(..., import.meta.url)`:
 * Vitest chạy trong environment DOM nên `import.meta.url` không phải scheme
 * `file:` và `fileURLToPath` ném `TypeError: The URL must be of scheme file`.
 * `readFileSync` ở đây chạy ở **test time** trên Node.
 */
const SOURCE_SVG = readFileSync(
  resolve(import.meta.dirname, '../assets/ecoma-logo-horizontal.svg'),
  'utf8',
);

describe('EcomaLogo', () => {
  it('renders an inline svg rather than an img element', () => {
    // Inline `<svg>` là điều kiện để logo đi theo design token: `<img>` khoá
    // artwork trong tài liệu riêng nên `fill` bị nướng thành hex, CSS trang
    // không chạm vào được. Quay lại `<img>` là mất khả năng đổi màu.
    const wrapper = mount(EcomaLogo);

    expect(wrapper.find('svg').exists()).toBe(true);
    expect(wrapper.find('img').exists()).toBe(false);
  });

  it('colors the mark with the brand token and the wordmark with the foreground token', () => {
    // Token-driven color là cả lý do của việc render inline. Mark theo
    // `fill-brand-primary` (`--color-brand-primary`, #006AFF, xanh thương
    // hiệu, không đổi theo theme), wordmark theo `fill-foreground`
    // (`--color-foreground`, màu chữ chính, đảo theo light/dark) thay cho
    // `#161616` của artwork gốc vốn gần như tịt trên nền tối.
    const wrapper = mount(EcomaLogo);

    const [mark, wordmark] = wrapper.findAll('path');
    expect(mark?.classes()).toContain('fill-brand-primary');
    expect(wordmark?.classes()).toContain('fill-foreground');
  });

  it('draws the artwork with the source viewBox and both source paths', () => {
    const wrapper = mount(EcomaLogo);

    const svg = wrapper.find('svg');
    expect(svg.attributes('viewBox')).toBe(ECOMA_LOGO_VIEWBOX);
    const [mark, wordmark] = wrapper.findAll('path');
    expect(mark?.attributes('d')).toBe(ECOMA_LOGO_MARK_PATH);
    expect(wordmark?.attributes('d')).toBe(ECOMA_LOGO_WORDMARK_PATH);
  });

  it('groups each path so CSS can address the mark and wordmark separately', () => {
    // RTL dịch chuyển từng nửa logo bằng CSS trên hai `<g>`; selector của
    // `<style scoped>` trỏ vào `g.ecoma-logo-mark` / `g.ecoma-logo-wordmark`,
    // nên cấu trúc này là hợp đồng của CSS: đổi tên class group mà quên style
    // (hoặc ngược lại) làm RTL câm lặng. Mỗi group chứa đúng một path để phép
    // dịch không lôi theo nửa còn lại.
    const wrapper = mount(EcomaLogo);

    const markGroup = wrapper.find('g.ecoma-logo-mark');
    const wordmarkGroup = wrapper.find('g.ecoma-logo-wordmark');
    expect(markGroup.exists()).toBe(true);
    expect(wordmarkGroup.exists()).toBe(true);
    expect(markGroup.findAll('path')).toHaveLength(1);
    expect(wordmarkGroup.findAll('path')).toHaveLength(1);
    expect(markGroup.find('path').classes()).toContain('fill-brand-primary');
    expect(wordmarkGroup.find('path').classes()).toContain('fill-foreground');
  });

  it('carries no transform attribute in the markup itself', () => {
    // Đảo thứ tự RTL là THUẦN CSS (xem `<style scoped>`): markup luôn như nhau
    // ở cả hai hướng, điều kiện để không có hydration mismatch giữa HTML
    // prerender và client. Nếu ai thêm attribute `transform` vào markup thì
    // flip đã không còn là pure CSS nữa.
    const wrapper = mount(EcomaLogo);

    expect(wrapper.html()).not.toContain('transform');
  });

  it('preserves the fill-rule the source artwork relies on', () => {
    // Mark có lỗ hổng kín; bỏ `fill-rule` làm nó đổ thành nét đặc.
    const wrapper = mount(EcomaLogo);

    expect(wrapper.find('path').attributes('fill-rule')).toBe('evenodd');
  });

  it('carries no fill of its own, so the token classes are what color it', () => {
    // Nếu component tự đặt `fill`, attribute đó thắng class `fill-*` của
    // Tailwind (CSS specificity: presentation attribute < class) và logo
    // không còn đổi màu được nữa.
    for (const path of mount(EcomaLogo).findAll('path')) {
      expect(path.attributes('fill')).toBeUndefined();
    }
  });

  it('matches the geometry of the source SVG file exactly', () => {
    // `logo-artwork.ts` chép hai path từ file nguồn. Chép tay là chỗ dễ lệch
    // (đổi artwork mà quên cập nhật module, hoặc ngược lại), và lệch đó
    // không làm hỏng type/test/build nào, chỉ hiện ra khi người dùng nhìn logo
    // méo. Ghim hai bên khớp từng ký tự, cùng phong cách với test ghim asset
    // URL phía dưới.
    const sourcePaths = [
      ...SOURCE_SVG.matchAll(/<path[^>]*\sd="([^"]+)"/gu),
    ].map((match) => match[1] ?? '');

    expect(ECOMA_LOGO_MARK_PATH).toBe(sourcePaths[0]);
    expect(ECOMA_LOGO_WORDMARK_PATH).toBe(sourcePaths[1]);
    expect(ECOMA_LOGO_VIEWBOX).toBe(
      SOURCE_SVG.match(/viewBox="([^"]+)"/u)?.[1],
    );
  });

  it('keeps the viewBox origin intact, because the mark is drawn above y=0', () => {
    // Đỉnh mark nằm ở `y≈-7.6`, tức **trên** origin của viewBox. Đây không
    // phải lỗi làm tròn của exporter: nội dung thật sự vượt biên, nên `min-y`
    // âm là bắt buộc. Ai "dọn" viewBox về `0 0 …` sẽ cắt mất đỉnh mark, và
    // chỉ thấy được bằng mắt, nên test này phải ghim.
    const [, minY] = ECOMA_LOGO_VIEWBOX.split(' ');

    expect(Number(minY)).toBeLessThan(0);
  });

  it('defaults the accessible name to the brand name', () => {
    // `<svg>` không có `alt`, nên accessible name phải đến từ `aria-label`;
    // đây là hợp đồng a11y thay cho `alt` của `<img>`.
    const wrapper = mount(EcomaLogo);

    expect(wrapper.find('svg').attributes('aria-label')).toBe('ecoma.io');
  });

  it('lets the consumer override the accessible name per usage context', () => {
    const wrapper = mount(EcomaLogo, {
      props: { alt: 'Về trang chủ ecoma.io' },
    });

    expect(wrapper.find('svg').attributes('aria-label')).toBe(
      'Về trang chủ ecoma.io',
    );
  });

  it('exposes the logo as an image to assistive technology', () => {
    const wrapper = mount(EcomaLogo);

    // Không có `role="img"` thì AT coi `<svg>` là nhóm graphics trừu tượng và
    // bỏ qua accessible name vừa gán.
    expect(wrapper.find('svg').attributes('role')).toBe('img');
  });

  it('is not an extra tab stop inside the brand link', () => {
    // Logo nằm trong `<a href>` sẵn có; một SVG inline focusable sẽ thêm một
    // tab stop không điều hướng được. `focusable="false"` tắt hành vi đó ở
    // engine/AT cũ vẫn coi inline SVG là focusable.
    const wrapper = mount(EcomaLogo);

    expect(wrapper.find('svg').attributes('focusable')).toBe('false');
  });

  it('falls through extra attributes to the svg root', () => {
    const wrapper = mount(EcomaLogo, {
      attrs: { class: 'h-6 w-auto', 'data-testid': 'brand-logo' },
    });

    const svg = wrapper.find('svg');
    expect(svg.classes()).toContain('ecoma-logo');
    expect(svg.classes()).toContain('h-6');
    expect(svg.classes()).toContain('w-auto');
    expect(svg.attributes('data-testid')).toBe('brand-logo');
  });

  it('keeps the intrinsic size when the consumer passes width attributes', () => {
    // width/height KHÔNG đi qua fallthrough: override một mình một trên hai
    // làm méo artwork. Component tự render kích thước nội tại của artwork
    // (160×46, đúng tỉ lệ viewBox); consumer đổi cỡ bằng CSS; CSS thắng
    // presentation attribute nên class `h-6 w-auto` vẫn hiệu lực.
    const wrapper = mount(EcomaLogo, { attrs: { width: '48', height: '48' } });

    expect(wrapper.find('svg').attributes('width')).toBe('160');
    expect(wrapper.find('svg').attributes('height')).toBe('45.91928251121076');
  });

  it('never lets fallthrough attributes replace the artwork', () => {
    // Artwork là source of truth: nhóm nguồn ảnh bị filter khỏi fallthrough.
    // Consumer vẫn có thể truyền `src`/`srcset` nhưng phải bị bỏ qua chứ
    // không đọng lại trong DOM.
    const wrapper = mount(EcomaLogo, {
      attrs: {
        src: '/replaced.svg',
        srcset: '/replaced-2x.svg 2x',
        imagesrcset: '/replaced.avif 2x',
      },
    });

    const svg = wrapper.find('svg');
    expect(svg.attributes('src')).toBeUndefined();
    expect(svg.attributes('srcset')).toBeUndefined();
    expect(svg.attributes('imagesrcset')).toBeUndefined();
  });

  it('still exports the raw SVG asset URL for consumers that need the file itself', () => {
    // Inline SVG phục vụ hiển thị trong trang; URL asset phục vụ consumer cần
    // **file** logo (Open Graph image, favicon…), hai nhu cầu khác nhau, nên
    // export này được giữ nguyên.
    expect(
      ECOMA_LOGO_HORIZONTAL_SVG_URL.endsWith('ecoma-logo-horizontal.svg'),
    ).toBe(true);
  });

  it('propagates a dynamic class change from the consumer to the svg', async () => {
    // Consumer binding attribute ĐỘNG phải tới được `<svg>` qua fallthrough ở
    // mỗi lần render; fallthrough là đường tùy biến duy nhất của component
    // nên không được phép cache giá trị cũ.
    const wrapper = mount({
      components: { EcomaLogo },
      data: () => ({ cls: '' }),
      template: '<EcomaLogo :class="cls" />',
    });

    expect(wrapper.find('svg').classes()).not.toContain('theme-dark');

    await wrapper.setData({ cls: 'theme-dark' });

    expect(wrapper.find('svg').classes()).toContain('theme-dark');
  });

  it('propagates an aria attribute added after mount', async () => {
    const wrapper = mount({
      components: { EcomaLogo },
      data: () => ({ labelled: false }),
      template: '<EcomaLogo :aria-label="labelled ? \'brand\' : undefined" />',
    });

    expect(wrapper.find('svg').attributes('aria-label')).toBeUndefined();

    await wrapper.setData({ labelled: true });

    expect(wrapper.find('svg').attributes('aria-label')).toBe('brand');
  });

  it('propagates a dynamic style object change', async () => {
    const wrapper = mount({
      components: { EcomaLogo },
      data: () => ({ size: '12px' }),
      template: '<EcomaLogo :style="{ width: size }" />',
    });

    expect(wrapper.find('svg').attributes('style')).toContain('12px');

    await wrapper.setData({ size: '24px' });

    expect(wrapper.find('svg').attributes('style')).toContain('24px');
  });
});
