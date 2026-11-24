import { describe, expect, it } from 'vitest';

import * as surface from './index';
import { Tooltip, tooltipContentVariants } from './lib';

describe('public surface', () => {
  it('exports the component and variants from the single public entry', () => {
    expect(surface.Tooltip).toBe(Tooltip);
    expect(surface.tooltipContentVariants).toBe(tooltipContentVariants);
  });
});
