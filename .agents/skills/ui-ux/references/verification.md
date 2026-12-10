# Verification and review

How to verify UI work across the Ecoma platform (`libs/ui/**` and `libs/foundation/ui-foundation` packages, and apps) and how to hand results to independent review. This file owns the workflow; domain criteria live in the sibling references. Pairs with the repository `browser-use` skill for real-browser verification.

## Evidence hierarchy

Present evidence in this order and never present lower levels as verified:

1. Reproduced behavior: a browser test or story run you actually executed and observed (green in local output or CI log).
2. Assertions on real Chromium: computed styles, DOM structure, real keyboard/pointer events via CDP.
3. Static gates: `nx lint`, `nx test`, `nx typecheck` on affected projects.
4. Documented manual verification with recorded results (who, when, what was observed).
5. Assumption or inference — label it as such; never report it as passing.

## What to run, when

- Component change in `libs/ui/<pkg>`: `nx lint <pkg>`, `nx test <pkg>`, `nx typecheck <pkg>` (or `nx affected -t lint,test,typecheck`), plus `pnpm nx test storybook` when story/play assertions changed.
- App change: the app's own targets plus real-page verification with the `browser-use` skill (snapshot, keyboard pass, console check, screenshots).
- Foundation change (tokens, themes, motion presets, sound): `nx test ui-foundation` and the Storybook suite — `ContrastMatrix`, `MotionContract`, `TransitionRuns`, `ReducedMotion`, and `SoundPresets` pin cross-component contracts; a token change that breaks one of them breaks consumers, not just foundation.

## Definition of done — new or changed component

1. Coverage file updated (`coverage-<name>.md`, registered in the ledger index `accessibility-coverage.md`): every applicable WCAG criterion has evidence (story/test name) or a documented manual-verification note; N/A and justified exclusions carry reasons — never blank. The file carries the authored-identity row (`accessibility-coverage.md`): a component that would lose nothing if swapped for a generic equivalent is not finished (`foundations.md`).
2. Story categories complete: variants & sizes (including dark theme and long labels), semantic & accessible names, keyboard & focus, native behavior, accessibility edge cases (a category whose content cannot exist for the component is recorded N/A in the coverage file instead of authored) — plus domain stories required by `motion.md` and `sound.md` where the component interacts or animates.
3. Browser tests green; axe reports no violation outside the single sanctioned negative story.
4. Public API surface pinned: `index.test.ts` updated when exports change.
5. Motion and sound wired through foundation tokens and presets only; no new animation framework, no hardcoded colors.
6. Manual verification recorded for what automation cannot cover (see `accessibility.md` — screen reader, zoom/reflow at page level).

## Manual verification (what automation cannot cover)

The canonical list of what automation cannot cover lives in `accessibility.md` (Manual verification). Process: run the check, record who/when/what was observed in the component's coverage file or the review notes — a run nobody recorded is a run that did not happen.

## Review integration

- For independent review of UI changes use the `adversarial-review` skill: it owns process, finding classification, and verification independence. Load the relevant `ui-ux` references as the domain criteria and apply them alongside its method.
- Before accepting a design direction (new interaction pattern, new token axis, new overlay behavior), use the `adversarial-analysis` skill; the `ui-ux` references provide the domain principles it weighs.
- Every UI review finding must cite the violated rule or criterion from these references (or a WCAG criterion), with the concrete triggering scenario — findings based on taste alone are invalid.

## Anti-fabrication

- Never mark work done on predicted results; run the check and observe the output in this session.
- Never claim axe, tests, or lint passed without having run them.
- Sample content in stories and apps is clearly placeholder; never present fabricated metrics, testimonials, or data as real in anything that ships.
