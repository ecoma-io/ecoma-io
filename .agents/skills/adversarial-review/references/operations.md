# Operations, performance, and misuse review

Use for changes that will run in production: rollout, capacity, cost, operability, and resistance to misuse.

Inspect:

- Rollout and rollback: sequence, partial states, feature flag or kill switch, and who can turn it off in one step.
- Behavior on startup, shutdown, deploy overlap, and dependency outage.
- Performance envelope: the input shape that degrades it; behavior at the stated and the unstated load; per-request and steady-state cost.
- Unbounded growth: queues, caches, logs, table sizes, and in-memory maps without eviction or retention.
- Cost and quota: the call, storage, or traffic multiplier introduced, and who pays when it is misused.
- Misuse resistance: the mistake a tired engineer or API consumer will make at the worst hour, and whether the design makes it loud or impossible.
- Debuggability: can an operator distinguish this change's failure modes from its neighbors' using existing dashboards, logs, and alerts?
- Runbook impact: which new alert, dashboard, documentation, or on-call knowledge is required, and whether it exists.

For each finding, name the operating condition that triggers it and the operator-visible symptom. Do not report a performance concern without an input shape or workload that produces it.
