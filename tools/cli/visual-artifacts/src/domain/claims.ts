import type { SchemaObject } from 'ajv/dist/types';

import { EVIDENCE_SCHEMA_V2 } from './evidence';
import type { EvidenceRef } from './evidence';
import type { Finding } from './types';

export const CLAIM_ID_DUPLICATE = 'VA-RESEARCH-CLAIM-ID-DUPLICATE';
export const CLAIM_LINK_SELF = 'VA-RESEARCH-CLAIM-LINK-SELF';
export const CLAIM_LINK_UNKNOWN = 'VA-RESEARCH-CLAIM-LINK-UNKNOWN';
export const CLAIM_LINK_DUPLICATE = 'VA-RESEARCH-CLAIM-LINK-DUPLICATE';
export const CLAIM_LINK_REL_TARGET = 'VA-RESEARCH-CLAIM-LINK-REL-TARGET';
export const CLAIM_KIND_RULE = 'VA-RESEARCH-CLAIM-KIND-RULE';
export const CLAIM_LINK_CYCLE = 'VA-RESEARCH-CLAIM-LINK-CYCLE';
export const CLAIM_UNANCHORED = 'VA-RESEARCH-CLAIM-UNANCHORED';

export type ClaimKind =
  'fact' | 'assumption' | 'hypothesis' | 'decision' | 'recommendation';

export type ClaimConfidence = 'high' | 'medium' | 'low';

export type ClaimStatus =
  | 'verified'
  | 'reported'
  | 'disputed'
  | 'declared'
  | 'open'
  | 'supported'
  | 'contradicted'
  | 'rejected'
  | 'confirmed'
  | 'adopted'
  | 'superseded'
  | 'proposed'
  | 'accepted'
  | 'deferred';

export type ClaimLinkRel =
  | 'supports'
  | 'contradicts'
  | 'refines'
  | 'depends_on'
  | 'alternative_to'
  | 'explains'
  | 'superseded_by';

export interface ClaimLink {
  readonly rel: ClaimLinkRel;
  readonly target: string;
  readonly note?: string;
}

export interface ClaimRecord {
  readonly id: string;
  readonly kind: ClaimKind;
  readonly statement: string;
  readonly confidence: ClaimConfidence;
  readonly status: ClaimStatus;
  readonly evidence: readonly EvidenceRef[];
  readonly basis?: string;
  readonly falsifiers?: readonly string[];
  readonly links?: readonly ClaimLink[];
}

export const CLAIM_KINDS: readonly ClaimKind[] = [
  'fact',
  'assumption',
  'hypothesis',
  'decision',
  'recommendation',
];

export const CLAIM_STATUS_BY_KIND: Record<ClaimKind, readonly ClaimStatus[]> = {
  fact: ['verified', 'reported', 'disputed'],
  assumption: ['declared'],
  hypothesis: ['open', 'supported', 'contradicted', 'rejected', 'confirmed'],
  decision: ['adopted', 'superseded'],
  recommendation: ['proposed', 'accepted', 'deferred'],
};

export const CLAIM_LINK_RELS: readonly ClaimLinkRel[] = [
  'supports',
  'contradicts',
  'refines',
  'depends_on',
  'alternative_to',
  'explains',
  'superseded_by',
];

export const PROBEABLE_EVIDENCE_KINDS: readonly EvidenceRef['kind'][] = [
  'file',
  'commit',
  'artifact',
];

const CLAIM_ID_SCHEMA: SchemaObject = {
  type: 'string',
  pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
  maxLength: 64,
};

const CLAIM_LINK_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    rel: {
      type: 'string',
      enum: [
        'supports',
        'contradicts',
        'refines',
        'depends_on',
        'alternative_to',
        'explains',
        'superseded_by',
      ],
    },
    target: CLAIM_ID_SCHEMA,
    note: { type: 'string', minLength: 1, maxLength: 500 },
  },
  required: ['rel', 'target'],
  additionalProperties: false,
};

