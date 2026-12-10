# Accessibility standard

Baseline for all Ecoma UI work (`libs/ui/**`, `libs/foundation/ui-foundation`, and apps): **WCAG 2.2 Level A** everywhere, **Level AA** for every criterion that applies at the level being built. Storybook is the focused verification environment; stories and browser tests are colocated in each UI library. The per-component evidence ledger lives in `accessibility-coverage.md` (index) and one `coverage-<name>.md` file per component.

Scope statement: WCAG conformance formally applies to complete pages, not components. A component-level AA claim means "every AA criterion that can be evaluated at component level is met or has a recorded justified exclusion" — it never certifies a page. Page-level duties (reflow, zoom, orientation, focus-not-obscured at scale) belong to apps.

## Responsibility levels

The canonical definition is the ledger's **Scope Levels** in [accessibility-coverage.md](./accessibility-coverage.md#scope-levels) — component-level (the primitive's own behavior), composition-level (how components combine), page-level (reflow at 320px / 400% zoom, focus not obscured, user text-spacing overrides, orientation; owned by apps). Distinguish the three to avoid misassigning duties:

- Composition-level duties are verified by stories when the component participates (`FormSubmission`, `KeyboardNavigation`, `ContrastMatrix`).
- Page-level duties are never verified by component stories — the ledger records them as N/A (page).

## Why axe passing is not conformance

Every story runs axe-core (`a11y: { test: 'error' }`), but axe's rule inventory shows why passes are necessary, never sufficient (axe-core 4.14: 105 rules, 28 distinct SCs referenced):

- Zero axe rules for 1.4.10 Reflow, **1.4.11 Non-text Contrast**, 1.4.13 Content on Hover/Focus, 2.4.3 Focus Order, 2.4.6 Headings/Labels, 2.4.7 Focus Visible, 2.4.11 Focus Not Obscured, 2.5.7 Dragging Movements, 3.2.1 On Focus, 3.3.1, 3.3.7, 3.3.8. The whole WCAG 2.2 A/AA delta is covered by a single rule (`target-size`).
- Sparse coverage where it matters most: 1.4.3 has one `color-contrast` rule (partially "needs review"); 1.4.12 has one "needs review" rule (`avoid-inline-spacing`); 3.3.2 effectively only `form-field-multiple-labels`; 1.4.4 only `meta-viewport`. 4.1.2 is the dense exception (29 rules).
- Deque's own study (self-reported, 2021) puts automated detection at ~57% of issues by volume; the share of SCs covered is roughly half of A/AA. Either way: everything requiring rendered-context judgment — real contrast over composites, name quality, focus order across components, keyboard operability — needs asserted browser behavior or recorded manual verification. This is why this platform computes 1.4.11 itself (`ContrastMatrix`) and drives keyboard/hover/reduced-motion through real CDP interaction.

Axe violations are blocking; axe passes prove only what axe can see.

## Conformance is a page concept

WCAG 2.2 conformance is defined for **full pages** and complete processes (spec §5.2): a component cannot "conform to WCAG AA" as a standalone certificate. A component-level claim means: every criterion applicable at component level is met or carries a recorded justified exclusion — criterion applicability depends on surrounding content (focus order, obscuring chrome, process flow). Never shorten the baseline to "WCAG AA compliant component". 4.1.1 Parsing was removed in WCAG 2.2 — never cite it as a live requirement.

## Required story categories

Every primitive in `libs/ui/**` must have all five categories (category names are organization hints; specific story names are free). A category whose content cannot exist for the component (e.g. label-in-name for a text-less control) is recorded as N/A in the component's coverage file instead of being authored:

