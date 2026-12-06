# Accessibility Coverage Matrices — UI Foundation & Primitives

WCAG 2.2 coverage matrices for `libs/ui/**`, one file per component. Minimum goal is **Level A**; the technical goal is **Level AA** for every criterion applicable at component level. Each matrix records the criterion, level, applicability, required behavior, and the verification evidence (a story/test name in the repo, or a manual-verification note).

Applicability vocabulary: **Yes** (applies and is met), **Partial** (applies, split with another scope), **N/A (page)** (page-level responsibility), **N/A** (not applicable with reason), **Excluded (justified)** (justified exclusion). This is the ledger's only vocabulary — rows never invent variants of it.

## Scope Levels

Three requirement levels keep responsibility assignments correct:

- **Component-level** — the primitive's own behavior (e.g. Button): role, accessible name, keyboard activation, contrast of the tokens the component uses, target size. This is the UI library's mandatory scope.
- **Composition-level** — how components compose (button in a form, control groups, dark theme applied via class). Responsibility belongs to the composing code; stories verify at this level when components participate (`FormSubmission`, `KeyboardNavigation`, `ContrastMatrix`).
- **Page-level** — reflow at 320px / 400% zoom, focus not obscured, user text-spacing overrides, orientation. Owned by the page-building application, not the library; stories do not verify it and the matrices record it as N/A (page).

## How to update

- Touching a component: update only that component's `coverage-<name>.md` — never load the whole ledger.
- Adding a primitive: create `coverage-<name>.md` following the existing file shape (one table, applicability vocabulary above, footer links) and register it in the index below.
- Every coverage file carries one **Authored identity** row: what the component would lose if swapped for a generic equivalent — its decided, perceivable behavior (motion, sound, feedback character), per the swap test in `foundations.md`. A new component whose row answers "nothing" is not done: either author an identity into its perceivable behavior, or record why this primitive is deliberately interchangeable, with rationale. Existing files gain the row when the component is next touched.

## Index

| File                                                  | Scope                                                                                   |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| [Foundation (tokens, themes)](coverage-foundation.md) | Token pairs, focus ring, status-color provisioning, theme isolation of `ContrastMatrix` |
| [Brand tokens](coverage-brand-tokens.md)              | Brand axis: not accessibility-verified until re-pointed                                 |
| [Button](coverage-button.md)                          | Variants, hover/active contrast, loading/`aria-busy`, target size, instrument press     |
| [Input](coverage-input.md)                            | Label association, focus ring, placeholder contrast                                     |
| [Label](coverage-label.md)                            | Native `label[for]` styling primitive                                                   |
| [Textarea](coverage-textarea.md)                      | Multi-line input; Enter inserts newline                                                 |
| [Badge](coverage-badge.md)                            | Non-interactive status span; not a tab stop                                             |
| [Switch](coverage-switch.md)                          | Toggle semantics, RTL mirror caveat                                                     |
| [Checkbox](coverage-checkbox.md)                      | Check/indeterminate states, form participation                                          |
| [RadioGroup](coverage-radio-group.md)                 | Radio group root + items, keyboard roving focus                                         |
| [Select](coverage-select.md)                          | Single-select trigger + portal listbox                                                  |
| [Dialog](coverage-dialog.md)                          | Modal focus management, Esc, title mandatory                                            |
| [Tooltip](coverage-tooltip.md)                        | Hover/focus content, dismissible                                                        |
| [Tabs](coverage-tabs.md)                              | Roving tabindex, selection semantics                                                    |
| [Dropdown-menu](coverage-dropdown-menu.md)            | Non-modal action menu                                                                   |
| [Combobox](coverage-combobox.md)                      | Filterable single-select input + popup                                                  |
| [Toast](coverage-toast.md)                            | Live-region announce, auto-dismiss timing, viewport list                                |
| [Field composite](coverage-field.md)                  | Label/description/error association; closes Input/Textarea error rows                   |
| [EcomaLogo](coverage-ecoma-logo.md)                   | Brand mark: role, RTL mirror, wordmark contrast                                         |

---

The full standard, test requirements, and manual-verification protocol live in the sibling file [accessibility.md](./accessibility.md).
