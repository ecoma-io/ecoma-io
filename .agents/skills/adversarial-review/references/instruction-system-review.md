# Instruction system review

Review the effective instruction system, not the prose quality of isolated Markdown files. Determine whether every rule has one clear owner, reaches the agents and paths it is meant to govern, and is enforced at the strongest reliable layer without wasting context.

Use this guide when a change touches `AGENTS.md`, nested `AGENTS.md` files, `SKILL.md`, skill references or scripts, instruction discovery, agent configuration, or the tooling that synchronizes or enforces them. Review is read-only. Do not turn this into a general code or persona review; inspect supporting code only to verify the instruction system's actual behavior. Apply the parent `adversarial-review` skill's mandatory subagent orchestration: reviewers inspect independently, discovery agents never verify their own findings, and an implementation agent cannot participate in review or verification of its change. If independent agents or a distinct verifier are unavailable, stop and report the review as incomplete.

## Review boundary and evidence

Before judging content, establish the effective system for the affected task:

- Identify the agent runtimes and versions in scope. Verify how each runtime discovers `AGENTS.md`, nested instructions, skills, references, and scripts. Do not assume that two runtimes load or prioritize the same files.
- Enumerate the root-to-target instruction path for representative files and tasks. Include every parent and nested instruction that the runtime actually loads.
- Identify the canonical source for each instruction, generated copies, loaders, sync tools, hooks, CI jobs, and tests. In Ecoma, `.agents/skills/` is the authored skill source; `devtools install` mirrors it to `.claude/skills/` and `.opencode/skills/`. Treat those destinations as generated projections, not independent sources to edit. Verify this contract in `tools/cli/devtools/internal/agentconfig` and its tests whenever it is relevant.
- Inspect the complete relevant surface, not only the changed Markdown: enforcement implementation and scope, runtime configuration, sync/render code, scripts, tests, and the files or projects affected by the rule.
- Record unavailable runtime behavior or evidence as `Not verified`. A file existing in the repository does not prove that an agent loads it.

Do not infer inheritance, override, precedence, or discovery behavior from directory names. Confirm the behavior for each runtime from its documentation, implementation, or a reproducible runtime check. If the effective instruction set cannot be established, do not issue an unqualified pass.

## Layer ownership

For every material rule, establish its canonical owner and how it reaches execution.

| Layer                                  | Owns                                                                 | Review question                                                                        |
| -------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Programmatic enforcement               | Deterministic constraints that can be checked reliably               | Does executable enforcement cover the actual scope and fail when the rule is violated? |
| Root `AGENTS.md`                       | Repository-wide obligations that still require agent judgment        | Is this rule genuinely global and not reliably enforceable by code?                    |
| Nested `AGENTS.md`                     | Additional obligations for a narrower path or project                | Is the rule limited to the subtree where it applies, and is it loaded there?           |
| `SKILL.md` and references              | Triggered capabilities and repeatable workflows                      | Does the skill provide a distinct procedure that an agent can discover and execute?    |
| Skill scripts and supporting tools     | Repeatable operations delegated to executable code                   | Do they do exactly what the skill claims, with safe and observable outcomes?           |
| Runtime configuration and sync tooling | Discovery, permissions, transformation, and delivery of instructions | Does each supported runtime receive the intended effective configuration?              |

A rule must have one canonical normative definition. Its enforcement, short agent-facing reminder, and documentation may describe the same policy for different purposes, but they must not become competing definitions that can drift.

## 1. Programmatic enforcement boundary

For each instruction, classify it as deterministic, judgment-dependent, or mixed.

- A deterministic rule belongs in code when it can be checked reliably, has a meaningful failure signal, and does not require interpretation that would create unacceptable false positives.
- A judgment-dependent rule belongs in instructions when applying it requires understanding intent, trade-offs, domain context, or an ambiguous situation that code cannot resolve reliably.
- Split mixed rules: enforce the objective part in code and state the residual judgment the agent must exercise.

Trace claimed enforcement to its implementation. Inspect the rule or checker, file globs, project scope, exclusions, suppressions, invocation path, exit status, and whether local and CI workflows actually run it. A command name, package, test, hook, or CI job is not evidence that a policy is enforced; establish which violations it detects and which it misses.
For example, an ESLint plugin that registers English-heading and English-test-title rules does not by itself prove that prose, code comments, runtime strings, migration comments, or tool messages are checked. Trace every claimed surface to an actual rule and its file scope before accepting a broad enforcement claim.

