# UI Platform — Engineering Rules

Governance for all Ecoma UI packages: the design foundation at `libs/foundation/ui-foundation` plus the primitives and composites under `libs/ui/`. Deep UI/UX knowledge lives in the `ui-ux` skill (`.agents/skills/ui-ux/SKILL.md`): load the references relevant to the task instead of re-deriving rules from scratch. This file owns only the obligations an agent must obey when working here.

## Project boundaries

- Each component is one Nx project (`ui-<name>`) with a single public entry `src/index.ts`. No umbrella package, no deep imports for consumers; import via package name `@workspace/ui-<name>`.
- Scaffold new components with the generator, never by hand-copying: `npx nx g @workspace/nx-plugin-generators:ui-component <name> --description="..."`.
- Dependencies: `reka-ui` only for patterns a native element cannot serve (dialog, select, combobox, tooltip, toast, dropdown-menu, tabs, checkbox/radio/switch form integration). Native elements first — never wrap a native control that already works. No Radix Vue, no new runtime dependencies without justification.
- Stories, browser tests, and component unit tests stay colocated in the component package (`src/lib/*.stories.ts`, `*.test.ts`); public-surface/barrel tests (`index.test.ts`, `public-api.test.ts`) live in the project's `tests/` directory per the workspace test-tier policy. The `storybook` workbench only discovers stories via glob. Never move stories into `tools/workbenches/storybook`.

## Component contract

The binding contract (project layout, API shape, semantics, form participation, portal theming) is `.agents/skills/ui-ux/references/component-engineering.md`. Non-negotiables, restated briefly:

- Vue 3 SFC `<script setup lang="ts">`, `defineOptions({ name: 'Ecoma<Name>' })`, explicit `Props` interface, destructured `defineProps<Props>()` with inline defaults (never `withDefaults` — it disables reactive destructure).
- Do not block attr fallthrough, and do not wrap the control in an extra element: `class`/`style` merge (concatenate, never overwrite), all other attrs and listeners reach the root element. This is what keeps `label[for]` and consumer selectors working.
- Controlled + uncontrolled: `defineModel` for value-holding primitives; uncontrolled stays native-default.
- Variants live in `<name>.variants.ts` as literal Tailwind classes (the scanner cannot see interpolated class names) built only from Foundation semantic tokens. Hardcoded colors/hex/oklch in components are forbidden.
- Focus visible follows the Button pattern: `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`.
- Form participation: native controls join forms natively; reka-based controls forward `name` into their hidden input.

## Tokens and theming

- Every color, duration, easing, and motion preset goes through Foundation tokens (`--ecoma-*`): brand axis, semantic axis (light/dark), motion axis (theme-independent). New visual or motion values require a token first; see `.agents/skills/ui-ux/references/motion.md` and the foundations reference.
- Dark mode is class-based (`.light`/`.dark`); portal content mounts under `document.body`, so theme classes must sit on an ancestor of `body` (`html`/`body`/app shell) — a `.dark` wrapper div inside the tree does not affect portaled panels.
- Brand tokens are not accessibility-verified until a product re-points semantic tokens onto them and proves the resulting pairs; do not use them as component colors.

## Accessibility

WCAG 2.2 is the baseline: Level A everywhere, Level AA for every criterion applicable at component level. The standard, the verification protocol, and the per-component coverage ledger (index `accessibility-coverage.md`, one `coverage-<name>.md` per component) are in `.agents/skills/ui-ux/references/`. Hard rules:

- A new component is not done until its coverage file is updated, the five required story categories exist (categories whose content cannot exist are recorded N/A in the coverage file), browser tests pass, and axe reports no unjustified violation. The coverage file also carries the authored-identity row (format: `accessibility-coverage.md`; existing files gain it on next touch).
- Axe passing is necessary but never sufficient: asserted browser behavior or documented manual verification is required for anything axe cannot check.
- Justified exclusions (e.g. `border-input` non-text contrast) must be recorded with rationale in the component's coverage file, not silently dropped.
- Composition responsibility: label/description/error association is the Field composite's job; primitives must make it possible (accept `id`, don't generate private ids).

## Motion and sound

- Motion: token-only timing/easing, `from`/`to`-only keyframes (base styles never set opacity), `motion-safe:` gating on state-driven animations, `motion-reduce:transition-none` on color transitions, enter-only vs enter+exit per reka Presence rules. Reduced motion must never lose state feedback. Details and extension rules: `.agents/skills/ui-ux/references/motion.md`.
- Sound: `playSound('<preset>')` from `@workspace/ui-foundation` on root controls, only on real user gestures; never on hover, focus, or programmatic changes; never the sole feedback channel; failures are silent no-ops. New sound presets or integrations follow `.agents/skills/ui-ux/references/sound.md`.

## Testing

- Component unit tests colocated (`*.test.ts`) via the generator-provided vitest config; barrel/public-surface tests live in the project's `tests/` directory per the workspace test-tier policy. Pure math without DOM goes in a dedicated module (pattern: `contrast.test.ts`).
- Browser assertions use Storybook browser mode (`storybook/test`: `expect`, `userEvent`, `within`) in Chromium — never jsdom for behavior that needs real layout or input; hover and reduced-motion states are tested through real CDP interaction, not synthetic events.
- Contrast math uses the shared `parseCssColor`/`contrastRatio`/`compositeOver` exports on computed styles; never hardcode token values in tests.
- Every story runs axe (`a11y: { test: 'error' }`); a deliberate negative case sets `test: 'off'` on that story only, with a comment and a self-proving assertion.

## Language and comments

Follow root `AGENTS.md`. Comments and JSDoc in Vietnamese, test titles and runtime strings in English. Storybook stories render Vietnamese sample content (simulated user content); assertions on dev-authored output stay English, while expected values that quote the rendered sample content are sample data and stay Vietnamese.

## Verification

Run the inferred targets per touched project: `nx lint`, `nx test`, `nx typecheck`; while iterating use `nx affected -t lint,test,typecheck`. UI behavior changes also require the storybook browser suite: `pnpm nx test storybook`.
