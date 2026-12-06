# Interaction and states

How Ecoma UI communicates state, handles interaction, and survives reality: loading, errors, empty, recovery. Interaction-first means an interface is defined by what happens when the user acts — design the action → feedback → recovery loop before the pixels.

## The interaction contract

For every interactive element, four questions must have answers before it ships:

1. **Affordance** — does it look like what it does? (A button looks pressable; a link looks navigable.) Do not fake affordances: clickable divs are both an accessibility failure and a broken affordance.
2. **Action** — how is it operated? Pointer + keyboard at minimum (`accessibility.md`); what gesture, what activation, what happens on double-activation.
3. **Feedback** — what does the user observe immediately? State change (aria-checked/data-state), motion (`motion.md`), sound where it carries meaning (`sound.md`). Feedback latency (Nielsen's response bands): the response must begin within 0.1s to feel instant; past 1s perception of flow breaks; past 10s users may leave — indicate progress (percent-done for long waits, spinners for waits of a few seconds).
4. **Recovery** — how does the user undo/exit? Every overlay has an exit (Esc, close control); destructive actions have confirmation or undo; forms preserve input on failure.

## State inventory

A component or view is not designed until these states are enumerated and designed:

| State           | Shows                                                                                                            | Typical evidence             |
| --------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Loading         | progress meaningfully placed; skeleton for structure, spinner for waits, never blank                             | story/test, web.dev guidance |
| Loaded          | content in token-consistent hierarchy                                                                            | stories                      |
| Empty           | zero-state with next action ("no items yet — create one")                                                        | composition                  |
| Error           | what failed, in user language, what to do next; announced (`role=alert`/live region) when async                  | story/test                   |
| Disabled        | dimmed (`disabled:opacity-50`); reason available (tooltip/title) when non-obvious                                | coverage ledger              |
| Busy            | `aria-busy` + token loader; control stays enabled (focus preserved) — double-submit blocked in the click handler | `motion.md`                  |
| Partial (mixed) | e.g. indeterminate checkbox: `aria-checked="mixed"`                                                              | coverage ledger              |

**Feedback must survive reduced motion and muted sound** (`motion.md`, `sound.md`): state semantics never depend on the decorative channels.

## Forms

- Every control has a programmatic label: `label[for]` (Field composite provides it), `aria-label`, or `aria-labelledby`. Placeholder text is a hint, never the label — it disappears on input and fails contrast/name requirements if used as one.
- Errors: identify the field (`aria-describedby` via Field), say what happened and how to fix it in user language, and announce async validation results (live region). The reliable default is a pre-mounted live region whose content changes in place; inserting a populated `role="alert"` or a framework-managed announcer (reka Toast) also announces in mainstream AT, but behavior varies across AT — assert the announcement path in a story instead of assuming it. Never color alone (`1.4.1`).
- `aria-invalid="true"` only after a submit attempt (or blur validation, per policy) — never on pristine empty required fields; marking them at load makes assistive tech announce errors the user has not caused.
- Submission: disable-while-busy or ignore-double-click; preserve user input on validation failure; focus moves to the first error. Multi-field forms get a page-level error summary on invalid submit: it links to each failing field and moves focus there; single-field micro-forms may keep errors inline only (GOV.UK pattern).
- Required-ness is stated in text, not color or asterisk alone.

## Overlays (dialog, select, dropdown, tooltip, toast)

Reka-based primitives already encode the correct APG patterns; composition must not break them:

- **Dialog** is modal: focus trapped inside, Esc closes, focus returns to trigger, title is mandatory (API-enforced), description recommended for destructive actions.
- **Menu/dropdown** is non-modal in this system: outside click closes, Tab may leave, Esc closes — do not add scrims.
- **Tooltip** is supplementary: never the sole carrier of information (content disappears; on touch it may never appear).
- **Toast** is transient: auto-dismiss respects reading time; the same message must be available where it persists (WCAG status messages); actions inside a toast must also exist elsewhere for anything that matters.
- Stacking: at most one modal at a time; portals all mount under `document.body` — theme class must sit above body (`component-engineering.md`).

## Navigation and wayfinding

- Landmarks + one `h1` per page; heading levels never skip.
- Current location is programmatically marked (`aria-current`); nav order = DOM order = visual order.
- Keyboard paths mirror pointer paths; no functionality behind hover only (`2.1.1`; `1.4.13` additionally governs hover-revealed content — dismissible/hoverable/persistent).
- Links describe destinations ("Shipping options"), not mechanics ("click here").

## Content states in apps

Apps own the page-level state design (empty/error/loading for every data section — see `apps/webs/AGENTS.md`):

- **Loading**: skeleton mirrors final layout to avoid shift (CLS) and is **static** — animated skeletons distract (NN/g); response begins within 0.1s — for waits shorter than ~1s a looped animation reads as distraction, so use a brief static change or nothing; reserve spinners for waits of a few seconds and percent-done indicators for longer ones; never block the whole page for one widget.
- **Error**: distinguish retryable (transient, offer retry) from terminal (explain, offer way out); never show raw exception text.
- **Empty**: differentiate "nothing yet" (onboarding moment), "no results" (offer filter reset), and "you lack access" (explain). First-run empties follow the anatomy: short positive title → why it is empty → one explicit next action (Carbon pattern); "no results" views may legitimately have no CTA.
- **Optimistic UI**: only with rollback on failure and a visible pending marker; if you cannot roll back, do not fake success.

## Anti-patterns

- Confirm-modal for everything destructive except true point-of-no-return — prefer undo; confirmation fatigue trains users to click through. Confirmation buttons carry the action verb ("Delete project"), never generic "OK/Yes/Cancel"; typing-to-confirm only for account-deletion-scale events.
- Skeleton/spinner swap causing layout shift; looped spinners on operations that finish almost instantly.
- Error messages that blame the user ("invalid input") without the fix.
- States implemented as visual-only (checked that only changes color) — kills AT users and fails `1.4.1`/`4.1.2`.
- Hover-revealed controls with no keyboard/focus equivalent.
- Auto-dismissing feedback for critical outcomes (saved/deleted) with no persistent confirmation.

## Sources

- Nielsen, response time limits: <https://www.nngroup.com/articles/response-times-3-important-limits/>
- NN/g progress indicators (banding: ~1s / few seconds / >10s): <https://www.nngroup.com/articles/progress-indicators/>
- Status messages (WCAG 4.1.3 understanding): <https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html>
- Error identification (3.3.1): <https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html>
- Labels or instructions (3.3.2): <https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html>
- Content on hover or focus (1.4.13): <https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html>
- APG dialog pattern: <https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/>
- web.dev layout shift: <https://web.dev/articles/cls>
