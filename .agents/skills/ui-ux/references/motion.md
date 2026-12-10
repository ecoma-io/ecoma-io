# Motion standard

Motion standard for the Ecoma UI system, applying to all Ecoma UI packages (`libs/ui/**` and `libs/foundation/ui-foundation`). The Ecoma-specific token names and animation presets referenced here are defined in the foundation package: motion tokens live in `libs/foundation/ui-foundation/src/styles/tokens.css`, map into Tailwind utilities via `libs/foundation/ui-foundation/src/styles/theme.css`, and keyframe presets live in `libs/foundation/ui-foundation/src/styles/foundation.css`. Storybook is the centralized verification environment (stories colocated in each UI library, run as browser tests through the `storybook` project).

> A theme color difference is never a reason for a motion difference: motion tokens are declared on `:root` and are light/dark independent. Motion must respond to a meaningful action or state change; never animate for decoration.

## Motion tokens

### Durations — `--ecoma-duration-*`

| Token        | Role                                                                                                      | Tailwind utility      |
| ------------ | --------------------------------------------------------------------------------------------------------- | --------------------- |
| `micro`      | Tiny physical feedback (Switch thumb, press scale) — must read as instant                                 | `duration-micro`      |
| `standard`   | Color/ring transitions on interactive controls; also the implicit default of every `transition-*` utility | `duration-standard`   |
| `deliberate` | Overlay entrances (Dialog) — paced but never blocking operation                                           | `duration-deliberate` |

Values live in `tokens.css`; the three-role tier structure is the standard.

The `standard` tier matched Tailwind's previous hardcoded default at adoption, so centralizing the value caused zero timing drift. A bare `transition-colors` inherits its duration and easing from the token through `--default-transition-duration`/`--default-transition-timing-function` in `@theme inline`; components that need an instant feel (field triggers, press controls) pin `duration-micro` explicitly.

Because the mapping uses `@theme inline`, values are inlined into the generated utilities: consumer-side overrides of Tailwind's `--default-transition-duration`/`--default-transition-timing-function` no longer affect utilities compiled from this theme. The single extension point is re-pointing the `--ecoma-duration-*`/`--ecoma-ease-*` variables (the value before the last dash).

### Easings — `--ecoma-ease-*`

| Token      | Role                                                        | Tailwind utility |
| ---------- | ----------------------------------------------------------- | ---------------- |
| `standard` | Default for every transition (gentle ease-in-out)           | `ease-standard`  |
| `enter`    | Entrances — arrive fast, settle gently (decelerate)         | `ease-enter`     |
| `exit`     | Exits — leave fast, nothing lingers (accelerate)            | `ease-exit`      |
| `spring`   | Resonant release — overshoots the target once, then settles | `ease-spring`    |

Easing curve values live in `tokens.css`. The spring curve has y > 1, so a value driven by it overshoots its target and comes back. That is safe only for `transform` (scale/translate are computed values with no clamp consequence); color channels clamping would corrupt the palette, so **spring never rides `color`, `background-color`, `border-color`, `box-shadow`, `opacity`, or anything entering an error/focus/disabled state**. The utility `ease-spring` exists for one-off transforms; the composed instrument contract (press down crisp, release resonant) lives in the `press-key` class below, which needs per-property timing splits a single Tailwind utility cannot express.

### Animation presets — `animate-ecoma-*`

| Preset                      | Keyframes                             | Duration/easing consumed                                                 | Consumer                                                                                                           |
| --------------------------- | ------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `animate-ecoma-fade-in`     | opacity from 0                        | standard + enter                                                         | Dialog overlay, Tooltip content, Select content, Tabs content, Dropdown-menu content, Combobox content, Toast item |
| `animate-ecoma-fade-out`    | opacity to 0                          | standard + exit                                                          | Dialog overlay, Toast item (EXIT)                                                                                  |
| `animate-ecoma-overlay-in`  | opacity from 0 + slight scale         | deliberate + enter                                                       | Dialog content panel                                                                                               |
| `animate-ecoma-overlay-out` | opacity to 0 + slight scale           | standard + exit                                                          | Dialog content panel                                                                                               |
| `animate-ecoma-spring-in`   | opacity from 0 + scale from 0.92      | deliberate + spring                                                      | Orchestrated group entrances (see Choreography)                                                                    |
| `animate-ecoma-loader`      | `ecoma-loader-spin`: rotate to 360deg | linear infinite — loop speed, deliberately not on the `duration-*` scale | Button loading spinner                                                                                             |

Key convention of the overlay presets: the keyframes declare **only `from`/`to` for opacity** — the element's base styles never set opacity. When the animation is off (reduced motion or early unmount), the element is fully visible immediately; there is no "stuck transparent" state.

