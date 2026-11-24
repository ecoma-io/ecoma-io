# SQL Rules

Precision: Favor precision over recall; report only violations you can point to in the diff.

- `COMMENT ON` text in migrations must be English, including when editing an existing comment; the product has not shipped, so rewriting a comment in place is allowed (no forward-fix migration needed for comment-only changes).
- Migrations must be forward-only; never edit an already-applied migration's structure.
- Schema changes must state nullable/default semantics explicitly.