Challenge both directions:

- **Under-enforcement:** instructions claim a rule is enforced, but the checker covers only selected file types, directories, syntax forms, or execution paths.
- **Instruction-only enforcement:** a stable, deterministic invariant is left entirely to agent memory even though a reliable static check, test, schema, hook, or conformance rule is practical.

Do not automatically delete prose because a related checker exists. A concise instruction may still be needed to tell the agent the expected behavior before editing, explain why the gate exists, or cover cases outside the checker's scope. Keep the code as the enforcement authority and make the remaining prose precise about what the checker does not guarantee. Conversely, do not claim a rule is machine-enforced when only part of it is covered.

Do not force subjective domain or design decisions into brittle text-matching scripts merely to maximize automation. The goal is reliable enforcement, not the largest possible amount of enforcement code.

## 2. Root `AGENTS.md`

The root file should contain obligations that apply across the repository and cannot be fully guaranteed by programmatic enforcement.

For each rule, ask:

1. Does it apply to essentially every agent task in this repository? If not, it belongs in a narrower instruction or a triggered skill.
2. Does it require agent judgment, coordination, or interpretation? If it is fully deterministic, assess it for programmatic enforcement first.
3. Does it tell the agent what to do, when to do it, and what to do when the requirement cannot be met? Reject vague aspirations that do not constrain behavior.
4. Is its scope and strength explicit? Distinguish `must`, `must not`, preference, and example; do not let examples silently become additional policy.
5. Does it duplicate another canonical rule, or conflict with a checker, project configuration, skill, or runtime contract?
6. Can it be shortened without losing a condition, exception, or failure path?

Do not move a repository-wide invariant into a skill that is only loaded on demand. Do not use root `AGENTS.md` as a handbook for every tool, project, or workflow. It should direct an agent to the relevant source or skill when detailed procedure is needed, not copy that procedure into global context.

## 3. Nested `AGENTS.md` and effective token budget

Treat nested instructions as scoped context, not as a document-organization mechanism.

- Put a rule at the narrowest level that still covers every affected path and agent task. Keep genuinely repository-wide invariants at the root.
- A nested file must contribute a real local rule, exception, or project-specific procedure. Reject copies of parent rules that add no local meaning.
- Verify that the runtime loads the nested file for the paths it governs and does not load it for unrelated work. Test representative paths on both sides of each scope boundary.
- Verify how parent and child instructions compose. Never assume a child file overrides a parent rule unless the runtime explicitly defines that behavior.
- Ensure that a local exception cannot silently weaken a higher-level safety, security, data-integrity, or repository invariant. Any legitimate exception must state its exact scope and be compatible with runtime precedence.
- Check that moving, renaming, or deleting an instruction does not leave a path uncovered or make a rule unreachable.

Optimize the **effective instruction set per task**, not the character count of each file. Count the root-to-leaf instructions that are loaded together and the skill material loaded for the task. A shorter root file is not an improvement if it forces every task to load large references; fewer files are not an improvement if they inject unrelated rules into every task. Do not trade away discoverability or critical constraints for token savings.

## 4. Skills as triggered capabilities

A skill must add a capability or workflow that is not already fully expressed by global instructions. It is not another copy of `AGENTS.md` and must not be treated as globally active unless the runtime actually loads it for every relevant task.

Review the skill contract:

- **Discovery:** frontmatter and description identify when the skill applies, without broad triggers that cause constant loading or narrow wording that hides required use. Validate metadata against the actual parser and target runtime, not an assumed format.
- **Boundary:** state the skill's purpose, when to use it, when not to use it, prerequisites, and the work it does not own.
- **Procedure:** steps are ordered and actionable. Branches, handoffs, required tools, evidence, outputs, failure handling, and stopping conditions are explicit.
- **References:** linked references exist, are relevant, and contain the detailed rubric rather than duplicating the entire skill. Load references selectively when the workflow allows it; do not omit a reference needed to satisfy a mandatory step.
- **Global obligations:** a skill must not be the sole home of an invariant that applies to tasks where that skill may not be loaded.
- **Authority:** a skill cannot grant permissions, override repository constraints, or redefine runtime behavior that it does not control.
- **Verifiability:** claims such as “always run”, “must spawn”, “read-only”, or “verify independently” must be possible in the supported runtime. If a required capability is unavailable, the skill must define an explicit stop/escalation path rather than silently skipping the requirement.

