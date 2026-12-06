# Foundations: design principles, hierarchy, and design systems

The conceptual layer behind Ecoma's UI platform: what makes an interface good, how hierarchy and systems thinking apply to component work, and which claims are evidence versus convention. For binding Ecoma rules, use `component-engineering.md` (components), `accessibility.md` (a11y), `motion.md`/`sound.md` (feedback), and `visual-and-anti-slop.md` (visual quality).

## Ecoma design philosophy

**Precision in every interaction.** Every interaction deserves deliberate attention. Motion should communicate, never distract. Sound should acknowledge, never interrupt. Visual feedback should clarify, never compete. Visual, motion, and audio feedback are designed as **one coherent interaction language** respecting the user's attention, preferences, and accessibility needs — the reason the three channels share one verification standard and, for visual and motion values, one token system instead of being styled separately.

The platform's character is six deliberate tensions. Each names a balance; drifting past it in either direction is a failure:

| Axis         | The balance                                                                          | Both failure modes                                                   |
| ------------ | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Minimal      | Lean surfaces, few elements — but feedback, states, and edge cases are never cut     | Careless sparseness ↔ cluttered over-decoration                      |
| Modern       | Contemporary type, spacing, and motion vocabulary                                    | Dated conservatism ↔ trend-chasing that dates itself (slop clusters) |
| Technical    | Precision, clear contracts, information density where it serves                      | Dry spec-sheet feel ↔ hand-wavy vagueness                            |
| Professional | Enterprise-grade reliability, consistency, restraint                                 | Rigid stiffness ↔ casual informality                                 |
| Premium      | Quality concentrated in details: easing curves, focus rings, sound design, alignment | Ostentation, luxury tropes ↔ visible cheapness                       |
| Creative     | Every primitive expresses authored identity and design intent                        | Slop ↔ uniformity so strict every component feels mass-produced      |

The last axis cuts against mechanical consistency: **consistency governs structure and behavior** — tokens, state semantics, accessibility contracts — while **expression is authored per component**. A finished primitive is one that could not be swapped for a generic component without losing something: its states, its feedback, its character are designed, not defaulted (see `visual-and-anti-slop.md` for the boundary cases). Expression may extend beyond a single control: some components earn a felt quality through motion — an instrument character like Button's press (crisp attack, resonant release, motion.md) or a sequential entrance composed from the choreography token — provided the expressiveness rides the sanctioned motion tokens and never touches state semantics.

## Core principles

**Intentional design.** Every visual element exists for a reason an author can state: "this divider separates two groups", "this spacing groups the label with its control". If the reason is "it looks like other UIs", the element is a candidate for removal. (Rams' tenth principle — good design is as little design as possible — and Norman's signifier concept: every visible cue should signify something true about behavior.)

