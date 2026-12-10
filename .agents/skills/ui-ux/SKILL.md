---
name: ui-ux
description: >
  Ecoma UI/UX platform knowledge: design principles and hierarchy, design
  tokens and theming, component contracts and API ergonomics, accessibility
  (WCAG 2.2), visual quality and anti-slop, motion, sound, responsive
  behavior, internationalization readiness, and UI verification. Use when
  designing, building, reviewing, or verifying any user-facing interface —
  components under libs/ui, app pages and flows, Storybook stories, styling,
  tokens, accessibility, motion, or sound — or when judging the quality of
  UI produced by AI.
---

# UI/UX

Knowledge router for the Ecoma UI platform: the design system foundation (`libs/foundation/ui-foundation`), primitives and composites (`libs/ui/**`), and the apps that compose them. Load only the references the current task needs — this file holds routing and platform invariants, not the knowledge itself.

## When to use

- Designing, building, or changing UI components, tokens, themes, motion, or sound in `libs/ui/**` or `libs/foundation/ui-foundation`.
- Building or changing app pages, layouts, navigation, forms, or flows (see the app's `AGENTS.md` for its duties).
- Reviewing or verifying UI work (criteria come from here; the process belongs to `adversarial-review`; real-browser checks to `browser-use`).
- Deciding a design direction (method belongs to `adversarial-analysis`; principles come from here).

Not for: non-UI work (backend, CLI, CI, infra) — use the corresponding skills directly.

## Platform invariants

1. **Intentional design.** Every element, state, and visual choice has a statable reason (function, hierarchy, brand, accessibility). This is Ecoma's philosophy — _precision in every interaction_: motion communicates, sound acknowledges, visual feedback clarifies, and the three channels form one coherent interaction language (`foundations.md`). Decoration without a reason is removed, not defended. Fabricated metrics or fake content are never acceptable (`visual-and-anti-slop.md`, `verification.md`).
2. **Semantic tokens only, in both color modes.** Components consume Foundation semantic tokens (`--ecoma-*` → Tailwind classes), and light and dark are both mandatory targets: a new color enters as a semantic token with a value in both theme blocks and ships verified in both (`foundations.md`). New visual or motion values require a token first; brand and semantic axes stay separate until a product deliberately re-points and re-verifies them.
3. **Native-first semantics.** Native elements before `reka-ui`; a primitive must add a real contract over the native element. No wrapper elements around native controls; attribute fallthrough stays open (`component-engineering.md`).
4. **Accessibility by default.** WCAG 2.2 Level A baseline, AA for every criterion applicable at the level being built; every criterion gets evidence or a recorded reason (`accessibility.md`, coverage ledger). Axe passing is necessary, never sufficient. Numbers (durations, target sizes, contrast ratios) apply only where a cited standard defines them and the context fits — never mechanically.
5. **Interaction-first.** Every interactive element answers: affordance, action, feedback, recovery. All states are designed before build — loading, error, empty, disabled, busy, mixed (`interaction-and-states.md`). Feedback must survive reduced motion and muted sound; state semantics never live in decoration.
6. **Meaningful motion.** Motion communicates state change; timing and easing come from motion tokens; only composited properties animate; reduced motion removes motion, never feedback (`motion.md`).
7. **Sound with intent.** Sound marks consequential user gestures, never hover/focus/programmatic changes, and is never the sole feedback channel (`sound.md`).
8. **Evidence-based verification.** Claims about UI behavior are backed by runs observed in-session: story browser tests, axe, computed-style assertions, recorded manual verification (`verification.md`). Never report a check that was not run.
9. **Anti-slop.** Unauthored aesthetics — default gradients, emoji decoration, uniform card grids, over-rounded/shadow-stacked defaults — are called out in critique and corrected by rationale, not banned by taste (`visual-and-anti-slop.md`). Consistent, justified style is legitimate.
10. **Responsive across the device continuum.** Phones, tablets, laptops, desktops, and wide/ultrawide displays are all first-class targets: pages reflow without loss downward and keep text within a readable measure on wide screens; components size in rem and never force page-level reflow behavior (`component-engineering.md`).
11. **Internationalization-ready.** Globalization is Ecoma's destination: i18n readiness holds even while a single language ships — no hardcoded user-facing strings, locale-aware formatting never hand-rolled, direction from the foundation locale contract, layout tolerant of text expansion and RTL (`foundations.md`).
12. **Platform boundaries.** Components live in `libs/ui/**` (one project per component, single public entry); apps compose pages from packages and own page-level duties (reflow, zoom, orientation, text-spacing, focus-not-obscured, landmarks — `accessibility.md`). Storybook is development and verification tooling — stories are executable evidence, not documentation.

## References

Load by task; skip everything irrelevant:

- [foundations.md](references/foundations.md) — design principles, hierarchy, design systems, token tiers, theming and color modes, internationalization readiness, evidence discipline.
- [interaction-and-states.md](references/interaction-and-states.md) — the interaction contract, state inventory, forms, overlays, navigation, content states.
- [accessibility.md](references/accessibility.md) — WCAG 2.2 baseline, responsibility levels, story categories, test requirements, manual verification.
- [accessibility-coverage.md](references/accessibility-coverage.md) — the coverage ledger: applicability vocabulary, scope levels, and the index of one `coverage-<name>.md` file per component. Touching a component: load and update only its coverage file.
- [visual-and-anti-slop.md](references/visual-and-anti-slop.md) — visual quality, slop taxonomy, rationale discipline, critique questions.
- [motion.md](references/motion.md) — motion tokens, presets, reduced-motion contract, presence timing, per-component specs.
- [sound.md](references/sound.md) — sound policy, presets, audio lifecycle, integration conventions.
- [component-engineering.md](references/component-engineering.md) — component contract: project shape, API design, semantics, dependencies, state modeling, forms, responsive continuum, performance.
- [verification.md](references/verification.md) — evidence hierarchy, what to run, definition of done, review integration.

## Workflow

1. **Understand the context.** Read the component/app being touched, its coverage file (`coverage-<name>.md`), and the owning `AGENTS.md`. Classify the task: new component / component change / token-theme change / page-flow work / review.
2. **Load the relevant references** from the table above — nothing more.
3. **Design or implement.** Apply the component contract for `libs/ui` work or the app duties for pages; enumerate states first; stay inside tokens, both color modes, and platform boundaries.
4. **Verify** per `verification.md`: inferred Nx targets, the Storybook browser suite for component behavior, `browser-use` for real pages; update the component's coverage file for component changes.
5. **Review.** Hand the change to `adversarial-review` with the loaded references as domain criteria; findings must cite the violated rule or criterion. For contested directions, run `adversarial-analysis` first. Never self-verify findings you discovered.