## 5. Skill scripts and executable support

Treat every script, command, or generated artifact referenced by a skill as part of the reviewed behavior.

- Confirm the referenced path exists in the canonical source and is reachable from the documented working directory.
- Trace the actual command, arguments, environment, tool version, inputs, outputs, exit codes, and error paths. Confirm the script's behavior matches the skill's claim.
- Check portability against the repo's supported shells, operating systems, package manager, and pinned toolchain. Prefer repository-pinned tools over floating downloads or undeclared global dependencies.
- Inspect side effects: filesystem writes/deletes, Git mutations, network access, credentials, environment changes, and subprocess execution. Require explicit boundaries and safe failure behavior for destructive or externally visible actions.
- Check determinism, idempotency, cleanup, timeouts, and useful diagnostics where relevant.
- Verify meaningful tests cover success, failure, and dangerous boundaries. A test that only snapshots the script text or mocks away the behavior does not prove the operation is safe.
- Do not encode domain decisions in a script when those decisions require human judgment. Use scripts for repeatable mechanics and keep the decision with the authorized agent or human.

A script's existence does not prove that the skill invokes it correctly. A command shown in a code block is not tested merely because it is documented.

## 6. Cross-layer consistency and change impact

Build a small traceability map for every material policy in scope:

`policy → canonical owner → enforcement or runtime mechanism → affected paths/tasks → evidence`

Then attack the map:

- Can an agent bypass the checker or hook through another supported entry point?
- Does a checker enforce a stricter or different rule from the prose?
- Does the prose promise behavior that the runtime, permissions, or script cannot provide?
- Does a skill assume a nested instruction, tool, script, subagent, or output format that is absent or not discoverable?
- Does the same instruction have different meanings in Claude Code and OpenCode after synchronization or transformation?
- Does a generated mirror omit, rename, or alter files, metadata, permissions, or references?
- Does the change alter the effective instructions for unrelated projects or tasks?
- Are examples, commands, and paths still valid after the change?

For Ecoma's agent configuration, inspect the `.agents/` source, devtools agent-config synchronization/rendering code, relevant tests, and the Claude Code/OpenCode configuration when they are in scope. Do not edit generated `.claude/` or `.opencode/` copies as the source of truth. Verify that sync is deterministic and that both runtimes receive equivalent intended behavior even when their configuration formats differ.

## 7. Finding quality and false-positive controls

A finding must identify:

- The exact instruction, checker, loader, script, or configuration location.
- The affected runtime, path, project, task, or invocation condition.
- The expected behavior and the observed or provable actual behavior.
- The violated invariant or concrete risk, including how an agent can encounter it.
- Evidence from the implementation, runtime behavior, test, or authoritative contract.
- The smallest corrective direction, without prescribing an unnecessary redesign.

Only verified defects are findings. Record unavailable runtime checks or incomplete coverage as `Not verified` or an open question, not as a confirmed defect.

Do not report these as findings without evidence of a real failure:

- A rule appears in both prose and code. It is a defect only when ownership is ambiguous, definitions drift, scope differs materially, or duplication creates measurable context cost.
- A file is short, long, nested, or duplicated by itself. Judge effective loading, scope, and behavior, not aesthetics.
- A rule is not automated. Some obligations necessarily require judgment; explain why a reliable deterministic check is feasible before recommending one.
- A skill has scripts or references. Their presence is not inherently good or bad; assess whether they are necessary, correct, secure, and discoverable.
- A child instruction differs from its parent. Verify the actual runtime composition and whether the difference is a legitimate scoped rule.
- A generated file differs from its source before synchronization. Establish whether the difference is expected transformation, stale output, or a broken sync path.

Use the shared adversarial-review finding contract and severity definitions. Do not create a separate severity scale for instruction-system findings.

## Completion criteria

The review is complete only when:

- The effective instruction set and its runtime scope are established or limitations are explicitly recorded.
- Material rules have a clear canonical owner and an evidence-backed enforcement classification.
- Root and nested instruction placement has been challenged against actual loading and token cost.
- Relevant skills, references, scripts, sync paths, and runtime configuration have been inspected.
- Cross-layer conflicts, bypasses, stale projections, and unsupported promises have been investigated.
- Every candidate finding has been independently verified by an agent that did not discover it; implementation agents have not participated in the review.
- Unverified behavior and excluded scope are explicit, and a defensible verdict can be issued.