The slight zoom of overlay-in/out inherits the shadcn/ui overlay language (no bounce). Dialog centering uses Tailwind v4's standalone `translate` property, which is independent of the animated `transform` — the panel never jumps mid-animation. Overshoot is sanctioned in exactly two places: the instrument press release (`press-key`) and orchestrated group entrances (`spring-in`) — never on overlays, colors, or state semantics.

Like the overlay presets, `ecoma-spring-in` declares only `from` (opacity 0, scale 0.92): the base styles never set opacity, so when the animation is off the element is fully visible immediately. Opacity clamps at 1, so the spring's overshoot phase cannot produce a visible glitch on the fade.

The loader keyframes animate only `transform` on a self-drawn SVG (compositable, no layout work): an arc of roughly 90 degrees on a circular stroke rotating continuously. Its duration is the physical speed of the infinite loop and intentionally does not use the `duration-*` scale (micro/standard/deliberate are UI-transition timing, not spin speed). It is the only sanctioned infinite-loop animation in the system (busy-state feedback) and sits outside the overlay `motionPresetNames` list in `libs/foundation/ui-foundation/src/tokens/motion-tokens.ts`.

## Instrument press — `press-key`

Buttons are the system's primary instrument: pressing one should feel like striking a piano key. The contract is **asymmetric** — the attack is crisp, the release is resonant:

- **Press down** (`.press-key:active`): every transitioned property runs at `duration-micro` + `ease-standard` — the surface goes down instantly, no elastic lag between the finger and the control.
- **Release**: the color/shadow segments stay at micro/standard (colors never ride the spring), while the `transform` segment returns at `duration-standard` + `ease-spring` — the key rebounds past its rest position once and settles.

This per-property split cannot be expressed by a single Tailwind utility, so it lives as a plain class `.press-key` owned by `foundation.css`, applied alongside the standard `transition duration-micro ease-standard` utilities (which remain the pre-class fallback and the only thing left under reduced motion at property level). The class exists only inside `@media (prefers-reduced-motion: no-preference)`, and `motion-reduce:transition-none` on the element still kills every property transition under reduce — feedback survives as instant state change. The `:active` selector variant of the class wins by specificity, so a consumer attaches exactly one class.

Rules:

- **`press-key` is for press instruments** — Button is the sanctioned pilot. Small binary controls (Checkbox, Radio, Switch, TabsTrigger) keep the crisp two-way micro press: they are switches, not keys.
- Field-style triggers (Select/Dropdown-menu/Combobox) get no press scale and no press-key: their popover entrance is the response to pressing them.
- Never attach `ease-spring`/`press-key` transitions to error, focus, disabled, or semantic-state properties.

## Choreography — sequential group entrances

Expressiveness comes not only from a single control but from orchestrated sequences: one group entering in a deliberate rhythm reads as composition, not decoration.

- One orchestrated entrance per group event (panel mount, list load) — not per element hover, not on tables, not in forms, never on errors.
- The step comes from `--ecoma-delay-step` (60ms, declared in `tokens.css`), consumed via `calc()` on `animation-delay`; it is deliberately **not** mapped to a Tailwind `delay-*` utility because that means `transition-delay`, a different mechanism.
- The index is capped: `[animation-delay:calc(min(var(--stagger-index,0),8)*var(--ecoma-delay-step))]` — long lists never drift past 8 steps (≈0.5s); the total wait stays inside the deliberate band.
- The preset is `animate-ecoma-spring-in`; gate the whole effect with `motion-safe:` (or rely on `press-key`-style media gating in shared classes). Under reduce the group appears instantly, fully visible — the from-only keyframes guarantee no stuck-transparent state.

`prefers-reduced-motion: reduce` is handled entirely in CSS, with no JS:

1. **Gate with `motion-safe:`** on state-driven animate classes (never `motion-reduce:animate-none` alongside an animate class): under reduce the class matches no selector, so no animation is applied, and reka Presence sees `animation-name: none` and unmounts instantly on close.
   - Why `motion-safe:` is mandatory: Tailwind sorts `data-[state=...]` variants **after** `motion-reduce:` in the generated CSS, so `motion-reduce:animate-none` would **lose** to `data-[state=open]:animate-ecoma-overlay-in` when both apply. `motion-safe:` removes the ordering conflict because, under reduce, no declaration of the animation exists at all.
