import type { Command } from '@workspace/executor-primitives';
import type { ConsentAction } from '@workspace/consent-evidence-business';

export interface AppendConsentArtifactCommand extends Command {
  readonly name: 'append-consent-artifact';
  readonly eventId: string;
  readonly sourceGrantId: string;
  readonly subjectId: string;
  readonly action: ConsentAction;
  readonly policyVersion: string;
  readonly purpose: string;
  readonly surface: string;
  readonly occurredAt: string;
}

export interface ExpireConsentArtifactsCommand extends Command {
  readonly name: 'expire-consent-artifacts';
  readonly subjectIds: readonly string[];
}

export interface ShredSubjectKeyCommand extends Command {
  readonly name: 'shred-subject-key';
  readonly actorId: string;
  readonly subjectId: string;
}
