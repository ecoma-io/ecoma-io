import { describe, expect, it } from 'vitest';

import * as surface from './index';
import { Button, buttonVariants } from './lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Button).toBe(Button);
    expect(surface.buttonVariants).toBe(buttonVariants);
  });
});
