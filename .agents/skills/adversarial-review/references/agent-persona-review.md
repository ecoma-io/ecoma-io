# Agent persona review

Review an agent persona as an executable role contract, not as a character description or a well-written prompt. The persona must define a distinct responsibility, bounded authority, usable capabilities, and a reliable contract with the agents and workflows around it.

Use this guide for Ecoma subagent definitions under `.agents/agents/<name>.md` and for changes to the agent roster. Review the source definition together with its generated runtime forms and the surrounding instruction system. This is not a review of `AGENTS.md` hierarchy or skill workflow design; use `instruction-system-review.md` for those concerns. Review is read-only. Apply the parent `adversarial-review` skill's mandatory orchestration: always spawn independent subagents, keep discovery separate from verification, and never assign an implementation agent to analysis or review. If the required independent agents or verifier cannot be spawned, report the review as incomplete.

## Ecoma agent definition contract

Establish the actual source and runtime path before judging the persona:

- `.agents/agents/<name>.md` is the authored source when the directory exists. The filename determines the agent identity and must match frontmatter `name`.
- The supported source frontmatter currently consists of `name`, `description`, `tools`, `model`, and `mode`. The body is the system prompt. Confirm the current parser before relying on this schema; do not add runtime-specific fields that the parser rejects.
- `tools/cli/devtools/internal/agentconfig/frontmatter.go` validates and renders source definitions. `tools/cli/devtools/internal/agentconfig/sync.go` generates `.claude/agents/` and `.opencode/agents/`. Treat those destinations as generated projections, not authoring locations.
- Inspect the generated forms, or reproduce them by running the devtools install command locally in an environment where its agent-config step is not skipped (it is skipped when `CI` is set). Do not assume the source frontmatter has identical semantics in both runtimes.
- The sync command deliberately distinguishes an absent `.agents/agents/` directory from an existing empty directory: absence preserves existing destinations; an existing empty source removes stale generated agent files. Do not report an absent source directory as a defect by itself. Establish whether stale output or missing source is actually contrary to an explicit repository requirement.

The devtools agent-config port already enforces structural properties such as required non-empty `name` and `description`, allowed frontmatter keys, known tool names, and valid `mode` values in `ParseAgentSource` (`tools/cli/devtools/internal/agentconfig/frontmatter.go`), and filename/`name` agreement in `readAgents` (`tools/cli/devtools/internal/agentconfig/sync.go`). Confirm the implementation and tests rather than reporting a structural issue that an enforced check already catches. These checks do not establish that the persona is useful, safe, correctly scoped, or semantically compatible across runtimes.

## Runtime semantics that must be checked

The current Ecoma renderer has meaningful differences between targets:

| Source field  | Claude Code output                  | OpenCode output                                                                                                    | Review implication                                                                                           |
| ------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `name`        | Emitted                             | Omitted; the filename supplies the ID                                                                              | Check that the ID remains stable and that the source filename matches it.                                    |
| `description` | Emitted                             | Emitted                                                                                                            | It is routing/discovery metadata, not decorative prose.                                                      |
| `tools`       | Emitted as tool names when present  | Converted to ordered `permissions` when present                                                                    | Review effective permissions after conversion, not only the source list.                                     |
| `model`       | Emitted as declared                 | Emitted only when the value has the accepted `provider/model` form; unsupported aliases are omitted with a warning | A persona may silently use a different model in the two runtimes.                                            |
| `mode`        | Not emitted by the current renderer | Emitted; defaults to `subagent` when omitted                                                                       | `primary` or `all` can create runtime asymmetry. Do not assume Claude and OpenCode interpret it identically. |
| Body          | Preserved                           | Preserved                                                                                                          | The body is the system prompt, but does not replace runtime permissions or inherited instructions.           |

The current tool mapping in `agent-frontmatter.ts` is lossy: `Bash`, `BashOutput`, and `KillShell` map to OpenCode's `shell` action; `Edit`, `MultiEdit`, `NotebookEdit`, and `Write` map to `edit`; `Agent` and `Task` map to `subagent`. Other supported tools map to their corresponding actions, including `Read` to `read`, `Grep` to `grep`, `Glob` to `glob`, `Skill` to `skill`, `WebFetch` to `webfetch`, and `WebSearch` to `websearch`.

Two consequences are easy to miss:

- Omitting `tools` does **not** mean no tools. The current renderer emits no OpenCode `permissions` block in that case, so the runtime's defaults apply. Claude also receives no explicit `tools` restriction. Inspect the effective default tool set for each runtime.
- A source tool allow-list is not necessarily a narrow permission boundary after conversion. In particular, shell and edit are broad OpenCode actions. Check the generated ordered rules and the runtime's actual permission semantics.