const CLAIM_RECORD_SCHEMA_FIELDS: Record<string, SchemaObject> = {
  id: CLAIM_ID_SCHEMA,
  kind: {
    type: 'string',
    enum: ['fact', 'assumption', 'hypothesis', 'decision', 'recommendation'],
  },
  statement: { type: 'string', minLength: 1, maxLength: 2000 },
  confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
  status: {
    type: 'string',
    enum: [
      'verified',
      'reported',
      'disputed',
      'declared',
      'open',
      'supported',
      'contradicted',
      'rejected',
      'confirmed',
      'adopted',
      'superseded',
      'proposed',
      'accepted',
      'deferred',
    ],
  },
  evidence: {
    type: 'array',
    minItems: 1,
    maxItems: 30,
    items: EVIDENCE_SCHEMA_V2,
  },
  basis: { type: 'string', minLength: 1, maxLength: 2000 },
  falsifiers: {
    type: 'array',
    minItems: 1,
    maxItems: 20,
    items: { type: 'string', minLength: 1, maxLength: 500 },
  },
  links: {
    type: 'array',
    minItems: 1,
    maxItems: 30,
    items: CLAIM_LINK_SCHEMA,
  },
};

function statusEnumOf(kind: ClaimKind): SchemaObject {
  return { type: 'string', enum: [...CLAIM_STATUS_BY_KIND[kind]] };
}

function kindStatusIf(kind: ClaimKind): SchemaObject {
  return {
    if: {
      properties: { kind: { const: kind } },
      required: ['kind'],
    },
    then: {
      properties: { status: statusEnumOf(kind) },
    },
  };
}

export const CLAIM_RECORD_SCHEMA: SchemaObject = {
  type: 'object',
  properties: CLAIM_RECORD_SCHEMA_FIELDS,
  required: ['id', 'kind', 'statement', 'confidence', 'status', 'evidence'],
  additionalProperties: false,
  allOf: [
    kindStatusIf('fact'),
    kindStatusIf('assumption'),
    kindStatusIf('hypothesis'),
    kindStatusIf('decision'),
    kindStatusIf('recommendation'),
    {
      if: {
        properties: { kind: { const: 'assumption' } },
        required: ['kind'],
      },
      then: {
        required: ['basis'],
      },
    },
    {
      if: {
        properties: { kind: { const: 'fact' }, status: { const: 'verified' } },
        required: ['kind', 'status'],
      },
      then: {
        properties: {
          evidence: {
            type: 'array',
            contains: {
              anyOf: [
                {
                  type: 'object',
                  properties: { kind: { const: 'file' } },
                  required: ['kind'],
                },
                {
                  type: 'object',
                  properties: { kind: { const: 'commit' } },
                  required: ['kind'],
                },
                {
                  type: 'object',
                  properties: { kind: { const: 'artifact' } },
                  required: ['kind'],
                },
              ],
            },
          },
        },
      },
    },
  ],
};

export const CLAIM_RECORDS_SCHEMA: SchemaObject = {
  type: 'array',
  minItems: 1,
  maxItems: 200,
  items: CLAIM_RECORD_SCHEMA,
};

function finding(
  code: string,
  severity: Finding['severity'],
  path: string,
  message: string,
): Finding {
  return { code, severity, path, message };
}

