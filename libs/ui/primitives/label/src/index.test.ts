import { describe, expect, it } from 'vitest';

import * as surface from './index';
import { Label, labelVariants } from './lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Label).toBe(Label);
    expect(surface.labelVariants).toBe(labelVariants);
  });
});