Verify runtime behavior against the versions used by the repository and their current documentation or a runtime check. The mapping above describes Ecoma's current renderer, not a permanent guarantee about either runtime.

## Review boundary and fleet context

Review the target persona and enough of its surrounding system to determine whether the role makes sense:

- Root and applicable nested `AGENTS.md` instructions.
- Skills the persona is required or expected to invoke, including their trigger descriptions, scripts, and output contracts.
- Other personas that can receive the same task, delegate to this persona, or consume its output.
- The source parser, renderer, sync process, runtime configuration, hooks, and relevant tests.
- Generated Claude Code and OpenCode agent definitions, when present and available.

For a single-persona change, inspect the full relevant roster for overlap and handoff conflicts. For a roster change, inspect every changed persona and all directly connected roles. Do not expand into a general review of unrelated agents, code, or skills.

## Adversarial review rubric

Apply each section to the persona. Use concrete task scenarios to test the contract; do not accept headings or claims as evidence by themselves.

### 1. Role identity and routing

- Can a coordinator choose this persona from its `description` without reading the full prompt?
- Does the description name a specific responsibility and useful trigger, rather than broad terms such as `expert`, `general assistant`, `handles complex tasks`, or `helps with engineering`?
- Is the role distinguishable from sibling personas by its responsibility, not merely its model or writing style?
- Does the body reinforce the same role that the description advertises?
- Would two materially different task types route to this persona even though it is only equipped for one? Would the intended task be routed to several interchangeable personas?

A vague description is a real defect only when it creates a plausible routing ambiguity or causes the wrong agent to be selected. Do not report wording preferences without a concrete dispatch consequence.

### 2. Responsibility and authority boundaries

Identify what the persona owns, what it contributes, and what it must leave to another role. Challenge:

- Responsibilities that are unbounded, mutually unrelated, or shared with another persona without a clear handoff.
- Missing non-responsibilities that allow the persona to make decisions outside its mandate.
- Instructions that blur `discover`, `analyze`, `recommend`, `decide`, `implement`, `review`, `verify`, and `approve` as if they were interchangeable.
- Authority to make product, domain, architecture, security, financial, or operational decisions that the persona has not been granted.
- Claims that the persona is the source of truth for facts owned by repository evidence, domain experts, or another named authority.

The persona must distinguish evidence from assumptions and recommendations. It must not invent domain policy or silently convert an unresolved domain question into a decision. Where a decision belongs to a human domain expert or an explicitly authorized owner, the persona must surface the question with the evidence and trade-offs needed for that decision.

A persona does not need a long list of non-responsibilities. Add a boundary only when it prevents a likely authority or routing failure.

### 3. Separation of duties and review integrity

Treat these as non-negotiable role boundaries:

- An implementation persona must not be assigned the adversarial analysis or review role. Do not weaken this into a rule that applies only to the same diff; keep the implementation role distinct from analysis and review roles.
- An agent that discovers a candidate finding must never verify that finding. Verification belongs to a different agent that can reject it.
- A reviewer must not also be the implementation agent for the artifact under review. The review workflow is read-only and must not turn into a fix-and-self-approve workflow.
- A reviewer's independence must survive delegation: when independence is the purpose, the delegation prompt must not carry the implementer's rationale, conclusions, or prior review feedback that could anchor the reviewer. Withhold that context unless the task explicitly requires it.
- A coordinator may assign work and synthesize independent results, but cannot substitute its own opinion for an independent verifier's assessment.
- Ordinary implementation checks (running relevant tests and reporting their results) are not adversarial review. Do not misclassify required implementation validation as permission to self-review or approve the implementation.

Reject persona prompts that combine implementation with adversarial review, let a finding author certify their own finding, or imply that a single agent can skip the independent roles required by the parent skill. Check both persona prose and tool capabilities; a textual `do not edit` instruction does not remove edit capability.

### 4. Delegation and collaboration

Determine whether the role is a worker, specialist, verifier, or coordinator. Then check:

- If it must coordinate or run a workflow that mandates subagents, can it actually invoke them in the supported runtime?
- Does the caller have permission to launch this agent, and does this agent have only the child-agent permissions it needs?
- Are the permitted child roles and prohibited combinations explicit where role separation depends on them?
- Does delegation specify the question, bounded scope, required evidence, expected output, and completion condition?
- Does the persona return findings, decisions, artifacts, or status in a form the parent can use without reconstructing its process?
- Can the role finish its responsibility without silently taking over another agent's work?

Do not grant every persona subagent permissions by default. A specialist that performs a bounded task may not need to delegate. Conversely, a coordinator for mandatory adversarial work is unusable if the runtime prevents it from spawning the required independent agents. Check the caller's launch permission separately from the child's permission to launch further agents; they are different authority boundaries.

