import { describe, expect, it } from 'vitest';

import type { AccessibilityReviewPayload } from '../domain/types/accessibility-review';
import { wcagCriterionIds } from '../domain/types/accessibility-review';
import type { RenderContext } from '../domain/types';
import { accessibilityReviewHtmlRenderer } from './accessibility-review-html';

const CONTEXT: RenderContext = {
  artifactType: 'accessibility-review',
  artifactTitle: 'Dialog primitive accessibility review',
  schemaVersion: 1,
  payloadSchemaVersion: 1,
  generatorVersion: '0.4.0',
  workspaceRoot: '/workspace',
};

const PAYLOAD: AccessibilityReviewPayload = {
  title: 'Dialog primitive accessibility review',
  lang: 'en',
  subject: 'EcomaDialog (libs/ui/primitives/dialog)',
  summary: 'Keyboard and focus behavior reviewed against the claimed criteria.',
  criteria: ['2.1.1', '1.4.3'],
  semantics: [],
  verification: [
    {
      id: 'focus-pass',
      aspect: 'focus',
      method: 'Source inspection of focus wiring.',
      result: 'pass',
      evidence: [
        {
          kind: 'file',
          ref: 'libs/ui/primitives/dialog/src/lib/dialog.vue',
          path: 'libs/ui/primitives/dialog/src/lib/dialog.vue',
        },
      ],
    },
    {
      id: 'keyboard-pass',
      aspect: 'keyboard',
      method: 'Source inspection of key handling.',
      result: 'pass',
      evidence: [
        {
          kind: 'file',
          ref: 'libs/ui/primitives/dialog/src/lib/dialog.vue',
          path: 'libs/ui/primitives/dialog/src/lib/dialog.vue',
        },
      ],
    },
    {
      id: 'contrast-pass',
      aspect: 'contrast',
      method: 'Token pairs reviewed in the token catalog.',
      result: 'pass',
      evidence: [
        {
          kind: 'file',
          ref: 'libs/foundation/ui-foundation/src/styles/foundation.css',
          path: 'libs/foundation/ui-foundation/src/styles/foundation.css',
        },
      ],
    },
  ],
  findings: [],
};

async function renderHtml(payload: unknown = PAYLOAD): Promise<string> {
  const rendered = await accessibilityReviewHtmlRenderer.render(
    payload,
    CONTEXT,
  );
  expect(rendered.formatId).toBe('html');
  return new TextDecoder().decode(rendered.bytes);
}

describe('accessibility review html renderer findings honesty', () => {
  it('renders a neutral empty state when the payload records no findings', async () => {
    const html = await renderHtml();
    expect(html).toContain('No findings are recorded in this review.');
    expect(html).not.toContain('every claimed criterion passed verification');
  });

  it('states the claimed criteria scope against the WCAG registry without synthesizing a verdict', async () => {
    const html = await renderHtml();
    const total = wcagCriterionIds().length;
    expect(html).toContain(
      `claimed ${PAYLOAD.criteria.length} of ${total} WCAG 2.2 A+AA criteria`,
    );
    expect(html).toContain('unclaimed criteria are not assessed');
  });

  it('renders recorded findings as authored by the payload', async () => {
    const html = await renderHtml({
      ...PAYLOAD,
      findings: [
        {
          id: 'chip-contrast',
          title: 'Dark mode chip contrast is below AA',
          criteria: ['1.4.3'],
          severity: 'serious',
          status: 'confirmed',
          summary: 'White text on the accent chip measures 1.8:1 in dark mode.',
          evidence: [
            {
              kind: 'file',
              ref: 'libs/ui/primitives/chip/src/lib/chip.css',
              path: 'libs/ui/primitives/chip/src/lib/chip.css',
            },
          ],
        },
      ],
    });
    expect(html).toContain('Dark mode chip contrast is below AA');
    expect(html).not.toContain('No findings are recorded in this review.');
  });
});
