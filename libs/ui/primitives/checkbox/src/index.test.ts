import { describe, expect, it } from 'vitest';

import * as surface from './index';
import {
  Checkbox,
  checkboxIconVariants,
  checkboxIndicatorVariants,
  checkboxVariants,
} from './lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Checkbox).toBe(Checkbox);
    expect(surface.checkboxVariants).toBe(checkboxVariants);
    expect(surface.checkboxIconVariants).toBe(checkboxIconVariants);
    expect(surface.checkboxIndicatorVariants).toBe(checkboxIndicatorVariants);
  });
});
