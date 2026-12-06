# UI/UX review criteria

When the artifact under review involves Ecoma UI/UX — components under `libs/ui/**`, app pages and flows, tokens, theming, accessibility, motion, sound, or Storybook stories — load the relevant references from `.agents/skills/ui-ux/SKILL.md` and apply them as domain-specific review criteria. Use this skill (`adversarial-review`) for the independent review and verification process; the ui-ux references supply the criteria, not the process.

## How to apply

- Load only the references the change touches (routing table in the ui-ux SKILL.md).
- Findings must cite the violated rule precisely: the ui-ux platform invariant, the specific reference file's contract, a WCAG 2.2 criterion, or a token/motion/sound rule — never taste. The ui-ux `verification.md` defines what evidence counts (run tests, computed-style assertions, coverage-file rows) and the anti-fabrication rule.
- Check per-component changes against the component's coverage file (`coverage-<name>.md` under the ui-ux skill's `references/`): a component change without an updated coverage file is a completeness finding.
- Review `libs/ui/**` work against `libs/ui/AGENTS.md` and app/page work against `apps/webs/AGENTS.md` for scope-level policy.
- Claims about UI behavior the reviewer could not run or inspect are labeled unverified, not reported as findings.
