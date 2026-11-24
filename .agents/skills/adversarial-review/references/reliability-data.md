# Reliability and data integrity review

Use for persistence, queues, distributed workflows, migrations, deployment, and recovery.

Inspect:

- Atomicity of multi-step writes and behavior after interruption.
- Idempotency and duplicate delivery.
- Retry safety, backoff, poison messages, and dead-letter handling.
- Ordering, concurrency, leases, locks, and ownership.
- Migration compatibility, rollback/roll-forward, and old/new application overlap.
- Backup, restore, retention, and destructive-operation safeguards.
- Timeouts, cancellation, resource limits, and dependency failure.
- Observability sufficient to detect and diagnose failure.

Trace failures between every externally visible step. State what durable state remains after a crash or retry. Do not claim “zero downtime” or “no data loss” without validating the actual deployment and recovery sequence.
