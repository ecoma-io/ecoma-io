import { describe, expect, it } from 'vitest';
import {
  buttonVariants,
  type ButtonSize,
  type ButtonVariant,
} from './button.variants';

const variantMarkers: Record<ButtonVariant, string> = {
  default: 'bg-primary text-primary-foreground',
  secondary: 'bg-secondary text-secondary-foreground',
  destructive: 'bg-destructive text-destructive-foreground',
  outline: 'border border-input bg-background',
  ghost: 'hover:bg-accent hover:text-accent-foreground',
  link: 'text-primary underline-offset-4 hover:underline',
};

const sizeMarkers: Record<ButtonSize, string> = {
  default: 'h-9 gap-2 px-4 text-sm',
  sm: 'h-8 gap-1.5 px-3 text-xs',
  lg: 'h-10 gap-2 px-6 text-sm',
  icon: 'size-9 text-sm',
  'icon-sm': 'size-8 text-sm',
  'icon-lg': 'size-10 text-sm',
};

describe('buttonVariants', () => {
  it('defaults to the default variant and size', () => {
    expect(buttonVariants()).toBe(
      buttonVariants({ variant: 'default', size: 'default' }),
    );
  });

  it('always includes the base interaction classes', () => {
    for (const variant of Object.keys(variantMarkers)) {
      for (const size of Object.keys(sizeMarkers)) {
        const classes = buttonVariants({
          variant: variant as ButtonVariant,
          size: size as ButtonSize,
        });
        expect(classes).toContain('inline-flex');
        expect(classes).toContain('focus-visible:outline-2');
        expect(classes).toContain('disabled:opacity-50');
        expect(classes).toContain('motion-reduce:transition-none');
        expect(classes).toContain('transition');
        expect(classes).toContain('duration-micro');
        expect(classes).toContain('motion-safe:active:scale-95');
        expect(classes).toContain('press-key');
      }
    }
  });

  it('scales on press only under motion-safe', () => {
    // Press scale thuần trang trí: phải gate motion-safe (reduce bỏ hẳn) và
    // KHÔNG có active:scale không gate, vì reduce vẫn nhận scale tức thời.
    const classes = buttonVariants().split(' ');
    expect(classes).toContain('motion-safe:active:scale-95');
    const scaleClasses = classes.filter((cls) => /(^|:)active:scale/.test(cls));
    expect(
      scaleClasses.every((cls) => cls.startsWith('motion-safe:')),
      `ungated press scale leaked: ${scaleClasses.join(' ')}`,
    ).toBe(true);
  });

  it('applies every supported variant', () => {
    for (const [variant, marker] of Object.entries(variantMarkers)) {
      expect(buttonVariants({ variant: variant as ButtonVariant })).toContain(
        marker,
      );
    }
  });

  it('applies every supported size', () => {
    for (const [size, marker] of Object.entries(sizeMarkers)) {
      expect(buttonVariants({ size: size as ButtonSize })).toContain(marker);
    }
  });

  it('emits exactly one gap and one text-size class per size', () => {
    // Bảo vệ fix xung đột property: gap-*/text-* phải chỉ nằm ở size, vì
    // không có tailwind-merge nên class trùng property sẽ nuốt nhau theo thứ
    // tự phát sinh CSS.
    for (const size of Object.keys(sizeMarkers)) {
      const classes = buttonVariants({ size: size as ButtonSize }).split(' ');
      // Icon size không có gap vì chỉ chứa một glyph duy nhất.
      const expectedGapCount = size.startsWith('icon') ? 0 : 1;
      expect(classes.filter((cls) => cls.startsWith('gap-'))).toHaveLength(
        expectedGapCount,
      );
      expect(classes.filter((cls) => /^text-(xs|sm)$/.test(cls))).toHaveLength(
        1,
      );
    }
  });
});
