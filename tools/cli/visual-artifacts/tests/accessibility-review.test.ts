import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  REPORT_EVIDENCE_FILE_MISSING,
  UI_A11Y_SEMANTICS_LINE_OUT_OF_RANGE,
  UI_A11Y_SEMANTICS_PATH_UNSAFE,
  UI_A11Y_SEMANTICS_SOURCE_MISSING,
  UI_A11Y_SEMANTICS_TOKEN_MISSING,
  UI_A11Y_VERIFICATION_NOT_EVIDENCED,
} from '../src/domain/codes';
import {
  accessibilityReviewArtifactType,
  type AccessibilityReviewPayload,
  type A11yVerification,
} from '../src/domain/types/accessibility-review';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const FIXTURE = accessibilityReviewArtifactType
  .fixtures[0] as AccessibilityReviewPayload;
const SEMANTICS_CHECK = accessibilityReviewArtifactType.contentChecks?.[0];
const EVIDENCE_CHECK = accessibilityReviewArtifactType.contentChecks?.[1];
const DIALOG_PATH = 'libs/ui/primitives/dialog/src/lib/dialog.vue';
const DIALOG_LINES = 67;

function payloadWith(
  overrides: Partial<AccessibilityReviewPayload>,
): AccessibilityReviewPayload {
  return { ...FIXTURE, ...overrides };
}

function verificationWith(
  overrides: Partial<A11yVerification>,
): AccessibilityReviewPayload {
  const verification = [...FIXTURE.verification];
  const first = verification[0] as A11yVerification;
  verification[0] = { ...first, ...overrides };
  return payloadWith({ verification });
}

describe('accessibility-review semantics backing check', () => {
  it('accepts claims whose tokens appear in the cited source', async () => {
    const findings = await SEMANTICS_CHECK?.check(FIXTURE, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings).toEqual([]);
  });

  it('rejects a claim whose token is absent from the cited source', async () => {
    const value = payloadWith({
      semantics: [
        {
          id: 'button-dialog-wiring',
          part: 'Button implementation',
          claim: 'The button wires dialog descriptions.',
          expect: ['aria-describedby'],
          source: {
            path: 'libs/ui/primitives/button/src/lib/button.vue',
            lineRange: [1, 80],
          },
        },
      ],
    });
    const findings = await SEMANTICS_CHECK?.check(value, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings?.map((finding) => finding.code)).toEqual([
      UI_A11Y_SEMANTICS_TOKEN_MISSING,
    ]);
  });

  it('rejects an unsafe semantics path', async () => {
    const value = payloadWith({
      semantics: [
        {
          id: 'outside-source',
          part: 'External',
          claim: 'Points outside the workspace.',
          expect: ['dialog'],
          source: { path: '../secrets.vue' },
        },
      ],
    });
    const findings = await SEMANTICS_CHECK?.check(value, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings?.map((finding) => finding.code)).toEqual([
      UI_A11Y_SEMANTICS_PATH_UNSAFE,
    ]);
  });

  it('rejects a semantics file that does not exist', async () => {
    const value = payloadWith({
      semantics: [
        {
          id: 'ghost-source',
          part: 'Missing',
          claim: 'Points at a missing file.',
          expect: ['dialog'],
          source: { path: 'libs/ui/ghost.vue' },
        },
      ],
    });
    const findings = await SEMANTICS_CHECK?.check(value, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings?.map((finding) => finding.code)).toEqual([
      UI_A11Y_SEMANTICS_SOURCE_MISSING,
    ]);
  });

  it('rejects a line range beyond the cited source', async () => {
    const semanticsEntry = FIXTURE
      .semantics[0] as AccessibilityReviewPayload['semantics'][number];
    const value = payloadWith({
      semantics: [
        {
          ...semanticsEntry,
          source: { path: DIALOG_PATH, lineRange: [1, DIALOG_LINES + 10] },
        },
      ],
    });
    const findings = await SEMANTICS_CHECK?.check(value, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings?.map((finding) => finding.code)).toEqual([
      UI_A11Y_SEMANTICS_LINE_OUT_OF_RANGE,
    ]);
  });
});

describe('accessibility-review evidence resolution check', () => {
  it('accepts verification and finding evidence present in the workspace', async () => {
    const findings = await EVIDENCE_CHECK?.check(FIXTURE, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings).toEqual([]);
  });

  it('requires at least one file evidence per verification', async () => {
    const value = verificationWith({
      evidence: [
        {
          kind: 'observation',
          ref: 'manual tab-through on the story canvas',
        },
      ],
    });
    const findings = await EVIDENCE_CHECK?.check(value, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings?.map((finding) => finding.code)).toEqual([
      UI_A11Y_VERIFICATION_NOT_EVIDENCED,
    ]);
  });

  it('rejects verification evidence pointing at a missing file', async () => {
    const value = verificationWith({
      evidence: [
        { kind: 'file', ref: 'libs/ui/ghost.vue', path: 'libs/ui/ghost.vue' },
      ],
    });
    const findings = await EVIDENCE_CHECK?.check(value, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings?.map((finding) => finding.code)).toEqual([
      REPORT_EVIDENCE_FILE_MISSING,
    ]);
  });
});
