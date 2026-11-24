import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { darkThemeClassName, lightThemeClassName } from './theme-modes';

const tokensCss = readFileSync(
  new URL('../styles/tokens.css', import.meta.url),
  'utf8',
);
const themeCss = readFileSync(
  new URL('../styles/theme.css', import.meta.url),
  'utf8',
);

describe('theme modes CSS contract', () => {
  it('scopes light values on :root and the light class in tokens.css', () => {
    // `.light` cho phép subtree quay về giá trị light ngay cả dưới `.dark`,
    // điều kiện để browser test assert song song hai theme độc lập với toolbar.
    expect(tokensCss).toContain(`:root,\n.${lightThemeClassName} {`);
  });

  it('matches the .dark selector in tokens.css', () => {
    expect(tokensCss).toContain(`.${darkThemeClassName} {`);
  });

  it('matches the @custom-variant dark selector in theme.css', () => {
    expect(themeCss).toContain(
      `@custom-variant dark (&:where(.${darkThemeClassName}, .${darkThemeClassName} *));`,
    );
  });
});
