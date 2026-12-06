import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import {
  DropdownMenu,
  dropdownMenuContentVariants,
  dropdownMenuItemVariants,
  dropdownMenuTriggerVariants,
} from '../src/lib';

describe('public surface', () => {
  it('exports the component and its variants from the single public entry', () => {
    expect(surface.DropdownMenu).toBe(DropdownMenu);
    expect(surface.dropdownMenuTriggerVariants).toBe(
      dropdownMenuTriggerVariants,
    );
    expect(surface.dropdownMenuContentVariants).toBe(
      dropdownMenuContentVariants,
    );
    expect(surface.dropdownMenuItemVariants).toBe(dropdownMenuItemVariants);
  });
});
