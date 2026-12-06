import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import { Textarea, textareaVariants } from '../src/lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Textarea).toBe(Textarea);
    expect(surface.textareaVariants).toBe(textareaVariants);
  });
});
