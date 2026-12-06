import { describe, expect, it } from 'vitest';

import * as surface from '../src/index';
import { Field, FieldDescription, FieldError, FieldLabel } from '../src/lib';

describe('public surface', () => {
  it('exports the composite parts and helpers from the single public entry', () => {
    expect(surface.Field).toBe(Field);
    expect(surface.FieldLabel).toBe(FieldLabel);
    expect(surface.FieldDescription).toBe(FieldDescription);
    expect(surface.FieldError).toBe(FieldError);
    expect(typeof surface.useFieldContext).toBe('function');
    expect(typeof surface.fieldRootVariants).toBe('function');
    expect(typeof surface.fieldDescriptionVariants).toBe('function');
    expect(typeof surface.fieldErrorVariants).toBe('function');
  });
});