1. **Variants & sizes** — every variant, every size, light and dark (DarkTheme story or token matrix), icon-only and icon+text, long/localized labels.
2. **Semantic & accessible names** — text-only, icon-only with name, icon+text (decorative icons must not duplicate the name), `aria-label`, `aria-labelledby`, with accessible-name assertions in browser.
3. **Keyboard & focus** — Tab navigation, Enter/Space activation, focus-visible indicator asserted on computed style, focus order within a real control group, no keyboard trap.
4. **Native behavior** — native role, default `type` and submit/reset behavior, disabled is not activatable, events, attr/ARIA forwarding.
5. **Accessibility edge cases** — long/localized labels, label-in-name, deliberate negative cases (icon-only without name), target size.

## Test requirements

- Every story collected by the `@storybook/addon-vitest` glob runs in headless Chromium and is checked by axe — including stories without `play` — via the global `a11y: { test: 'error' }` parameter. Violation = failing test = red CI.
- **Deliberate negative cases** (a story that violates axe on purpose to prove a defect exists): set `parameters.a11y.test: 'off'` on that story only, with a comment giving the reason, and the story must prove the defect with a browser assertion (e.g. empty accessible name). `test: 'off'` at meta or preview level is forbidden. Only `IconOnlyUnnamed` is currently sanctioned.
- Browser assertions use `storybook/test` (`expect`, `userEvent`, `within`, `toHaveAccessibleName`, `toBeDisabled`). Do not substitute jsdom/happy-dom; do not add other browsers.
- Contrast math uses the shared `parseCssColor` + `contrastRatio` + `compositeOver` exports from `@workspace/ui-foundation`, computed from `getComputedStyle` values — never hardcode token values in tests. The WCAG math itself is unit-tested with reference vectors in `libs/foundation/ui-foundation/src/tokens/contrast.test.ts` (3:1 / 4.5:1 boundaries, alpha compositing, unparseable color rejection).
- Hover states are measured with **real CDP hover**: `userEvent.hover` from `vitest/browser` moves a virtual pointer and triggers the `:hover` pseudo-class (the `storybook/test` userEvent only dispatches synthetic events and does not set `:hover`). After measuring, return the pointer to an empty element — pointer position is global state across stories and will contaminate other stories' axe runs.
- User media queries (`prefers-reduced-motion`) are enabled via CDP `Emulation.setEmulatedMedia` through the session exposed by `cdp()` from `vitest/browser` (requires `api: { allowExec, allowWrite }` in the storybook vitest config). Assert on computed style (e.g. `transition-property` → `none`), never on JS `matchMedia`; reset the media in `finally`. Note Tailwind `transition-none` only sets `transition-property` — the duration remains in computed style; assert the property, not the duration.
- A global runtime-error guard in `tools/workbenches/storybook/src/test-setup.ts` fails any story that emits `console.error`, a page error, or an unhandled rejection in Chromium. Hidden errors must not produce green tests. `console.warn` is not intercepted (high noise; the Vue hydration mismatch that matters is separately unit-tested in `ui-ecoma-logo` via renderToString + client mount comparison).

## Mapping criteria to tests

When adding or accepting a primitive:

1. Walk WCAG 2.2 A/AA, list applicable criteria per responsibility level into the component's coverage file (`coverage-<name>.md`).
2. For each "Yes" criterion, choose the evidence: a story with `play` browser assertions, axe by default, or a unit test for pure math (e.g. contrast math in ui-foundation).
3. For each "N/A / Excluded" criterion, record a short reason in the matrix. Never leave it blank.
4. Mark a criterion met only when its evidence has actually run green (observed in CI or locally), never on prediction.

## Manual verification

Required periodically or on major changes, because automation does not cover:

