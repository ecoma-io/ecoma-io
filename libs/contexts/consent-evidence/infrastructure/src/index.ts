export {
  consentArtifactKey,
  createConsentArtifactRepository,
} from './consent-artifact-store.ts';
export { createInMemoryLegalHolds } from './legal-hold-registry.ts';
export {
  createInMemorySubjectAccess,
  type SubjectAccessEntry,
} from './subject-access-registry.ts';
export {
  createInMemorySubjectClosures,
  type SubjectClosureRegistry,
} from './subject-closure-registry.ts';
export {
  createInMemorySubjectKeyVault,
  type SubjectKeyVault,
} from './subject-key-store.ts';
