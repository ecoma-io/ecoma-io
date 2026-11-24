import { describe, expect, it } from 'vitest';

import * as surface from './index';
import {
  RadioGroup,
  RadioGroupItem,
  radioGroupDotVariants,
  radioGroupIndicatorVariants,
  radioGroupItemVariants,
} from './lib';

describe('public surface', () => {
  it('exports the group, item and variants from the single public entry', () => {
    expect(surface.RadioGroup).toBe(RadioGroup);
    expect(surface.RadioGroupItem).toBe(RadioGroupItem);
    expect(surface.radioGroupItemVariants).toBe(radioGroupItemVariants);
    expect(surface.radioGroupDotVariants).toBe(radioGroupDotVariants);
    expect(surface.radioGroupIndicatorVariants).toBe(
      radioGroupIndicatorVariants,
    );
  });
});
