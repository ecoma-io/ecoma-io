# Security review

Use when changes touch identity, authorization, secrets, input handling, network access, storage, dependencies, or trust boundaries.

Inspect:

- Authentication versus authorization; object- and tenant-level access checks.
- Trust boundaries and attacker-controlled inputs.
- Validation, canonicalization, injection, path traversal, and unsafe deserialization.
- Secret exposure in logs, errors, artifacts, environment, and URLs.
- Least privilege, credential scope, and service-to-service identity.
- SSRF, redirect handling, origin checks, and outbound network policy.
- Cryptographic choices and lifecycle of keys/tokens.
- Rate limits, abuse controls, and resource exhaustion.
- Dependency provenance and unsafe install/build scripts where relevant.

For each finding, identify attacker capability, reachable entry point, missing control, and impact. Do not report a vulnerability based only on a suspicious API name or theoretical possibility.