**Information hierarchy.** The most important element should be perceptually most prominent: one intentional focal destination per view, created through contrast, scale, and grouping (a squint test reveals it). Users scan before they read — but the F-pattern is a _diagnostic of unformatted text_, not a design target (NN/g's own reading); the Z-pattern has no primary source at all (layout folklore). Mitigate scanning strain by front-loading headings and keywords, and keep reading surfaces at roughly 50–75 characters per line (Baymard/NN/g band).

**Consistency.** Same concept → same component, same state → same look, same action → same feedback, across all surfaces. Inconsistency forces users to re-learn per screen. This is why the UI platform centralizes primitives and tokens; divergent one-off styling is a platform bug, not a style choice.

**Affordance and feedback.** Things that look actionable must be actionable; things acted on must respond. Every interaction produces visible, perceivable feedback close in time to the action (see `motion.md` timing and `sound.md` for the audio channel). No interaction without observable effect; no state change the user cannot perceive.

**Progressive disclosure.** Show what is needed for the current decision; hide the rest behind a deliberate next step. Complexity is not reduced by removing features but by sequencing attention. More than two levels of disclosure usually degrades usability (NN/g).

**Grouping (Gestalt: proximity, similarity, enclosure).** Spatial grouping carries meaning: controls affecting one object sit near it and each other. Layout is part of the information architecture, not decoration.

### Nielsen's heuristics, applied to component work

The heuristics (NN/g) that translate into component/app rules: visibility of system status (state feedback — see `interaction-and-states.md`), match with the real world (labels in user language), user control (Esc closes overlays, undo over confirm-destroy), consistency, error prevention (disabled vs. destructive confirmation), recognition over recall (visible options over memorized commands), flexibility (keyboard + pointer paths), minimalist design, error recovery (messages state what happened and what to do), help and documentation.

Not directly verifiable at component level (judgment calls): aesthetic minimalism, "match the real world" metaphors, help quality.

## Design systems theory

A design system is **decisions plus assets**: principles, tokens (design decisions as data), component contracts, usage rules, and verification. A component library is only the code half. What makes the system real is that consumers cannot silently diverge: tokens define the palette of decisions, primitives define the behaviors, and the platform (this repository) reviews new decisions against existing ones.

**Structural anti-patterns** (system-level, not component-level):

- **Taste-as-structure** — a senior's taste masquerading as principle: unexplainable, unverifiable, dies with its author. Every rule must say how "done" is determined.
- **Structure-as-aesthetics** — token-taxonomy depth that ships no user value. A refactor with no user-facing outcome is a red flag; "organized" is not "good".
- **One-off hacks in the product** — components are production code; a bypass around the platform creates the drift the platform exists to prevent.
- **Static systems** — a library that stops absorbing real needs starts _creating_ inconsistency instead of preventing it. Absorb recurring product patterns back into the platform.
- **Big-bang systems** — building every token and component before anything ships solves nothing at first; grow the system from real usage.

**Token format vs naming.** The W3C Design Tokens format standardizes only the _exchange_ representation (`$value`, `$type`, aliases); it deliberately does not standardize naming or infer meaning from groups. The brand → semantic → component tiering is **this repository's convention** — enforce it as our rule, never cite it as "the standard".

**Token architecture** (matches Ecoma's foundation):

| Tier                | Ecoma example                                        | Role                                                                                                                 |
| ------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Brand/primitive     | `--ecoma-brand-primary`                              | Raw product identity values; per-product, not accessibility-verified until re-pointed                                |
| Semantic            | `--ecoma-color-primary`, `--ecoma-duration-standard` | Interaction roles (what this color/timing means); the only tier components consume; contrast-verified in both themes |
| Component/utilities | Tailwind classes (`bg-primary`, `duration-micro`)    | Mapped from semantic tokens; the literal vocabulary components may use                                               |

Rules this implies: components use only semantic-tier values (no raw hex, no new ad-hoc variables); brand and semantic axes stay unlinked by default (re-pointing a semantic token to brand is a deliberate, re-verified act); a new semantic token requires a name that states its _role_, not its appearance ("destructive", not "red").

**Axes without declared values.** Typography, radius, elevation, and spacing have no token axes in the foundation today. Their current state is declared, not silent: components use Tailwind's default system font stack with its `text-*`/`font-*` utilities, Tailwind's radius scale following the codebase convention (controls `rounded-md`, large overlay panels `rounded-lg`, radial controls `rounded-full`), Tailwind's shadow scale with at most one shadow per layer, and Tailwind's spacing scale. These defaults are the sanctioned state and critique weighs them as declared conventions, not violations; declaring a token axis for any of them (a type scale, a radius or elevation set, a font family) is a platform decision with written rationale.

**Voice.** The platform declares no voice or tone yet; the binding content rules are integrity only (`visual-and-anti-slop.md`) and the error-copy structure (`interaction-and-states.md`). Declaring a voice is a platform decision with written rationale, like the undeclared visual axes above.

**Theming.** Class-based themes (`.light`/`.dark`) over CSS custom properties: one component codebase, two resolved value sets. Tokens that must not vary by theme (motion) live outside the theme blocks — timing is not a mood. Theme switching must not change layout metrics, only token-resolved values.

**Both color modes are mandatory.** Light and dark are first-class targets, not an opt-in: a new color enters as a semantic token with a value in both theme blocks, and every component ships verified in both (story category "Variants & sizes" requires a dark-theme story; `ContrastMatrix` checks every pair per theme). A value that resolves in only one mode is a defect, not a follow-up.

**Adding or re-pointing a token** touches, in order: `tokens.css` (value, both theme blocks), `theme.css` `@theme inline` (Tailwind mapping), the TS contract in `foundation/src/tokens/`, the `ContrastMatrix` story (pair registration — this is where both-mode contrast is re-proven), `contrast.test.ts` vectors when the math changes, and the ledger's Foundation coverage rows. Re-pointing a semantic token to brand is a deliberate, re-verified act — run the full foundation verification set (`verification.md`). Token values live in code; this skill holds the procedure and the rules, never a mirror of the values.

**Re-pointing has a trigger and a record.** The placeholder state is deliberate but not permanent, and it is labeled as such: the brand axis ships inherited palette values (secondary and accent still match Tailwind's default blue-600/purple-700/green-600 exactly; the logo's authored blue is already re-pointed into brand-primary), and the semantic axis is a deliberately neutral chroma-0 grayscale inherited from shadcn's neutral ramp, corrected only where contrast math required it. Neither is claimed as brand identity. The re-pointing act is a product decision with a gate: an application must not ship its first non-placeholder page while its semantic tokens are un-re-pointed; the decision — chosen values and written rationale — is recorded in that app's `project.json` metadata, and the full procedure above runs as part of the same change. Until that act, an app ships with the declared neutral state.

## Internationalization readiness

Globalization is Ecoma's destination: Ecoma ships a single language today, but i18n readiness is a build-time rule, not a future refactor.

- No hardcoded user-facing strings in components or pages — text flows through the composing app's i18n layer. Primitives never own copy at all (labels come from consumers via Field/composition).
- Locale-aware formatting (date, number, plural) is never hand-rolled; direction resolution comes from the foundation locale contract (`resolveTextDirection` in `@workspace/ui-foundation`), never from browser sniffing.
- Layout tolerates text expansion (localized labels commonly grow ~30%): no fixed-width text containers, wrap by default (see `component-engineering.md`), and long/localized labels are already a required story category (`accessibility.md`).
- Direction: logical CSS properties and reka-ui's direction support keep RTL reachable; the recorded example is Switch's `dir` caveat (`motion.md`). An RTL story is required once a direction-switching surface exists.

**Borrowing from major systems.** Material 3, Carbon, Polaris, and Primer are useful for their _structures_ — role-based color tokens, density scales, principle pages, accessibility guidance — not their values. Their specifics (Material's duration ranges, Carbon's spacing multiples) are conventions internal to those systems; adopt a value only with Ecoma-context rationale, never because Material says so.

## State design before pixels

Design the state model first: enumerate the states a surface can be in (including loading, error, empty, disabled, mixed), what each shows, and how transitions happen. Undesigned states ship as accidents. The interaction-level contract is in `interaction-and-states.md`.

## Evidence discipline

Classify every claim you make in design work:

- **Principle** — near-universal, follows from how perception/cognition works (feedback latency, grouping). Cite the underlying basis when challenged.
- **Standard** — normative (WCAG, ARIA). Cite the criterion.
- **Guideline** — context-dependent best practice from a credible source (NN/g, web.dev, a design system). State the condition under which it applies.
- **Style preference** — aesthetic choice. Allowed; must be consistent and stateable, never dressed up as a rule.

Never inflate a preference into a standard, and never let a standard be dismissed as a preference.

## Sources

- Nielsen's 10 usability heuristics: <https://www.nngroup.com/articles/ten-usability-heuristics/>
- Visibility of system status: <https://www.nngroup.com/articles/visibility-system-status/>
- NN/g design systems 101 (system = components + tokens + patterns + guidance + governance): <https://www.nngroup.com/articles/design-systems-101/>
- NN/g progressive disclosure (>2 levels degrades): <https://www.nngroup.com/articles/progressive-disclosure/>
- NN/g visual hierarchy (focal point, ≤3 type sizes): <https://www.nngroup.com/articles/visual-hierarchy-ux-definition/>
- F-shaped reading as diagnostic, not target: <https://www.nngroup.com/articles/f-shaped-pattern-reading-web-content/>
- Baymard, line length 50–75 CPL: <https://baymard.com/blog/line-length-readability>
- W3C Design Tokens format draft (exchange format; naming out of scope): <https://www.designtokens.org/TR/drafts/format/>
- Tailwind CSS v4 dark mode (class strategy mechanics): <https://tailwindcss.com/docs/dark-mode>
- Material Design 3 (structure reference): <https://m3.material.io/>
- IBM Carbon (structure and empty-state pattern reference): <https://carbondesignsystem.com/>
- GOV.UK Design System (error-summary and question-page patterns): <https://design-system.service.gov.uk/>
- Dieter Rams, ten principles (Vitsoe): <https://www.vitsoe.com/us/about/good-design>
- Norman, _The Design of Everyday Things_ (signifiers, feedback; book, no URL — cite by chapter)
