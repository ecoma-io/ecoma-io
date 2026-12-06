import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import { Dialog, DialogClose, dialogContentVariants } from '../src/lib';

describe('public surface', () => {
  it('exports the dialog, close and variants from the single public entry', () => {
    expect(surface.Dialog).toBe(Dialog);
    expect(surface.DialogClose).toBe(DialogClose);
    expect(surface.dialogContentVariants).toBe(dialogContentVariants);
  });
});
