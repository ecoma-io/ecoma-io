import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import {
  Select,
  selectContentVariants,
  selectItemVariants,
  selectTriggerVariants,
} from '../src/lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.Select).toBe(Select);
    expect(surface.selectTriggerVariants).toBe(selectTriggerVariants);
    expect(surface.selectItemVariants).toBe(selectItemVariants);
    expect(surface.selectContentVariants).toBe(selectContentVariants);
  });
});
