import { describe, expect, it } from 'vitest';

import * as pluginIndex from '../index';
import { createNodes } from '../src/graph/create-nodes';

describe('index', () => {
  it('re-exports the plugin entry points', () => {
    expect(pluginIndex.createNodes).toBe(createNodes);
  });
});