2. **Color transitions** keep the existing pattern: `motion-reduce:transition-none` on every element carrying a `transition-*` class (property-level kill — the duration remains in the computed style but no property animates).
3. **No state change is lost**: toggling a Switch still flips `data-state`/`aria-checked` instantly; a Select listbox still opens and remains keyboard-selectable; a dialog still opens and closes instantly. Motion is dropped, feedback is not.
4. Durations are never shortened to "reduce" — kill at the property/animation level. No infinite-loop animation, parallax, or large zoom in this system; the loader spin is the single sanctioned exception (busy state).

Verification: the `ReducedMotion` stories (Foundation/Motion, Primitives/Dialog) emulate the media feature for real via CDP (`Emulation.setEmulatedMedia`) — they never conclude by reading the source CSS.

## Presence timing (reka-ui overlays)

- Dialog **has both enter and exit animations**: reka `usePresence` keeps the element in the DOM until the exit's `animationend` (`unmountSuspended` → `ANIMATION_END`), and focus returns to the trigger only after unmount completes. Content never disappears from the accessibility tree mid-flight.
- Tooltip and Select **have enter animation only** (closing must be instant — a tooltip must not flicker while the pointer sweeps across triggers; a select must not make the user wait on reopen).
- **Animate classes must be gated on `data-state`** (even for enter-only): on close the class stops matching, computed `animation-name` returns to `none`, and Presence unmounts immediately. With a bare mount-time animate class, Presence sees an animation name still attached to the element and hangs in `unmountSuspended` waiting for an `animationend` that never fires — the element gets stuck in the DOM. Note that Tooltip's `data-state` values are `delayed-open`/`instant-open`/`closed`, not `open`/`closed` as in Dialog/Select.

## Component motion spec

| Component     | States/interactions                          | Motion                                                                                                                                                                                                                                                         | Reduced motion                                                               |
| ------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Button        | hover/active/focus-visible, press            | instrument press via `press-key`: down crisp (all segments micro/standard), release resonant (transform segment standard/spring) + `motion-safe:active:scale-95`; hover/active colors at micro/standard                                                        | `motion-reduce:transition-none` — no press scale, no rebound, colors snap    |
| Button        | loading                                      | spinner SVG `motion-safe:animate-ecoma-loader`, `aria-hidden`; button stays enabled with `aria-busy`; consumer click and the click sound are blocked (`preventDefault`)                                                                                        | static arc (no spin); busy state conveyed by `aria-busy` + label             |
| Input         | focus ring, invalid border                   | `transition-colors duration-micro`                                                                                                                                                                                                                             | `motion-reduce:transition-none`                                              |
| Textarea      | same as Input                                | `transition-colors duration-micro`                                                                                                                                                                                                                             | `motion-reduce:transition-none`                                              |
| Checkbox      | focus, checked colors, indicator, press      | box: `transition duration-micro` + `motion-safe:active:scale-95`; indicator fade-in enter-only (gate `data-[state=checked/indeterminate]`)                                                                                                                     | indicator appears instantly, disappears instantly on uncheck; no press scale |
| Radio-group   | item highlight, focus, dot, press            | item: `transition duration-micro` + `motion-safe:active:scale-95`; dot fade-in enter-only (gate `data-[state=checked]`)                                                                                                                                        | dot appears instantly, disappears instantly on reselect; no press scale      |
| Switch        | track color + thumb slide + press            | track `transition duration-micro` (+ `motion-safe:active:scale-95`); thumb `transition-transform duration-micro`                                                                                                                                               | no slide — position changes instantly via data-state; no press squash        |
| Select        | trigger focus/chevron; listbox open          | trigger `transition-colors duration-micro`; chevron rotates 180° at `duration-micro`; content fade-in enter-only                                                                                                                                               | chevron snaps back to 0°; listbox appears instantly, closes instantly        |
| Dialog        | open/close overlay + panel                   | overlay fade in/out; content fade+scale in/out (Presence holds until animationend)                                                                                                                                                                             | open/close instantly, content fully present                                  |
| Tooltip       | hover/focus open                             | content fade-in enter-only (gate `delayed-open`/`instant-open`)                                                                                                                                                                                                | appears instantly, closes instantly                                          |
| Tabs          | active trigger color; content appears; press | trigger `transition duration-micro` (color, shadow, `motion-safe:active:scale-95`); content fade-in enter-only (gate `data-[state=active]`)                                                                                                                    | color snaps; content appears instantly, unmounts instantly on tab switch     |
| Dropdown-menu | trigger hover/focus + chevron; menu open     | trigger `transition-colors duration-micro`; chevron rotates with the `open` model at `duration-micro`; content fade-in enter-only (modal=false, no exit animation)                                                                                             | color/chevron instant; menu appears instantly, closes instantly              |
| Combobox      | anchor focus ring, chevron; listbox open     | anchor `transition-colors duration-micro` (focus-within); chevron rotates with the `open` model at `duration-micro` (the reka anchor does NOT emit data-state); content fade-in enter-only                                                                     | ring/chevron instant; listbox appears instantly, closes instantly            |
| Toast         | toast enter/exit; close icon hover/focus     | enter fade-in + EXIT fade-out (both gated motion-safe via `data-[state=open/closed]`) — reka Presence holds mounted until animationend so the exit completes; close icon `transition-colors duration-micro`. First non-Dialog component with an exit animation | enter/exit instant (Presence unmounts immediately), icon color snaps         |
| Badge         | static (status indicator)                    | No motion needed — not interactive                                                                                                                                                                                                                             | —                                                                            |
| Label         | static                                       | No motion needed                                                                                                                                                                                                                                               | —                                                                            |
| Field         | static (label/description/error)             | No motion needed — errors must never be animated out of view                                                                                                                                                                                                   | —                                                                            |
| Ecoma-logo    | static (brand mark)                          | No motion needed — brand identity                                                                                                                                                                                                                              | —                                                                            |

