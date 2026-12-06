import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import { Switch, switchVariants, switchThumbVariants } from '../src/lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Switch).toBe(Switch);
    expect(surface.switchVariants).toBe(switchVariants);
    expect(surface.switchThumbVariants).toBe(switchThumbVariants);
  });
});
