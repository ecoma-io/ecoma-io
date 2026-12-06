import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import { Button, buttonVariants } from '../src/lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Button).toBe(Button);
    expect(surface.buttonVariants).toBe(buttonVariants);
  });
});