- Real screen readers (NVDA/VoiceOver): name, role, and state read in a real page context.
- Zoom 400% / 320px viewport: reflow, no content loss (page level).
- `prefers-contrast` / forced-colors: the system does not yet declare a forced-colors mode — evaluate when adding one.
- Hover states: already asserted automatically via real CDP hover with alpha compositing.
- Reduced motion: already asserted automatically via real emulated media — two mechanisms, asserted in separate stories (color transitions killed at property level; overlay animations gated off with instant unmount).
- Active state (`:active`): recorded limit — story tests cannot hold a real mouse-down; active contrast is not auto-asserted. Hover contrast of every solid-background variant is asserted green by `HoverContrast` (real CDP hover, alpha compositing). Active blends live in each component's variants file; the lightest active blends were computed with the repo contrast math and pass ≥4.5:1 on current tokens — recompute whenever a variant's hover/active blend changes. Risk is bounded; assert when the test environment supports it.
- Real keyboard combinations outside the automated Chromium environment.

## Completeness rule

A new component is **not done** until: its coverage file is updated and registered in the ledger index, all five story categories exist (categories whose content cannot exist are recorded N/A in the coverage file), browser tests pass, and axe reports no unjustified violation.

## Component-relevant criteria: requirement and common misunderstanding

Component (C) = testable on the primitive; composition (K) = needs surrounding layout; page (P) = process/app level.

