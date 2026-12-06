import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import { Input, inputVariants } from '../src/lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Input).toBe(Input);
    expect(surface.inputVariants).toBe(inputVariants);
  });
});
