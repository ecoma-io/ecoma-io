import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import { Tooltip, tooltipContentVariants } from '../src/lib';

describe('public surface', () => {
  it('exports the component and variants from the single public entry', () => {
    expect(surface.Tooltip).toBe(Tooltip);
    expect(surface.tooltipContentVariants).toBe(tooltipContentVariants);
  });
});
