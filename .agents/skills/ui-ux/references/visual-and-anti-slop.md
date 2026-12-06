# Visual design and anti-slop

What makes Ecoma UI look intentional rather than generated: visual decisions that can defend themselves, and the recognized failure patterns of AI-produced interfaces. This file names the slop patterns so they can be caught in critique; it does not rank aesthetic choices — consistent, rationale-backed style is legitimate however it looks. The root cause of AI slop is distributional convergence: unguided generation clusters on the safe, "offends-no-one" center of its training data, so output looks default rather than decided.

## Anti-slop taxonomy

**Aesthetic slop** (visual patterns that read as unauthored):

| Pattern                                                                                                                                                                                                                                           | Why it fails                                                                                                             | Correction                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Default gradient aesthetic (purple/blue mesh, glassmorphism-by-default)                                                                                                                                                                           | Decoration with no information role; date-stamps generated output                                                        | Gradient/glass only with a stated function (depth over imagery, focus isolation) and token-backed colors                                                |
| Emoji as decoration or icon system                                                                                                                                                                                                                | Inconsistent rendering, informal tone, not in the icon system                                                            | Icons from the icon library (lucide) sized to text; emoji only in user content                                                                          |
| Uniform equal-width card grids for unrelated content                                                                                                                                                                                              | Fake rhythm implies fake equivalence                                                                                     | Hierarchy first: primary content dominant, secondary visually subordinate; grids only for genuinely parallel items                                      |
| Over-rounded everything (large radii on small controls)                                                                                                                                                                                           | Breaks the physical metaphor; misaligns optically                                                                        | Radius from the platform's declared scale, matched to control size (Tailwind's scale today — declared in `foundations.md`)                              |
| Shadow/glow stacking                                                                                                                                                                                                                              | Competing depth cues flatten hierarchy                                                                                   | One elevation system, one shadow per layer at most (Tailwind's shadow scale today — declared in `foundations.md`)                                       |
| Inter-font defaultism / random font stacks                                                                                                                                                                                                        | Unauthored look; brand inconsistency                                                                                     | The declared platform stack (Tailwind's system stack today — `foundations.md`); declaring a family is a platform decision                               |
| Invented semantics for color (a new "info green")                                                                                                                                                                                                 | Duplicates what semantic tokens mean                                                                                     | New meaning → new semantic token → verified pairs (`foundations.md`)                                                                                    |
| Decorative motion (parallax, bounce, autoplay loops)                                                                                                                                                                                              | Motion that says nothing; accessibility hazard                                                                           | Motion passes `motion.md` (meaningful, token-timed, reduced-motion-safe)                                                                                |
| Scattered entrance motion (fade-and-slide-up on every section, hover transitions on every card)                                                                                                                                                   | Scattered micro-motion reads as generated; one orchestrated moment reads as authored                                     | Spend motion in one orchestrated load moment per page (Anthropic guidance, Sources below); everything else answers a user action and passes `motion.md` |
| Template chrome regardless of subject (ALL-CAPS eyebrow labels, middle-dot meta strings "A · B · C", "WORD — fragment" labels, tinted near-black #0B0B0B/#111 instead of true black, monospace for small data labels, trailing "→" on every link) | Chrome applied without relation to content is the clearest unauthored tell                                               | Structural devices must encode information about this content; drop them when they do not                                                               |
| Numbered markers (01/02/03) on content that is not a sequence                                                                                                                                                                                     | Fake structure implies false order                                                                                       | Number only genuinely sequential content; use hierarchy for the rest                                                                                    |
| Convergent "tasteful" clusters (cream + serif display + terracotta accent; acid-green-on-near-black; broadsheet hairline/zero-radius look)                                                                                                        | Yesterday's correction is today's default; recognizable cluster defaults date the output as strongly as purple gradients | Cluster choices only as brand decisions with written rationale — the brief's own words win over any default                                             |

**Integrity slop** (dishonest output — blocking, not stylistic):

- **Fabricated metrics/claims**: invented numbers ("10k+ users", "99.9% uptime"), fake testimonials, fake customer logos. Every displayed figure must have provenance — real, derived from real input, or clearly marked as sample data. LLMs confidently hallucinate that they followed instructions they did not, and misreport the constraints their own invented data meets; never trust generated content's self-report.
- **Fake completeness**: features rendered but not functional (a search box that searches nothing) without labeling them as previews.
- **Placeholder shipped as content**: dummy text or fabricated demo rows reaching users — fake data also weakens design evaluation itself, hiding interface flaws behind uniform, unrealistic content.
- **Stolen coherence**: mixing another product's visual language with Ecoma's brand, producing an off-brand pastiche.

## Rationale discipline

Every visual decision must survive one question: **"why this, here?"** — with an answer in terms of function, hierarchy, brand, or accessibility. "It looks modern" is not an answer. In practice:

- Color: which token pair, and is its contrast verified for this use?
- Spacing/scale: which scale step, and what does it group or separate?
- Type: which size/weight step on the declared platform stack, and why this prominence?
- Motion/sound: what does it communicate? (`motion.md`, `sound.md`)
- Layout: what reading order does it produce?

A change that cannot articulate what it improves (for the user, not the reviewer) is decoration; strip it or justify it.

## Critique method

When reviewing a UI change, run these questions (derived from NN/g critique practice and the taxonomy above):

1. What is this screen's primary job, and does the hierarchy lead to it in under a second?
2. Which single element is the hero, and does everything else stay quiet around it?
3. Which elements could be removed with no user cost? (Rams test)
4. Does every interactive element look like what it does?
5. Are all states designed (`interaction-and-states.md` inventory)?
6. Is any content fabricated, and what is the provenance of each displayed number? Is anything placeholder-shipped?
7. Does it use only platform tokens/primitives, or does it fork the system?
8. Would this output fit any other brief just as well? If yes, what makes it a decision for _this_ product rather than a default?
9. Would this look "right" next to the rest of the product? If not, is the divergence argued?
10. Does every structural device (borders, dividers, labels, numbering) encode real information, or is it decoration? Is anything numbered that is not a sequence?
11. Does it survive reduced motion, muted sound, keyboard-only, and 200% zoom?
12. Which WCAG criteria could this touch, and what is the evidence for them?

Keep critique answerable against user goals: "I don't like this layout" reformulates to "does this layout make the user's goal easier?"; demand evidence for claims like "users won't hunt for it" — asserted without testing is pseudoevidence, not critique.

Verdicts name the violated reference (this file, `foundations.md`, WCAG criterion, or a token contract), not taste.

## Boundary with taste

Do not encode these as absolute bans: a brand gradient, a playful radius, or a sound-emphasized moment is legitimate **when it is a platform- or brand-level decision with rationale** (and, where applicable, a11y verification). The invariant is _rationale and consistency_, not minimalism. What is never legitimate: fabricated content, divergence without rationale, decoration that harms accessibility.

Ecoma's platform character is a set of tensions, not absolutes — minimal but never careless, modern but never trend-chasing, technical but never dry, professional but never stiff, premium but never ostentatious, creative but never slop (definitions: `foundations.md`). One consequence for critique: system consistency governs structure and behavior (tokens, states, a11y contracts), while expressive identity is authored per primitive. A component that could be swapped for a generic one without losing anything is itself a slop pattern — the mass-produced feel the philosophy forbids — and so is "identity" that breaks behavioral consistency.

## Sources

- NN/g design critique method (critique vs review, goal-based questions): <https://www.nngroup.com/articles/design-critiques/>
- NN/g avoiding derailed critiques (failure modes, pseudoevidence): <https://www.nngroup.com/articles/derailed-design-critiques/>
- NN/g critique in the AI era (define "what good looks like" as testable criteria): <https://www.nngroup.com/articles/ai-era-critique/>
- NN/g aesthetic-minimalist heuristic ("communicate; don't decorate"): <https://www.nngroup.com/articles/aesthetic-minimalist-design/>
- NN/g users' real data (fake data weakens findings): <https://www.nngroup.com/articles/users-real-data/>
- Anthropic, improving frontend design through skills (distributional convergence, slop definition): <https://claude.com/blog/improving-frontend-design-through-skills>
- Anthropic prompting best practices, frontend aesthetics (avoid-list, one orchestrated motion moment): <https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices>
- Anthropic `frontend-design` skill (convergent cluster taxonomy, template chrome, boldness-in-one-place): <https://github.com/anthropics/skills/tree/main/skills/frontend-design>
- Wikipedia, AI slop (tertiary overview; "superficial competence, asymmetric effort"): <https://en.wikipedia.org/wiki/AI_slop>
- Rams' ten principles (Vitsoe): <https://www.vitsoe.com/us/about/good-design>
- Norman, signifiers and feedback (book; cite by chapter)
- WCAG 1.4.1 Use of Color: <https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html>

Not cited (unverified): community slop lore (emoji-overuse statistics, lorem-ipsum defaulting, fake "+247% growth" metrics as documented patterns) — no primary source survived verification; the Vercel/v0/shadcn guidance often quoted on this topic could not be fetched. Claims in this file rest only on the sources above.
