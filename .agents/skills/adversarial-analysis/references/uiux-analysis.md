# UI/UX analysis criteria

When the question under analysis involves Ecoma UI/UX — design directions, component API choices, token or theming decisions, accessibility approach, motion/sound policy, or page-level UX — load the relevant references from `.agents/skills/ui-ux/SKILL.md` and apply them as domain-specific principles. Use this skill (`adversarial-analysis`) for the analysis method itself; the ui-ux references supply the criteria, not the procedure.

## How to apply

- Treat the ui-ux platform invariants (SKILL.md) as decision constraints when comparing alternatives.
- Load only the references the question touches — e.g. design-direction questions load `foundations.md` and `visual-and-anti-slop.md`; component API debates load `component-engineering.md`; a11y trade-offs load `accessibility.md`; motion/sound policy loads `motion.md` and `sound.md`.
- In reports, cite the specific invariant, reference file, or WCAG criterion behind each claim — never "best practice" without a source.
- Where the ui-ux evidence discipline classifies a claim (principle / standard / guideline / style preference), weigh it accordingly: a standard outranks a guideline; a style preference loses against a costed trade-off unless it is a platform-level decision.
