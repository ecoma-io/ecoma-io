# Sound standard

Interaction sound effects for the Ecoma UI system, applying to all Ecoma UI packages (`libs/ui/**` and `libs/foundation/ui-foundation`). The Ecoma-specific presets and the sound API referenced here are defined in the foundation package: the sound foundation lives in `libs/foundation/ui-foundation/src/sound/sound.ts` and synthesizes audio with the Web Audio API — no audio files, no new runtime dependency, no per-component audio context. Storybook is the centralized verification environment (stories colocated, run as browser tests through the `storybook` project).

> Sound is feedback for a meaningful interaction, not decoration: it plays only in events caused by a real user (pointer click, Enter/Space on a focused control). Never on hover, focus, programmatic opens, or remote state changes.

## Public API

| Function                   | Role                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------- |
| `playSound(preset)`        | Plays one preset. Never throws, never blocks the UI; a sound failure is a no-op.   |
| `setSoundEnabled(enabled)` | Global on/off switch. Enabled by default.                                          |
| `setSoundVolume(volume)`   | Global volume 0–1 (clamped; default in `sound.ts`). Non-finite values are ignored. |
| `soundPresetNames`         | List of presets, used to derive the `SoundPresetName` type.                        |

`playSound` takes a preset name — UI components **never** touch `AudioContext`, oscillators, or gain; the entire lifecycle lives in the foundation.

## Presets

| Preset   | Sound           | Consumer                   |
| -------- | --------------- | -------------------------- |
| `click`  | Downward sweep  | Button, Select trigger     |
| `toggle` | Upward sweep    | Switch                     |
| `check`  | Downward sweep  | Checkbox, Radio-group item |
| `select` | Ping (no sweep) | Select item                |

Each tone stays under the 100ms band with a fast attack plus exponential decay envelope — repeated clicks stay unobtrusive, with no "pop". (Exact tone data — waveforms, frequencies, per-tone duration and gain — in the `soundPresetTones` table in `libs/foundation/ui-foundation/src/sound/sound.ts`.)

## AudioContext lifecycle

1. **Lazy initialization on the first play**, inside the click handler — inside real user activation with no async in front, so activation is not lost and the autoplay policy is never tripped.
2. **One shared context** for the whole app; the constructor is read from `window` at each play call (SSR has no `window` → no-op; tests can substitute the constructor).
3. `suspended`/`interrupted` → call `resume()` (promise voided with catch, no unhandled rejection); `closed` → rebuild; missing/throwing constructor → no-op and retry on the next play.
4. **Throttled per preset** (interval in `sound.ts`): rapid clicking does not pile up sound; the timestamp is recorded only after scheduling succeeds, so a failed play never swallows the next valid one.

## Component integration conventions

- Attach `@click="playSound('<preset>')"` on the root control; a consumer's `@click` listener is merged by Vue — both run, neither swallows the event.
- A `disabled` control produces no native click event → it is automatically silent, with no check needed in the component.
- Keyboard activation (Enter/Space on a button) produces a native click event → it sounds exactly like a pointer click.
- Components get no sound prop; global opt-out is the app's job via `setSoundEnabled(false)`.

### Integrated components

| Component        | Preset             | Attachment point                          |
| ---------------- | ------------------ | ----------------------------------------- |
| Button           | `click`            | Root `<button>` (`button.vue`)            |
| Switch           | `toggle`           | `SwitchRoot` (`switch.vue`)               |
| Checkbox         | `check`            | `CheckboxRoot` (`checkbox.vue`)           |
| Radio-group item | `check`            | `RadioGroupItem` (`radio-group-item.vue`) |
| Select           | `click` + `select` | Trigger and `SelectItem` (`select.vue`)   |

Note: Button routes the `click` preset through its own `handleClick` rather than a plain `@click` binding — `inheritAttrs` is disabled so the component can block both the consumer handler and the sound while `loading` is true. The convention above still describes the pattern for every other integrated component.

### Components not integrated (intentional)

- **Dialog / Dropdown-menu**: opening follows a trigger click — the trigger is a Button (asChild) that already played `click`; an open/close sound would double up. Closing via Esc/outside-click is not a real click and the user is deliberately leaving the context — a close sound is only noise.
- **Tabs**: the trigger is a button (which already has `click` when rendered as Button); a separate tab sound is redundant.
- **Tooltip / Toast / Input / Textarea**: hover, automatic toasts, and typing are not interactions worth sounding.
- **Combobox**: typing-first like Input — the chevron opens the same popup that focusing and typing open, so the pointer path gets no separate sound. (Select differs: it has no typing entry, its trigger click is the primary interaction, so it plays `click`.)
- **Radio-group keyboard**: arrow-key selection is coordinated internally by the root (no click event) — keyboard users hear no selection sound; this is an accepted limitation, not hacked around by watching model changes (which cannot distinguish user-driven from programmatic changes).

## Reduced Motion & Accessibility

Sound is not bound by `prefers-reduced-motion` (motion ≠ sound; no product policy reduces sound with motion). Sound is a secondary channel — every primary feedback (state, `aria-checked`, focus) never depends on audio; with sound disabled or failed, UI behavior is unchanged.

Verification: the `SoundPresets` story (Foundation/Sound) and `ClickSound` (Primitives/Button) run in a real Chromium browser — oscillators are counted via patching `createOscillator`, and silence is asserted for disabled controls; Button's unit tests additionally assert that no sound plays while `loading`.

## References

- Motion standard (timing, presets, reduced-motion contract): [motion.md](./motion.md).
- Accessibility standard (feedback channels, WCAG coverage): [accessibility.md](./accessibility.md).
- Component engineering contract: [component-engineering.md](./component-engineering.md).

External sources:

- Chrome autoplay policy (user activation for audible audio): <https://developer.chrome.com/blog/autoplay/>
- Web Audio API overview (AudioContext lifecycle): <https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API>
- Material Design 2, sound usage (the only published design-system sound guidance; page since removed from material.io, no verified archive snapshot — cite by title, historical reference only)
