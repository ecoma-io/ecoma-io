import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import {
  Toast,
  ToastProvider,
  toastCloseVariants,
  toastDescriptionVariants,
  toastRootVariants,
  toastTitleVariants,
  toastViewportVariants,
  useToast,
} from '../src/lib';

describe('public surface', () => {
  it('exports the components, composable, and variants from the single public entry', () => {
    expect(surface.Toast).toBe(Toast);
    expect(surface.ToastProvider).toBe(ToastProvider);
    expect(surface.useToast).toBe(useToast);
    expect(surface.toastViewportVariants).toBe(toastViewportVariants);
    expect(surface.toastRootVariants).toBe(toastRootVariants);
    expect(surface.toastTitleVariants).toBe(toastTitleVariants);
    expect(surface.toastDescriptionVariants).toBe(toastDescriptionVariants);
    expect(surface.toastCloseVariants).toBe(toastCloseVariants);
  });
});
