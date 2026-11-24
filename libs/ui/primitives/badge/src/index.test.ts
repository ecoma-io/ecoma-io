import { describe, expect, it } from 'vitest';

import * as surface from './index';
import { Badge, badgeVariants } from './lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Badge).toBe(Badge);
    expect(surface.badgeVariants).toBe(badgeVariants);
  });
});
