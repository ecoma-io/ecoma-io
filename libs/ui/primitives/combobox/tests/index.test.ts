import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import {
  Combobox,
  comboboxAnchorVariants,
  comboboxContentVariants,
  comboboxEmptyVariants,
  comboboxInputVariants,
  comboboxItemVariants,
  comboboxTriggerVariants,
} from '../src/lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Combobox).toBe(Combobox);
    expect(surface.comboboxAnchorVariants).toBe(comboboxAnchorVariants);
    expect(surface.comboboxInputVariants).toBe(comboboxInputVariants);
    expect(surface.comboboxTriggerVariants).toBe(comboboxTriggerVariants);
    expect(surface.comboboxContentVariants).toBe(comboboxContentVariants);
    expect(surface.comboboxItemVariants).toBe(comboboxItemVariants);
    expect(surface.comboboxEmptyVariants).toBe(comboboxEmptyVariants);
  });
});
