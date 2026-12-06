import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it, vi } from 'vitest';
import { EcomaLogo } from '../index';

/**
 * Hydration: markup SSR phải được client nhận về không **mismatch**; logo
 * thuần CSS/stateless nên markup hai phía giống hệt nhau (đây là điều kiện
 * thiết kế, xem `ecoma-logo.vue`). Test render server thật, gắn HTML đó vào
 * DOM rồi mount client app lên trên; Vue dev-mode cảnh báo hydration
 * mismatch qua console ngay khi có khác biệt, nên mọi warning khớp pattern
 * là fail.
 */
describe('EcomaLogo hydration', () => {
  it('hydrates server-rendered markup without mismatch warnings', async () => {
    const server = createSSRApp({
      render: () => h(EcomaLogo, { alt: 'ecoma.io' }),
    });
    const html = await renderToString(server);

    // Phải parse trong cùng document (createContextualFragment, không phải
    // DOMParser): node sinh từ document khác làm Vue hydration mismatch trên
    // happy-dom. `html` là SSR output tự sinh, không chứa input ngoài.
    const container = document.createElement('div');
    const range = document.createRange();
    range.selectNodeContents(container);
    container.appendChild(range.createContextualFragment(html));
    document.body.appendChild(container);

    const hydrationIssues: string[] = [];
    const capture = (...args: unknown[]) => {
      hydrationIssues.push(args.map(String).join(' '));
    };
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(capture);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(capture);

    try {
      const client = createSSRApp({
        render: () => h(EcomaLogo, { alt: 'ecoma.io' }),
      });
      client.mount(container);
      await Promise.resolve();
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
      container.remove();
    }

    const mismatches = hydrationIssues.filter((issue) =>
      /mismatch|hydration/i.test(issue),
    );
    expect(mismatches).toEqual([]);

    expect(
      container.querySelector('svg[aria-label="ecoma.io"]'),
    ).not.toBeNull();
  });
});