### 5. Tool permissions and actual capability

Build a capability matrix from the task contract, source `tools`, generated runtime configuration, and applicable hooks or sandbox controls. For each capability, ask whether it is necessary, sufficient, and no broader than justified.

- Read/search tools should cover the files and evidence the role must inspect.
- Edit/write tools belong only to roles that are authorized to change artifacts. A read-only reviewer or analysis persona should not receive direct edit tools without a documented need and an effective guard.
- Shell access is a separate authority from read/search. It can expose filesystem mutation, network access, process execution, and other effects that a prompt may prohibit. Do not treat `Bash` as equivalent to a read-only command runner.
- `Agent`/`Task` access enables delegation. Verify that both the role and its callers have only the delegation authority required.
- `Skill`, web, and external-service tools can expand what the persona can do or disclose. Verify they are needed for the role and that their boundaries are understood.

For a persona described as read-only, trace every effective write path, including shell commands. Ecoma's `git-guard` hook protects particular Git mutations; it is not, by itself, a general filesystem read-only sandbox. A persona with `Bash` must not be described as technically incapable of edits unless another verified control enforces that claim. If strict immutability is required, the capability boundary must enforce it; prompt wording alone is insufficient.

Do not flag a tool simply because it is powerful. Report excess permission when a concrete action outside the role's authority is available and no effective control prevents it. Also report missing permission when it makes a required responsibility impossible or forces unsafe workarounds.

### 6. Model, mode, and runtime compatibility

- Is the configured model appropriate for the role's reasoning, latency, and cost requirements? Is the choice explicit where reproducibility or capability depends on it?
- If `model` is omitted, what model does each runtime actually use? If an alias is declared, does the renderer preserve it for every target or omit it for one target?
- Is the persona intended to be a subagent, a primary agent, or both? Does the generated `mode` match that intent in each supported runtime?
- Does a runtime-specific field disappear during rendering, or does a default silently change the persona's behavior?
- Does the persona depend on a feature that one runtime or pinned version does not support?
- Can the persona actually be discovered and loaded at session start in each runtime? A definition that parses but is skipped, shadowed by a same-name definition from a higher-priority location, or placed where the runtime does not scan cannot run.
- When a value passes through unchanged to a target runtime, does that runtime accept it? A model string one runtime accepts can be rejected or silently remapped by another.

Do not require identical model names or runtime output when Ecoma intentionally supports different runtime implementations. Require semantic compatibility for the promised role. Record an explicit, accepted divergence as a limitation, not a defect. If parity is a requirement but cannot be demonstrated, the review is incomplete or conditional rather than an unqualified pass.

### 7. Instruction composition and skill usage

- Does the persona add role-specific behavior, or duplicate repository-wide rules from `AGENTS.md` and procedures already owned by skills?
- Does it direct the agent to the correct existing skill for a repeatable process instead of copying a second, drifting version of that process into the persona?
- Are referenced skills real, discoverable, and compatible with the persona's runtime and permissions?
- Does it accidentally override, weaken, or contradict repository invariants or mandatory workflow rules?
- Does it assume a skill, script, environment, subagent, or tool is available without verifying that dependency?
- Does this persona actually receive the inherited instructions it relies on? Instruction loading differs by runtime, agent kind, and `mode`; confirm what reaches this persona in each supported runtime instead of assuming the `AGENTS.md` hierarchy loads.
- Is the prompt larger than needed because it embeds generic coding advice, repeated checklists, examples unrelated to the role, or chat/change history?

A persona should define **who does what and within what authority**. A skill should define **how to perform a reusable procedure**. Keep this distinction, but do not force every instruction into a skill: role-specific constraints and handoff obligations belong in the persona when they are necessary to make the role safe and useful.

### 8. Inputs, outputs, and failure behavior

- Can the persona begin from the delegation prompt alone? It starts without the caller's conversation, tool results, or reasoning; every required path, error message, prior decision, and domain term must arrive in the delegation prompt or be discoverable by the persona itself. Flag inputs the body assumes without stating where they come from.
- Does the persona identify authoritative evidence and how to handle conflicting sources?
- Are outputs concrete and proportionate to the role: for example, a verified finding, an evidence-backed analysis, an implementation result, or a bounded handoff?
- Do large outputs go to a durable artifact with a reference and summary returned, rather than streaming the full content through the delegation chain? This applies only to roles authorized to write artifacts.
- Does the output distinguish facts, assumptions, inferences, recommendations, decisions, and unresolved questions where that distinction affects correctness?
- Are findings required to include enough evidence and a reproducible trigger for independent verification?
- Does the persona say what to do when input, authority, tools, model capability, or runtime support is missing?
- Does it stop or escalate when it reaches an authority boundary instead of guessing, silently skipping a mandatory step, or claiming success?

