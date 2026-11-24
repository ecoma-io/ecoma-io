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