Switch has one RTL caveat: the `ltr:`/`rtl:` mirror pair matches via `:dir()` or the `[dir]` attribute — a subtree made RTL only through CSS `direction: rtl` (no `dir` attribute) does not activate the variants and the thumb will not slide. Embedding apps must set `dir` on the subtree when targeting browsers without `:dir()`. Details in the `switch.variants.ts` comment.

### Deliberate non-motion decisions

States deliberately without motion — recorded so they are not mistaken for omissions:

- **Disabled snap** (`disabled:opacity-50`): disabling feedback must be immediate. On color-only controls (Input, Textarea, the select-style triggers) opacity is not among the transitioned properties, so the change snaps. Press controls (Button, Checkbox, Radio-group, Switch track, Tabs trigger) use full `transition` at `duration-micro`; the disabled opacity change rides the micro transition, which still reads as instant.
- **Busy/loading**: implemented on Button via the `loading` prop: a spinner SVG gated `motion-safe:animate-ecoma-loader` and `aria-hidden`; the button stays enabled (focus preserved, assistive tech reads `aria-busy`) while consumer clicks and the click sound are blocked; under reduced motion the arc is static and `aria-busy` + the label carry the state. Other primitives have no busy API; when one is needed, wire it into the loader token and extend this entry.
- **Press/active feedback**: decided and implemented: pressable controls (Button, Checkbox, Radio-group, Switch track, TabsTrigger) get `motion-safe:active:scale-95` on a full `transition` at `duration-micro` (the shared rule is documented in `libs/ui/primitives/button/src/lib/button.variants.ts`); field-style triggers (Dropdown-menu, Select, Combobox) get none, because their popover enter animation is the response to pressing them. Scale is pure decoration, hence the motion-safe gate. The original blanket no-overshoot rule was deliberately relaxed (2026-12): Button additionally carries the `press-key` instrument contract — crisp attack, resonant spring release on the transform segment only — while the small controls stay crisp two-way micro; details in the Instrument press section.
- **Check↔Minus swap** of the Checkbox entering/leaving indeterminate: hard cut — both icons live in the same Presence element; animating the icon swap has no perceptual value.
- **Field error**: errors are never animated (policy), so the layout jump of content below the field is instant — accepted under the "errors must not be hidden" policy.
- **Composition without a pinning story**: select/tooltip inside a dialog portal to body and are expected to compose normally — no story pins this yet; add one when a real use case exists.
- **Toast swipe**: reka's close-on-swipe works at the JS layer (single pointer, with an escape path via the close button); the follow-the-finger translate effect is not styled (`shortcut:` in `toast.variants.ts` — upgrade when visual drag feedback is needed).

## Evidence versus convention

The specific values and asymmetries in this system are **conventions** — aligned with Material's shipped curves (identical cubic-beziers in `mdc-animation`) and inside Material 3's sanctioned web fallback — not perceptual research. Treat as **hard-backed**: feedback must begin within ≈100ms of the gesture (response-onset limit; state applies instantly, animation decorates); only `transform`/`opacity` animate cheaply (layout properties re-run layout/paint per frame); large-scale movement, parallax, spinning, and sustained ~0.2Hz oscillation are vestibular triggers that reduced motion must remove; a state change disabled under `reduce` must be re-conveyed by another channel; audible audio requires user activation (browser autoplay policy). Exit-faster-than-enter, the three duration tiers, the spring release bound to transform-only, the 60ms choreography step with its cap of 8, the sub-100ms sound length, the hover-sound ban, and the global-mute requirement are conventions with rationale, kept consistent platform-wide.

