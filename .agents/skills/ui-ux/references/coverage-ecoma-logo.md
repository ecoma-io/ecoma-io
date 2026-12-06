# EcomaLogo

| Criterion                       | Level | Applicability | Requirement / behavior                                                                                                                                | Verification                                                                                                      |
| ------------------------------- | ----- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1.1.1 Non-text Content          | A     | Yes           | The SVG logo has `role="img"` + `aria-label="ecoma.io"` — an explicit accessible name, independent of the drawing                                     | Story `Default` — asserts `aria-label`; axe image-alt across all stories                                          |
| 1.3.2 Meaningful Sequence       | A     | Yes           | The mark → wordmark visual order holds in both LTR and RTL; the RTL variant is a true geometric mirror (not just an attribute flip)                   | Story `RtlDirection` — DOMMatrix for the real transform, geometry mirrored via bounding rect, bbox order reversed |
| 1.4.3 Contrast — wordmark       | AA    | Yes           | The wordmark uses the `foreground` token on the `background` background (pair enforced at Foundation)                                                 | `ContrastMatrix`; story `ContrastLightTheme` explicitly wraps `.light`                                            |
| 4.1.2 Name, Role, Value         | A     | Yes           | An anchor wrapping the logo has exactly one tab stop and a full accessible name — composition does not duplicate focus                                | Story `BrandLink` — `userEvent.tab()` counts 1 stop, asserts the anchor name                                      |
| 1.4.1 Use of Color / Responsive | —     | N/A           | The logo is monochrome per token, conveys no information by color; sizing flexes by intrinsic ratio without changing context (story `ConsumerSizing`) | —                                                                                                                 |

---

Index and vocabulary: [accessibility-coverage.md](accessibility-coverage.md) · Standard and test requirements: [accessibility.md](accessibility.md)
