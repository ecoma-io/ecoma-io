# Nx Plugin Rules

Precision: Favor precision over recall; report only violations you can point to in the diff.

- Inferred targets come from `createNodes`/`createTasksToRun`; project config is plugin-inferred — verify changes do not assume `project.json` fields that do not exist there.
- Generator templates: files named `*__tmpl__` with EJS `<%- %>`; keep template logic minimal (logic belongs in the factory); prettier's `tmpl: ''` option handles template formatting.
- A new plugin/target file must actually be wired into the workspace (root config/plugin registration), not left orphaned.
- Test titles in English; comments in Vietnamese.