## Exceptions and extension rules

- **Never hardcode new durations/easings in a component**: every timing/easing belonging to the motion system goes through a token. A genuinely exceptional case must record the reason in a comment at the class and be documented here by token name and reason, never by value.
- **No global selectors that affect motion unintentionally**: keyframe presets are intentional global definitions (the only activity is an animation-name attached via a utility); there is no global `* { transition ... }`.
- **Classes must be literals** — the Tailwind scanner cannot see classes assembled by template interpolation (`duration-${name}` generates no utility).
- **No animation framework/runtime** (motion-one, GSAP, tailwindcss-animate…): pure CSS keyframes plus reka data-state cover current needs.

## Testing

- **Browser enforcement**: `Foundation/Motion` — `MotionContract` (every token resolves including `--ecoma-delay-step`, `transition-*` defaults come from the token, presets — including `spring-in` — have the correct name/duration/easing, light ≡ dark), `TransitionRuns` (a real transition runs the correct duration, measured via `getAnimations().finished` — no fixed sleeps), `ChoreographyDelay` (computed `animation-delay` is exact multiples of `--ecoma-delay-step`, index capped at 8), `ReducedMotion` (CDP emulation: transition killed at property level, preset disappears, color feedback still applies instantly).
- **Component stories**: Dialog `EnterExitMotion` (computed animation per data-state, panel stays centered mid-animation, interrupt during ENTER — the exit preset takes over, the exit keeps the element in the a11y tree until animationend, interrupt during exit — flipping `open` while Presence is in `unmountSuspended` — restores the correct in preset), Dialog `LongTitleAndDescription` (vertical scroll inside the panel), Dialog/Tooltip/Select `ReducedMotion`/`FadeInMotion`, Select chevron rotate 180°/0°, Checkbox/RadioGroup `IndicatorMotion` (fade-in gated on data-state, instant unmount on uncheck), Switch `ThumbMotion` (duration-micro, RTL direction reversed via the `dir` attribute, under reduce aria-checked still flips instantly), Tabs `FadeInMotion`/`TriggerColorTransition` (content fade gated `data-[state=active]`, trigger color micro), Dropdown-menu `FadeInMotion`/`TriggerColorTransition` (chevron follows the open model, menu closes instantly), Combobox `FadeInMotion`/`AnchorColorTransition` (chevron + focus-within ring on an opaque background), Toast `FadeInFadeOutMotion` (exit fade-out ease-exit, item held until animationend) and `ReducedMotionInstant` (enter AND exit both `none`, removed immediately), Button `ReducedMotion` (CDP: `transition-property` contains transform and background-color in the baseline, `none` under reduce), `KeystrokePress` (real CDP press-and-hold via `vitest/browser` `userEvent.pointer` keys notation — `down`/`up` flags are a no-op in vitest 5.1.2: at rest the transition timing list contains the spring release, held `:active` timing contains only standard and the press `scale` property applies, release restores spring — crisp attack, resonant release) plus `Loading`/`LoadingReducedMotion` (`aria-busy` set, button stays enabled, spinner `aria-hidden` running `ecoma-loader-spin`; under reduce the animation name drops to `none` while the arc stays fully visible).
- **Unit**: `motion-tokens.test.ts` (no duplicate names/aliases), `index.test.ts` pins the public API.
- Run: `pnpm nx test storybook` (Chromium), `pnpm nx run-many -t test -p ui-foundation ui-button ui-checkbox ui-radio-group ui-dialog ui-tooltip ui-select ui-switch ui-tabs ui-dropdown-menu ui-combobox ui-toast`.

## References

- Accessibility standard (focus ring/hover contrast, target size, WCAG 1.4.13 tooltips): [accessibility.md](./accessibility.md).
- Component engineering contract: [component-engineering.md](./component-engineering.md).

External sources:

- WCAG 2.3.3 Animation from Interactions (AAA; intent + essential-motion logic): <https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html>
- MDN `prefers-reduced-motion` (semantics, opacity-substitute pattern): <https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion>
- WebKit, responsive design for motion (vestibular trigger taxonomy): <https://webkit.org/blog/7551/responsive-design-for-motion/>
- Material 3 easing and duration tokens (convention reference): <https://m3.material.io/styles/motion/easing-and-duration/tokens-specs>
- web.dev animations overview (compositing pipeline): <https://web.dev/articles/animations-overview>
- NN/g response time limits (0.1s / 1s / 10s bands): <https://www.nngroup.com/articles/response-times-3-important-limits/>
