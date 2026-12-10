# UI Components Rules

Review-emphasis additions for diffs under `libs/ui/**` or `libs/foundation/ui-foundation/**`. Binding sources: root `AGENTS.md` (language, test tiers), `libs/ui/AGENTS.md`, and the component contract `.agents/skills/ui-ux/references/component-engineering.md` — on any conflict those are normative; keep this file in sync with them, and fix a wrong rule at its owner.

Precision: Favor precision over recall; report only violations you can point to in the diff.

- Vue SFC: `<script setup lang="ts">` must be the first block; declare `defineOptions({ name: 'Ecoma<Name>' })` with the `Ecoma` prefix; use destructured `defineProps<T>()` with defaults, never the options-API `props` object.
- Variants and sizes come from a sibling `*.variants.ts` export (`xxxVariants({...})`), not ad-hoc class strings in the template.
- Rely on attribute/event fallthrough to the root element; never swallow click events or override user-supplied a11y attributes.
- Never mutate props; emit an event to the owner instead.
- Import only via the public API `@workspace/ui-*`; deep imports past a package root are banned (ESLint enforces this; double-check anyway).
- Stories (CSF3): `satisfies Meta<typeof X>`, `title: '<Tier>/<Name>'` (`Primitives/`, `Composite/`, or `Foundation/` matching the package tier), `tags: ['autodocs']` on component stories, `play()` via `userEvent`/`within` from 'storybook/test'; stories must import the public package API exactly like a real consumer app.
- Component unit tests (colocated `*.test.ts`) use `@vue/test-utils` + vitest with English describe/it titles and Vietnamese comments; story `play()` assertions use `storybook/test`, never `@vue/test-utils` (browser-tier boundary: `accessibility.md`). Reka-based panels force-mount — aria wiring assertions may need a double `nextTick()`.
- Colors only via design tokens / CSS variables from `@workspace/ui-foundation`; no raw hex colors. Code comments are Vietnamese; runtime strings (console/error text) are English.
