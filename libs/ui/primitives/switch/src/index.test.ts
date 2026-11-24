import { describe, expect, it } from 'vitest';

import * as surface from './index';
import { Switch, switchVariants, switchThumbVariants } from './lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Switch).toBe(Switch);
    expect(surface.switchVariants).toBe(switchVariants);
    expect(surface.switchThumbVariants).toBe(switchThumbVariants);
  });
});
