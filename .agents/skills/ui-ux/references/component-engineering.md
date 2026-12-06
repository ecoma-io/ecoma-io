# Component engineering

Engineering rules for building Ecoma UI components (`libs/ui/**`): project shape, API design, semantics, dependencies, form participation, and the reasoning behind them. Policy-level obligations live in `libs/ui/AGENTS.md`; this file explains the contract and how to apply it.

## Project shape

- One component = one Nx project: `ui-<name>`, package `@workspace/ui-<name>`, scaffolded with `npx nx g @workspace/nx-plugin-generators:ui-component <name> --description="..."` — the generator registers tsconfig paths and the storybook dependency; hand-copying drifts.
- Single public entry `src/index.ts`; no umbrella package, no deep imports for consumers. `index.test.ts` asserts the export surface so accidental API changes fail tests.
- Stories (`<name>.stories.ts`) colocated in `src/lib/` are executable browser tests consuming the public API via package name — the same way an app would. They are verification fixtures, not documentation.

## File structure

```text
src/
  index.ts             # the only public entry
  lib/
    <name>.vue         # the primitive's single SFC
    <name>.variants.ts # Tailwind class maps per variant/size
    <name>.test.ts     # unit test of the SFC
    <name>.stories.ts  # stories + browser tests
tests/
  index.test.ts        # export-surface assertion (integration tier)
```

Unit tests sit next to the source they cover (`src/lib/<name>.test.ts`) and run on the generator-provided vitest DOM config. Public-surface tests (`tests/index.test.ts`, `tests/public-api.test.ts`) import the real barrel — many production files execute with no doubles — so they are integration-tier tests and live in `tests/` per the workspace test-tier policy. Pure math without DOM gets its own module (pattern: `contrast.test.ts` in ui-foundation).

## API design

- Vue 3 SFC `<script setup lang="ts">` with `defineOptions({ name: 'Ecoma<Name>' })`; an explicit `Props` interface; props default via destructured `defineProps<Props>()` with inline defaults — explicit values, no implicit behavior. Do not use `withDefaults`: it disables reactive destructure.
- Controlled + uncontrolled: `defineModel` when the primitive holds a value; uncontrolled is the default — consumers must not be forced into state management for simple usage.
- Attribute fallthrough stays open: `class`/`style` merge with incoming values (string concatenation, never overwrite); every other attr (`id`, `type`, `placeholder`, `aria-*`, event listeners) reaches the root element via default `inheritAttrs`. Never wrap the control in an extra element: fallthrough merges only on the single root, so a wrapper root steals the `id` and `label[for]` association, breaks consumer selectors, and multi-root components silently drop `$attrs` (Vue emits a runtime warning). The id must land on the native control itself.
- `defineModel` caveat: a `default` without a parent-provided value desynchronizes parent and child state (two sources of truth); wrap mutable defaults in a factory.
- Variants: a `xVariants()` function in `<name>.variants.ts`, typed `as const satisfies Record<string, string>`, producing literal Tailwind class strings. Interpolated class names (`duration-${name}`) produce no utility — Tailwind's scanner only sees literals.
- No polymorphic element switching: a link-styled button is still a `<button>` (role button); real navigation is an `<a>` the consumer renders. API stays honest about semantics.
- Composition over configuration: multi-part components (dialog, select, tabs) expose reka-ui's parts (root, trigger, content) so consumers compose; monolithic props only for genuinely simple primitives.

## Semantics and dependencies

- Native element first: `<input>`, `<textarea>`, `<label>`, `<button>` need no headless wrapper when the native element already provides role, keyboard, and form behavior. A primitive without a meaningful contract over the native element should not exist.
- `reka-ui` only where native falls short — dialog, tooltip, select/combobox (listbox), dropdown-menu, tabs, toast, and checkbox/radio/switch when form integration via hidden input is needed. Radix Vue is forbidden; adding a runtime dependency requires justification.
- Portal theming: reka-ui portals mount panels under `document.body`, outside the app's DOM tree. CSS custom properties inherit through the DOM tree, so theme classes (`.dark` etc.) must sit on an ancestor of `body` (html, body, or the app shell directly under it). A `.dark` wrapper div inside the tree leaves portaled panels in light mode. Portal-based stories set theme on html/body, never via wrappers.

## State modeling

Interactive components carry a defined visual + semantic state set; style each state through tokens and expose semantics through native attributes or ARIA (never through `data-*` alone):

| State            | Visual hook                             | Semantic hook                                   |
| ---------------- | --------------------------------------- | ----------------------------------------------- |
| rest             | default token pair                      | —                                               |
| hover            | `hover:` token pair                     | —                                               |
| focus-visible    | `focus-visible:outline-ring` pattern    | —                                               |
| active/pressed   | `active:` (deliberate; see `motion.md`) | —                                               |
| disabled         | `disabled:opacity-50`                   | native `disabled` / `aria-disabled`             |
| invalid          | destructive border                      | `aria-invalid`                                  |
| checked/selected | token swap + indicator                  | `aria-checked` / `aria-selected` / `data-state` |
| busy/loading     | loader preset, `aria-busy`              | `aria-busy` (see `motion.md`)                   |
| read-only        | —                                       | native `readonly`                               |

