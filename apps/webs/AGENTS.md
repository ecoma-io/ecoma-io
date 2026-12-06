# Web App Governance — apps/webs

Governance for every web application under `apps/webs/**` (each app is its own Nx project; each app's purpose and scope live in its `project.json` metadata). All apps delegate authentication to `id-site` (SSO): users sign in with one global Ecoma Account shared across apps. The apps are consumers of the UI platform: they compose pages from `@workspace/ui-*` packages and are responsible for everything above component level. For UI/UX domain knowledge, invoke the `ui-ux` skill and load only the references the task needs.

## Relationship to the UI platform

- Compose pages from `@workspace/ui-*` packages only. Never create local design primitives, re-implement a primitive, hardcode colors outside tokens, or fork component styles inside an app.
- If a page needs something no primitive provides, evaluate in this order: composition of existing primitives → new composite in `libs/ui/composites/` → new primitive. Component work belongs in `libs/ui/**` (see its `AGENTS.md`), not here.
- Theme classes (`.light`/`.dark`) go on `html`/`body` — portaled panels (dialog, select, tooltip, toast, dropdown) mount under `document.body` and only inherit tokens from ancestors of `body`.

## Page-level duties (not delegated to UI packages)

The UI packages guarantee component-level behavior; pages own context. A page is not done without:

- Semantic page structure: one `h1`, ordered headings, landmarks (`main`, `nav`, `header`, `footer`), meaningful document title and description per route.
- Accessibility at page/flow level: focus order across the composed page, focus not obscured by sticky elements, reflow at 320px width / 400% zoom, orientation independence, text-spacing tolerance, target spacing between adjacent targets. Verify with the `browser-use` skill, not by assumption.
- State completeness for any data-driven section: loading, error, empty, and success states are all designed — no silent blanks, no fabricated placeholder data shipped as if real.
- Responsive behavior across the device continuum — phones, tablets, laptops, desktops, wide and ultrawide displays: pages reflow without content loss downward and keep text within a readable measure on wide screens; sizes in rem so browser text zoom works (conventions: ui-ux skill, `component-engineering.md`).
- Both color modes are mandatory: every page is composed and verified in `.light` and `.dark` (theme classes on `html`/`body`, see above).
- Identity readiness: before an app ships its first non-placeholder page, the brand re-pointing decision is recorded (chosen values and rationale in the app's `project.json` metadata) and the re-pointing procedure has run — rule owned by the ui-ux `foundations.md` reference.
- Internationalization-ready: no hardcoded user-facing strings — copy flows through the app's i18n layer; locale-aware formatting is never hand-rolled; layout tolerates text expansion and direction changes (foundation locale contract `resolveTextDirection`).
- Form flows (when introduced): Field composite association for every control, error identification via `aria-describedby`, keyboard-completable submission.

## Content integrity

Marketing copy may be authored in the site's target language, but never present fabricated metrics, testimonials, logos, or features that do not exist. Placeholder content during development must be clearly recognizable as placeholder and never shipped to production.

## Verification

- Static: `nx lint <app>`, `nx test <app>`, `nx typecheck <app>` (e.g. `home-site`).
- Behavior/visual: run the app and verify real pages with the `browser-use` skill (snapshot, keyboard pass, console check, screenshots). A page-level change is not verified by unit tests alone.
- Accessibility: page composition must not break component-level guarantees; check focus order and heading structure after layout changes.
