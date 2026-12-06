import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import { Label, labelVariants } from '../src/lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Label).toBe(Label);
    expect(surface.labelVariants).toBe(labelVariants);
  });
});
