import { describe, expect, it } from 'vitest';

import { plugin } from '../index';

describe('plugin', () => {
  it('exposes the plugin meta name', () => {
    expect(plugin.meta.name).toBe('eslint-plugin-tsconfig');
  });

  it('registers the targets-exist rule', () => {
    expect(Object.keys(plugin.rules)).toEqual(['targets-exist']);
  });
});
