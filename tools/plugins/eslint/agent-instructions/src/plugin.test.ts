// Import qua public entry để coverage phủ cả index.ts.
import { describe, expect, it } from 'vitest';

import { plugin } from '../index';

describe('plugin', () => {
  it('exposes the plugin meta name', () => {
    expect(plugin.meta.name).toBe('eslint-plugin-agent-instructions');
  });

  it('registers the english-only rule', () => {
    expect(Object.keys(plugin.rules)).toEqual(['english-only']);
  });
});
