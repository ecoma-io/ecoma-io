import { describe, expect, it } from 'vitest';

import {
  accessibilityReviewArtifactType,
  parseAccessibilityReviewPayload,
  wcagCriterion,
  type AccessibilityReviewPayload,
  type A11yVerification,
} from './accessibility-review';

const FIXTURE = accessibilityReviewArtifactType
  .fixtures[0] as AccessibilityReviewPayload;
const DIALOG_PATH = 'libs/ui/primitives/dialog/src/lib/dialog.vue';

function payloadWith(
  overrides: Partial<AccessibilityReviewPayload>,
): AccessibilityReviewPayload {
  return { ...FIXTURE, ...overrides };
}

describe('WCAG 2.2 criterion registry', () => {
  it('registers contrast as AA and keyboard as A', () => {
    expect(wcagCriterion('1.4.3')).toMatchObject({ level: 'AA' });
    expect(wcagCriterion('2.1.1')).toMatchObject({ level: 'A' });
    expect(wcagCriterion('2.5.8')).toMatchObject({
      title: 'Target Size (Minimum)',
      level: 'AA',
    });
  });

  it('excludes the parsing criterion removed in WCAG 2.2', () => {
    expect(wcagCriterion('4.1.1')).toBeUndefined();
  });
});

describe('accessibility-review payload schema', () => {
  it('ships a fixture payload that passes its own schema', () => {
    expect(parseAccessibilityReviewPayload(FIXTURE)).toEqual(FIXTURE);
  });

  it('rejects a criterion id outside the registry', () => {
    expect(() =>
      parseAccessibilityReviewPayload(payloadWith({ criteria: ['4.1.1'] })),
    ).toThrow(/not in the WCAG 2\.2 A\+AA registry/u);
  });

  it('rejects a finding citing a criterion that is not claimed', () => {
    const findings = [
      {
        id: 'unclaimed-criterion',
        title: 'Unclaimed',
        criteria: ['1.4.4'],
        severity: 'minor' as const,
        status: 'confirmed' as const,
        summary: 'Text does not resize.',
        evidence: [
          {
            kind: 'file' as const,
            ref: DIALOG_PATH,
            path: DIALOG_PATH,
            line: 1,
          },
        ],
      },
    ];
    expect(() =>
      parseAccessibilityReviewPayload(payloadWith({ findings })),
    ).toThrow(/not in the claimed criteria list/u);
  });

  it('requires focus, keyboard and contrast verification', () => {
    const withoutFocus = payloadWith({
      verification: FIXTURE.verification.filter(
        (entry) => entry.aspect !== 'focus',
      ),
    });
    const withoutKeyboard = payloadWith({
      verification: FIXTURE.verification.filter(
        (entry) => entry.aspect !== 'keyboard',
      ),
    });
    const withoutContrast = payloadWith({
      verification: FIXTURE.verification.filter(
        (entry) => entry.aspect !== 'contrast',
      ),
    });
    for (const value of [withoutFocus, withoutKeyboard, withoutContrast]) {
      expect(() => parseAccessibilityReviewPayload(value)).toThrow(
        /missing required aspect/u,
      );
    }
  });

  it('requires every failing verification to be referenced by a finding', () => {
    const failing: A11yVerification = {
      id: 'keyboard-trap',
      aspect: 'keyboard',
      method: 'Attempted tab escape through the overlay.',
      result: 'fail',
      evidence: [
        { kind: 'file', ref: DIALOG_PATH, path: DIALOG_PATH, line: 1 },
      ],
    };
    const withFinding = payloadWith({
      verification: [...FIXTURE.verification, failing],
      findings: [
        {
          id: 'dialog-trap',
          title: 'Focus cannot leave the dialog',
          criteria: ['2.1.2'],
          severity: 'serious',
          status: 'confirmed',
          summary: 'Tab cycles inside the overlay without an escape route.',
          verification: ['keyboard-trap'],
          evidence: [
            { kind: 'file', ref: DIALOG_PATH, path: DIALOG_PATH, line: 1 },
          ],
        },
      ],
      criteria: [...FIXTURE.criteria, '2.1.2'],
    });
    expect(parseAccessibilityReviewPayload(withFinding)).toEqual(withFinding);
    const firstFinding = withFinding
      .findings[0] as AccessibilityReviewPayload['findings'][number];
    expect(() =>
      parseAccessibilityReviewPayload({
        ...withFinding,
        findings: [{ ...firstFinding, verification: [] }],
      }),
    ).toThrow(/must be referenced by at least one finding/u);
  });

  it('rejects a resolved finding without a resolution', () => {
    const findings = [
      {
        id: 'resolved-no-resolution',
        title: 'Resolved',
        criteria: ['1.4.3'],
        severity: 'minor' as const,
        status: 'resolved' as const,
        summary: 'Contrast improved.',
        evidence: [
          {
            kind: 'file' as const,
            ref: DIALOG_PATH,
            path: DIALOG_PATH,
            line: 1,
          },
        ],
      },
    ];
    expect(() =>
      parseAccessibilityReviewPayload(payloadWith({ findings })),
    ).toThrow(/requires a "resolution"/u);
  });
});