Reject output contracts such as `report your thoughts` or `make sure everything is correct` when the parent cannot determine completion or verify the result. Do not force a heavyweight schema onto a simple role when a concise, clear handoff is sufficient.

### 9. Prompt quality and maintenance

- Does each instruction materially change the persona's behavior or prevent a plausible failure?
- Are instructions operational, testable, and expressed with unambiguous obligation levels?
- Are safety boundaries stated as absolute obligations while judgment guidance stays heuristic? Do not let prose blur the two: a heuristic must not soften a hard boundary such as validation, security, or irreversible actions, and an absolute rule must not govern a judgment call.
- Are examples illustrative rather than accidental extra policy? Do they match current repository conventions?
- Are comments, sections, and examples free of chat transcripts, author notes, PR/issue references, epics, phases, and implementation chronology that do not describe a durable role constraint?
- Does the prompt avoid repeating its title, description, tool list, or obvious code behavior?
- Can redundant text be removed without losing a boundary, trigger, exception, or failure path?

Do not optimize for minimum line count. Optimize for the smallest prompt that preserves the role's effective contract.

## Roster-level adversarial checks

When more than one persona exists, inspect the role system as a whole:

- **Overlap:** Can the same task plausibly route to multiple agents with indistinguishable responsibilities? Is there a clear tie-breaker or coordinator decision?
- **Concurrency:** Can two personas run in parallel and mutate the same artifact, file, or shared state? Parallel work must be read-only, partitioned by ownership, or explicitly sequenced; flag role combinations whose mandates collide when the caller spawns them together.
- **Routing metadata budget:** Do roster descriptions stay small enough for the runtime to carry them all? Descriptions load for routing even when a persona never runs; flag descriptions, or their combined roster size, that exceed the runtime's stated budget.
- **Gaps:** Is a mandatory responsibility unowned, such as independent verification of findings or review of implementation work?
- **Conflicting authority:** Can two personas make incompatible decisions about the same artifact, policy, or domain concept?
- **Invalid cycles:** Can two agents delegate to each other indefinitely, or can an agent be asked to verify work it authored or findings it discovered?
- **Broken handoffs:** Does one persona require information the previous role is not required to produce?
- **Capability mismatch:** Does a role depend on tools or subagents its runtime definition or caller cannot access?
- **False specialization:** Are multiple personas only model aliases or stylistic variants without a meaningful responsibility boundary?

Do not split every distinct task into a new persona. Additional agents create routing, maintenance, and context costs. A new persona is justified only when it introduces a stable responsibility, authority boundary, or capability profile that cannot be expressed more simply through an existing role, a skill, or a repository instruction layer such as an `AGENTS.md` rule.

## Candidate finding quality

Use the parent skill's finding contract and severity scale. A persona finding must identify:

- The exact persona file and relevant frontmatter/body location.
- A concrete task or orchestration sequence that triggers the problem.
- The role boundary, required capability, runtime behavior, or handoff contract that is violated.
- The evidence: source definition, sibling persona, `AGENTS.md`, skill, renderer, generated output, hook, runtime documentation, or observed runtime behavior.
- Whether the behavior was reproduced or only inferred from static configuration.

Do not report taste, generic prompt-writing advice, speculative runtime behavior, or a missing section heading as a defect. Do not infer effective permissions from the source `tools` list alone. Candidate findings must be independently verified by an agent that did not discover them; the discoverer must not certify its own finding. Downgrade unsupported concerns to `Open questions` or `Not verified`.

Calibrate severity by consequence, not wording: a routing ambiguity that selects a safe but wrong persona is at most `MAJOR`; a persona described as read-only that can actually mutate state is `BLOCKER`; a roster missing the independent-verification role that a mandatory workflow requires is at least `MAJOR`. A wording weakness with no concrete dispatch, authority, or capability consequence is `MINOR` or `INFO`.

## Completion criteria

A persona review is complete only when:

- The persona's source definition, relevant roster, inherited instructions, and referenced skills have been inspected.
- Its effective tools, model, mode, and generated forms have been checked for every runtime in scope, or the unavailable runtime behavior is explicitly recorded.
- Responsibility, authority, separation of duties, delegation, inputs, outputs, and failure paths have been challenged with concrete scenarios.
- Every candidate finding has been independently verified or downgraded.
- Relevant exclusions and unavailable evidence are disclosed and a verdict is supported by the evidence.

If the persona source or a target runtime is unavailable, state exactly what could not be inspected. Do not treat missing evidence as proof of correctness, and do not issue an unqualified `PASS` for an incomplete review.
