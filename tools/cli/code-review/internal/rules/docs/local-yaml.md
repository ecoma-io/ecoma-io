# YAML and Config Review Rules

Favor precision over recall: report only defects that are likely real. Treat correctness and security findings as blocking.

- Duplicate keys: the later value silently wins — check for a key defined twice in one mapping.
- Indentation-sensitive structure: a two-space shift can move a key under the wrong parent — verify nesting matches intent.
- Unquoted values that YAML parses as non-strings: `on`, `off`, `yes`, `no`, version-like numbers (`1.10`), and values starting with special characters.
- Secrets in plaintext: credentials, tokens, and private keys belong in a secret manager, not in the config file.
- Anchors and merges (`&`, `*`, `<<`) resolving to unexpected values after the change.