export function checkClaimGraph(claims: readonly ClaimRecord[]): Finding[] {
  const findings: Finding[] = [];
  const byId = new Map<string, ClaimRecord>();
  for (const [index, claim] of claims.entries()) {
    const path = `claims/${index}`;
    if (byId.has(claim.id)) {
      findings.push(
        finding(
          CLAIM_ID_DUPLICATE,
          'error',
          path,
          `claim id "${claim.id}" is used more than once`,
        ),
      );
      continue;
    }
    byId.set(claim.id, claim);
  }
  const seenLinks = new Set<string>();
  for (const [index, claim] of claims.entries()) {
    if (!byId.has(claim.id) || byId.get(claim.id) !== claim) {
      continue;
    }
    const links = claim.links ?? [];
    for (const [linkIndex, link] of links.entries()) {
      const path = `claims/${index}/links/${linkIndex}`;
      const seenKey = `${claim.id} ${link.rel} ${link.target}`;
      if (seenLinks.has(seenKey)) {
        findings.push(
          finding(
            CLAIM_LINK_DUPLICATE,
            'error',
            path,
            `claim "${claim.id}" declares link ${link.rel} -> "${link.target}" more than once`,
          ),
        );
        continue;
      }
      seenLinks.add(seenKey);
      if (link.target === claim.id) {
        findings.push(
          finding(
            CLAIM_LINK_SELF,
            'error',
            path,
            `claim "${claim.id}" links to itself via ${link.rel}`,
          ),
        );
        continue;
      }
      const target = byId.get(link.target);
      if (target === undefined) {
        findings.push(
          finding(
            CLAIM_LINK_UNKNOWN,
            'error',
            path,
            `claim "${claim.id}" links ${link.rel} to unknown claim "${link.target}"`,
          ),
        );
        continue;
      }
      if (link.rel === 'alternative_to') {
        if (claim.kind !== 'hypothesis' || target.kind !== 'hypothesis') {
          findings.push(
            finding(
              CLAIM_LINK_REL_TARGET,
              'error',
              path,
              `alternative_to links must join two hypotheses, not ${claim.kind} -> ${target.kind}`,
            ),
          );
        }
      }
    }
    if (
      claim.kind === 'decision' &&
      claim.status === 'superseded' &&
      !links.some((entry) => entry.rel === 'superseded_by')
    ) {
      findings.push(
        finding(
          CLAIM_KIND_RULE,
          'error',
          `claims/${index}`,
          `superseded decision "${claim.id}" must declare a superseded_by link`,
        ),
      );
    }
    if (
      claim.kind === 'hypothesis' &&
      (claim.status === 'confirmed' || claim.status === 'rejected') &&
      claim.evidence.length < 2
    ) {
      findings.push(
        finding(
          CLAIM_KIND_RULE,
          'error',
          `claims/${index}`,
          `hypothesis "${claim.id}" is ${claim.status} and needs at least 2 evidence entries`,
        ),
      );
    }
    if (claim.kind === 'fact' && claim.status === 'disputed') {
      const disputes = links.some((entry) => entry.rel === 'contradicts');
      if (!disputes) {
        findings.push(
          finding(
            CLAIM_KIND_RULE,
            'error',
            `claims/${index}`,
            `disputed fact "${claim.id}" must declare a contradicts link to the competing claim`,
          ),
        );
      }
    }
  }
  const dependsChildren = new Map<string, string[]>();
  for (const claim of claims) {
    if (byId.get(claim.id) !== claim) {
      continue;
    }
    dependsChildren.set(
      claim.id,
      (claim.links ?? [])
        .filter((link) => link.rel === 'depends_on')
        .map((link) => link.target),
    );
  }
  const visitState = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const visit = (id: string): void => {
    const state = visitState.get(id);
    if (state === 'done' || state === 'visiting') {
      if (state === 'visiting') {
        const cycleStart = stack.indexOf(id);
        const cycle = stack.slice(cycleStart);
        cycle.push(id);
        findings.push(
          finding(
            CLAIM_LINK_CYCLE,
            'error',
            `claims/${id}`,
            `depends_on links form a cycle: ${cycle.join(' -> ')}`,
          ),
        );
      }
      return;
    }
    visitState.set(id, 'visiting');
    stack.push(id);
    for (const target of dependsChildren.get(id) ?? []) {
      if (visitState.get(target) !== 'done') {
        visit(target);
      }
    }
    stack.pop();
    visitState.set(id, 'done');
  };
  for (const claim of claims) {
    if (byId.get(claim.id) !== claim) {
      continue;
    }
    visit(claim.id);
  }
  return findings;
}

export function checkClaimProvenance(
  claims: readonly ClaimRecord[],
): Finding[] {
  const findings: Finding[] = [];
  for (const [index, claim] of claims.entries()) {
    const anchored =
      claim.evidence.some((entry) => entry.sourceId !== undefined) ||
      claim.evidence.some((entry) =>
        PROBEABLE_EVIDENCE_KINDS.includes(entry.kind),
      );
    if (!anchored) {
      findings.push(
        finding(
          CLAIM_UNANCHORED,
          'error',
          `claims/${index}`,
          `claim "${claim.id}" cites no registered source and no probe-able evidence kind`,
        ),
      );
    }
  }
  return findings;
}
