# Review method and evidence

Review the artifact against its intent, requirements, constraints, and observable behavior.

Evidence hierarchy:

1. Reproduced behavior or failing/passing test with observed output.
2. Direct source/configuration/contract evidence and traced execution.
3. Authoritative requirement, decision record, or platform documentation.
4. Explicitly stated assumption.
5. Reviewer inference.

Do not present levels 4–5 as verified facts.

For each claim:

- Identify the source and exact location.
- Read enough surrounding context to establish meaning.
- Check whether another constraint or caller changes the interpretation.
- Record command and result when executing a check.
- Mark inaccessible or unexecuted evidence as not verified.

Review changed lines in context. Expand beyond the diff only when the change can affect callers, contracts, generated files, configuration, data, or operational behavior.

## Falsification probes

- If this change contained a defect, where would it most plausibly hide, and has that location been inspected?
- For each acceptance criterion: which input, state, or sequence passes the criterion while still violating the intent behind it?
- What does the change claim to do that the diff does not support, and what does the diff do that no requirement asked for?
- What does this change make silently succeed that previously failed loudly, and silently fail that previously failed with a signal?
- If the change were reverted, what would regress that the tests would not catch?
