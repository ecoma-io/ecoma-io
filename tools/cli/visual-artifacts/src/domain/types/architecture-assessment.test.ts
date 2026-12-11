import { describe, expect, it } from 'vitest';

import {
  architectureAssessmentArtifactType,
  ARCHITECTURE_PAYLOAD_SCHEMA,
  parseArchitectureAssessmentPayload,
  type ArchitectureAssessmentPayload,
} from './architecture-assessment';
import { ajv } from '../schemas';

function fixture(): ArchitectureAssessmentPayload {
  return structuredClone(
    architectureAssessmentArtifactType.fixtures[0],
  ) as ArchitectureAssessmentPayload;
}

describe('architecture assessment schema', () => {
  it('ships a fixture payload that passes its own schema', () => {
    expect(() =>
      parseArchitectureAssessmentPayload(
        architectureAssessmentArtifactType.fixtures[0],
      ),
    ).not.toThrow();
  });

  it('rejects unknown envelope properties', () => {
    const payload = { ...fixture(), graph_path: 'graph.json' };
    expect(ajv.validate(ARCHITECTURE_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects a target model without rules', () => {
    const payload = fixture();
    (
      payload as unknown as { target_model: Record<string, unknown> }
    ).target_model = {
      layers: ['domain'],
    };
    expect(ajv.validate(ARCHITECTURE_PAYLOAD_SCHEMA, payload)).toBe(false);
  });

  it('rejects metrics with a negative value', () => {
    const payload = fixture() as unknown as { metrics?: unknown[] };
    payload.metrics = [
      {
        project: 'visual-artifacts-cli',
        metric: 'fan-in',
        value: -1,
        source: { tool: 'nx', version: '22' },
      },
    ];
    expect(ajv.validate(ARCHITECTURE_PAYLOAD_SCHEMA, payload)).toBe(false);
  });
});
