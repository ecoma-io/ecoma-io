# UI Components Rules

Precision: Favor precision over recall; report only violations you can point to in the diff.

- Vue SFC: `<script setup lang="ts">` must be the first block; declare `defineOptions({ name: 'Ecoma<Name>' })` with the `Ecoma` prefix; use destructured `defineProps<T>()` with defaults, never the options-API `props` object.
- Variants and sizes come from a sibling `*.variants.ts` export (`xxxVariants({...})`), not ad-hoc class strings in the template.
- Rely on attribute/event fallthrough to the root element; never swallow click events or override user-supplied a11y attributes.
- Never mutate props; emit an event to the owner instead.
- Import only via the public API `@ecoma-io/ui-*`; deep imports past a package root are banned (ESLint enforces this; double-check anyway).
- Stories (CSF3): `satisfies Meta<typeof X>`, `title: 'Primitives/<Name>'`, `tags: ['autodocs']`, `play()` via `userEvent`/`within` from 'storybook/test'; stories must import the public package API exactly like a real consumer app.
- Tests use `@vue/test-utils` + vitest with English describe/it titles and Vietnamese comments; reka-based panels force-mount — aria wiring assertions may need a double `nextTick()`.
- Colors only via design tokens / CSS variables from `@ecoma-io/ui-foundation`; no raw hex colors. Code comments are Vietnamese; runtime strings (console/error text) are English.