| Criterion                       | Level | Scope | Requirement                                                                                                                      | Common misunderstanding                                                                                                                                                                                              |
| ------------------------------- | ----- | ----- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.3.1 Info & Relationships      | A     | C/K   | Structure and relationships programmatically determinable                                                                        | "Looks right" is irrelevant; an ARIA role without the matching behavior is not compliance                                                                                                                            |
| 1.4.1 Use of Color              | A     | C     | Color never the only means of conveying info/action/state                                                                        | Not the contrast criterion (that is 1.4.3/1.4.11)                                                                                                                                                                    |
| 1.4.3 Contrast (Minimum)        | AA    | C     | Text ≥4.5:1 (large text ≥3:1)                                                                                                    | Disabled/inactive components are exempt; visible placeholder text is not                                                                                                                                             |
| 1.4.4 Resize Text               | AA    | C/K   | Text resizable to 200% without loss                                                                                              | It is text size, not viewport zoom (that is 1.4.10); px-fixed containers clip enlarged text                                                                                                                          |
| 1.4.10 Reflow                   | AA    | K/P   | No 2D scrolling at 320 CSS px / 400% zoom; exception only for content needing 2D (the exception covers the table, not its cells) | Fixed grids and `min-width` wrappers break it                                                                                                                                                                        |
| 1.4.11 Non-text Contrast        | AA    | C     | UI-part/state indicators and meaningful graphics ≥3:1 against adjacent colors                                                    | Applies to focus rings and borders; inactive states exempt; axe has no rule for it                                                                                                                                   |
| 1.4.12 Text Spacing             | AA    | K/P   | Tolerates user overrides (line-height 1.5×, letter 0.12×, word 0.16×)                                                            | Authors need not use those values — the requirement is tolerance of overrides                                                                                                                                        |
| 1.4.13 Content on Hover/Focus   | AA    | C     | Dismissible without moving pointer/focus, hoverable, persistent                                                                  | Native `title` tooltips are the explicit exception; custom tooltips must be Esc-dismissable                                                                                                                          |
| 2.1.1 Keyboard                  | A     | C     | All functionality keyboard-operable; exception only for path-dependent function (drawing), not the input technique               | "We also support mouse" is irrelevant; drag-only and hover-only interactions fail                                                                                                                                    |
| 2.1.2 No Keyboard Trap          | A     | C/K   | Keyboard can always leave; non-standard exits must be advised                                                                    | A modal that traps focus is compliant **when a standard exit (Esc) exists** — modality is allowed, trap-without-exit is not                                                                                          |
| 2.4.3 Focus Order               | A     | K     | Order preserves meaning and operability                                                                                          | The lever is DOM order; positive `tabindex` and CSS visual reordering are failures                                                                                                                                   |
| 2.4.6 Headings and Labels       | AA    | C/K   | Headings/labels describe topic or purpose                                                                                        | Requires descriptiveness, not presence; judged by human review                                                                                                                                                       |
| 2.4.7 Focus Visible             | AA    | C     | Visible focus indicator for keyboard operation                                                                                   | `outline: none` fails only if nothing replaces it; no indicator required on mouse click (`:focus-visible`)                                                                                                           |
| 2.5.3 Label in Name             | A     | C     | Accessible name contains the visible label text (best at its start)                                                              | Containment, not similarity — paraphrasing aria-labels fail; icon-only controls are fine                                                                                                                             |
| 2.4.11 Focus Not Obscured (Min) | AA    | K     | Focused element not _entirely_ hidden by author content                                                                          | Partial visibility passes at Minimum; sticky footers/banners are the failure                                                                                                                                         |
| 2.5.7 Dragging Movements        | AA    | C     | Single-pointer non-drag alternative exists                                                                                       | Keyboard support alone does not satisfy it — the alternative must be pointer-operable too                                                                                                                            |
| 2.5.8 Target Size (Minimum)     | AA    | C     | Targets ≥24×24 CSS px or exceptions: spacing, equivalent control, inline, UA control, essential                                  | 24px is the web norm; Apple 44pt / Android 48dp are non-web platform guidance                                                                                                                                        |
| 3.2.1 On Focus                  | A     | C     | No change of context on receiving focus                                                                                          | Autofocus page jumps and focus-opened navigation fail                                                                                                                                                                |
| 3.3.1 Error Identification      | A     | C     | Item identified + error described in text, programmatically associated                                                           | A red border alone fails (also 1.4.1)                                                                                                                                                                                |
| 3.3.2 Labels or Instructions    | A     | C     | Labels/instructions when input required                                                                                          | Placeholder-only labels fail; format hints count as instructions                                                                                                                                                     |
| 4.1.2 Name, Role, Value         | A     | C     | Name/role/states programmatically determinable and notifiable                                                                    | Native HTML passes by default — "must add ARIA" is backwards; ARIA widgets that never flip `aria-expanded` fail                                                                                                      |
| 4.1.3 Status Messages           | AA    | C/K   | Statuses perceivable by AT without receiving focus                                                                               | Pre-mounted live regions are the reliable default; an inserted `role="alert"` or a framework announcer (reka Toast) announces in mainstream AT but varies — assert the announcement path in a story, never assume it |
| 3.3.7 Redundant Entry           | A     | P     | Process-scope auto-population                                                                                                    | Scope is the process, not the session; security re-entry (password) exempt                                                                                                                                           |
| 3.3.8 Accessible Authentication | AA    | P/K   | No cognitive function test; paste/password-manager assistance counts                                                             | Text CAPTCHAs and paste-blockers fail even "for security"                                                                                                                                                            |

## Sources

- WCAG 2.2 recommendation (normative): <https://www.w3.org/TR/WCAG22/>
- What's New in WCAG 2.2 (official): <https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/>
- Understanding WCAG 2.2 (per-criterion intent): <https://www.w3.org/WAI/WCAG22/Understanding/>
- Understanding conformance (full pages, processes): <https://www.w3.org/WAI/WCAG22/Understanding/conformance.html>
- How to Meet WCAG (quick reference): <https://www.w3.org/WAI/WCAG22/quickref/>
- WAI-ARIA Authoring Practices Guide (non-normative patterns; "bad ARIA is worse than no ARIA" is its own heading): <https://www.w3.org/WAI/ARIA/apg/>
- ARIA in HTML (normative native semantics): <https://www.w3.org/TR/html-aria/>
- axe-core rule descriptions (rule-to-SC inventory): <https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md>
- Deque automated-testing study (57% by volume, self-reported): <https://www.deque.com/blog/automated-testing-study-identifies-57-percent-of-digital-accessibility-issues/>
- WAI Easy Checks (first-pass manual review): <https://www.w3.org/WAI/test-evaluate/preliminary/>
- WebAIM screen reader survey #10 (AT usage shares): <https://webaim.org/projects/screenreadersurvey10/>