`data-state` attributes (reka-ui) drive animation gating; ARIA attributes drive assistive tech. Both must stay consistent — `aria-checked` mirrors `data-state`, never drifts.

## Form participation

- Native controls join forms natively (`name` via attr fallthrough).
- reka-based controls accept a `name` prop and forward it into reka's hidden input (`VisuallyHiddenInput`) so the value submits with the form.
- Label/description/error association is the Field composite's responsibility; primitives make it possible: accept `id` from outside, never mint private ids (reka excepted where it requires one). Field generates a stable `useId()`, provides it via context and slot scope, and composes `aria-describedby` in WCAG-suggested order (description before error), dropping ids that are not currently rendered so no dangling IDREF exists.
- Field is not a form-state framework: validation and state management belong to the composing code; Field only associates label, description, and error with the control.

## Responsive sizing and zoom

- Ecoma targets the whole device continuum — phones, tablets, laptops, desktops, and wide/ultrawide displays. Downward: pages must reflow without content loss (page duty, see `accessibility.md` 1.4.10). Upward: content sits in a bounded measure — reading surfaces keep the ~50–75 characters-per-line band (`foundations.md`), layouts use max-width content columns so text does not stretch across an ultrawide viewport; full-bleed is for backgrounds and decorative surfaces, never for unbounded text lines.
- Breakpoint vocabulary is Tailwind's rem-based responsive scale (foundation defines no custom breakpoints); prefer container-independent layout (flex/grid wrapping, max-width) over breakpoint-forced layouts so components adapt wherever they compose.
- Size text and dimensions in rem (Tailwind's scale is rem-based): what px breaks is the user's font-size preference — browsers that let users set a default or minimum font size ignore px sizes (the `1.4.4 Resize Text` channel). Full-page zoom scales px, which is why px passes casual QA and fails real users. Fixed px widths break reflow at narrow viewports.
- Components do not force reflow behavior that belongs to pages (reflow at 320px, 400% zoom, orientation). Pin only what is intrinsic (e.g. `whitespace-nowrap` on intentionally short labels), and record it in the component's coverage file (`coverage-<name>.md`).
- Never disable zoom (`user-scalable=no` / `maximum-scale=1`): it prevents low-vision users from reading and iOS ignores it anyway. Nuxt manages the viewport meta; do not override it to restrict scaling.
- Truncation is a decision, not a default: ellipsis hides content; prefer wrap for text-bearing surfaces, single-line clamp only where the design says so — and say so in the story assertions.

## Performance and resilience

- Animate only composited properties (`transform`, `opacity`); never animate layout properties (`top`, `width`, `margin`) — they force layout per frame and jank. Motion presets follow this rule by construction (`motion.md`).
- No layout shift from component internals: components must not reserve zero space for content that appears later (spinners swap inline with labels, overlays are positioned, not reflowing).
- Async state is the composition's concern, but primitives that can represent it do: busy/loading states use `aria-busy` and a token-driven loader, never a motion-only signal.
- Progressive enhancement: content-bearing pages must remain readable without JS where feasible; components that require JS (dialog, select) render triggers that degrade gracefully.

## Sources

- reka-ui (headless primitives, composition, accessibility): <https://reka-ui.com/>
- Vue attribute fallthrough (single-root merge, multi-root drop): <https://vuejs.org/guide/components/attrs.html>
- Vue `defineModel` and v-model semantics: <https://vuejs.org/guide/components/v-model.html>
- Vue style guide (component conventions): <https://vuejs.org/style-guide/>
- MDN `<label>` (programmatic association): <https://developer.mozilla.org/en-US/docs/Web/HTML/Element/label>
- MDN `font-size` (user font-size preference vs px): <https://developer.mozilla.org/en-US/docs/Web/CSS/font-size>
- MDN `:focus-visible` (keyboard-only indicator): <https://developer.mozilla.org/en-US/docs/Web/CSS/:focus-visible>
- MDN `aria-invalid`: <https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes/aria-invalid>
- web.dev Cumulative Layout Shift: <https://web.dev/articles/cls>
- web.dev INP (responsiveness): <https://web.dev/articles/inp>
- Tailwind CSS theme customization (token → utility): <https://tailwindcss.com/docs/theme>
- Tailwind CSS responsive design (rem-based breakpoints): <https://tailwindcss.com/docs/responsive-design>
- Vitest browser mode: <https://vitest.dev/guide/browser/>
- Testing Library guiding principles: <https://testing-library.com/docs/guiding-principles>
- NN/g progress indicators (loading feedback banding): <https://www.nngroup.com/articles/progress-indicators/>
