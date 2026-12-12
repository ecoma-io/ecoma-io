import {
  AggregateRoot,
  domainError,
  err,
  ok,
  semanticId,
  type Result,
} from '@workspace/business-primitives';
import { ConsentEvidenceEvents } from './events.ts';
import { consentArtifactId, type ConsentArtifactId } from './identifiers.ts';

export const consentActions = ['grant', 'withdraw', 're-consent'] as const;
export type ConsentAction = (typeof consentActions)[number];

export interface ConsentArtifactState {
  readonly sourceEventId: string;
  readonly sourceGrantId: string;
  readonly subjectId: string;
  readonly action: ConsentAction;
  readonly policyVersion: string;
  readonly purpose: string;
  readonly surface: string;
  readonly occurredAt: string;
  readonly appendedAt: string;
}

export interface AppendConsentArtifactInput {
  readonly eventId: string;
  readonly sourceGrantId: string;
  readonly subjectId: string;
  readonly action: ConsentAction;
  readonly policyVersion: string;
  readonly purpose: string;
  readonly surface: string;
  readonly occurredAt: Date;
  readonly appendedAt: Date;
}

export class ConsentArtifact extends AggregateRoot<ConsentArtifactId> {
  static semanticId = semanticId(
    'consent-evidence',
    'aggregate',
    'consent-artifact',
  );

  readonly sourceEventId: string;
  readonly sourceGrantId: string;
  readonly subjectId: string;
  readonly action: ConsentAction;
  readonly policyVersion: string;
  readonly purpose: string;
  readonly surface: string;
  readonly occurredAt: Date;
  readonly appendedAt: Date;

  private constructor(
    id: ConsentArtifactId,
    version: number,
    sourceEventId: string,
    sourceGrantId: string,
    subjectId: string,
    action: ConsentAction,
    policyVersion: string,
    purpose: string,
    surface: string,
    occurredAt: Date,
    appendedAt: Date,
  ) {
    super(id, version);
    this.sourceEventId = sourceEventId;
    this.sourceGrantId = sourceGrantId;
    this.subjectId = subjectId;
    this.action = action;
    this.policyVersion = policyVersion;
    this.purpose = purpose;
    this.surface = surface;
    this.occurredAt = occurredAt;
    this.appendedAt = appendedAt;
  }

  static append(input: AppendConsentArtifactInput): Result<ConsentArtifact> {
    if (!consentActions.includes(input.action)) {
      return err(
        domainError(
          'validation',
          'evidence.invalid-action',
          'A consent artifact action must be grant, withdraw or re-consent.',
          { action: input.action },
        ),
      );
    }
    if (input.subjectId.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'evidence.invalid-subject',
          'A consent artifact must name its subject.',
        ),
      );
    }
    if (input.sourceGrantId.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'evidence.invalid-source-grant',
          'A consent artifact must name its source grant.',
        ),
      );
    }
    if (input.eventId.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'evidence.invalid-source-event',
          'A consent artifact must name the consent event it evidences.',
        ),
      );
    }
    if (input.policyVersion.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'evidence.invalid-policy-version',
          'A consent artifact must name the policy version consented to.',
        ),
      );
    }
    if (input.purpose.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'evidence.invalid-purpose',
          'A consent artifact must name its purpose.',
        ),
      );
    }
    if (input.surface.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'evidence.invalid-surface',
          'A consent artifact must name the surface consent was captured on.',
        ),
      );
    }
    const artifact = new ConsentArtifact(
      consentArtifactId(input.eventId),
      0,
      input.eventId,
      input.sourceGrantId,
      input.subjectId,
      input.action,
      input.policyVersion,
      input.purpose,
      input.surface,
      input.occurredAt,
      input.appendedAt,
    );
    artifact.record(
      ConsentEvidenceEvents.consentArtifactAppended,
      {
        artifactId: artifact.id,
        sourceGrantId: artifact.sourceGrantId,
        subjectId: artifact.subjectId,
        action: artifact.action,
        policyVersion: artifact.policyVersion,
        purpose: artifact.purpose,
        surface: artifact.surface,
        occurredAt: artifact.occurredAt.toISOString(),
      },
      { eventId: input.eventId, occurredAt: input.appendedAt },
    );
    return ok(artifact);
  }

  static reconstitute(
    state: ConsentArtifactState,
    version: number,
  ): ConsentArtifact {
    return new ConsentArtifact(
      consentArtifactId(state.sourceEventId),
      version,
      state.sourceEventId,
      state.sourceGrantId,
      state.subjectId,
      state.action,
      state.policyVersion,
      state.purpose,
      state.surface,
      new Date(state.occurredAt),
      new Date(state.appendedAt),
    );
  }

  toState(): ConsentArtifactState {
    return {
      sourceEventId: this.sourceEventId,
      sourceGrantId: this.sourceGrantId,
      subjectId: this.subjectId,
      action: this.action,
      policyVersion: this.policyVersion,
      purpose: this.purpose,
      surface: this.surface,
      occurredAt: this.occurredAt.toISOString(),
      appendedAt: this.appendedAt.toISOString(),
    };
  }
}
