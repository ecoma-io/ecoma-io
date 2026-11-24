import { describe, expect, it } from 'vitest';

import * as surface from './index';
import { Input, inputVariants } from './lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Input).toBe(Input);
    expect(surface.inputVariants).toBe(inputVariants);
  });
});
