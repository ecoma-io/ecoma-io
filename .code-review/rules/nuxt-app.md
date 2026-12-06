# Nuxt App Rules

Precision: Favor precision over recall; report only violations you can point to in the diff.

- The app eslint config must stay native ESM `.mjs` (jiti breaks `withNuxt()`); it is nearest-config-wins and does NOT inherit the root config — the typed block (strictTypeChecked + projectService) must mirror root `eslint.config.ts` and be re-synced when root changes.
- No deep imports `@workspace/*/**`; import from package roots only.
- Product i18n locale files (`i18n/locales`) are product data, exempt from the language policy; do not flag their content language.
- New app code goes under the `app/` directory (Nuxt 4 layout); prefer the auto-import style already used nearby.
