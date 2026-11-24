---
name: gh-auth-device-login
description: "Log in the GitHub CLI (gh) in a headless, non-interactive environment using the device flow, where the agent reads the one-time code and login URL from command output and sends them to the user. USE WHEN gh commands fail with 'gh auth status' showing not logged in, 'To get started with GitHub CLI', 'authentication required', or when the user asks to log in gh / GitHub CLI. EXAMPLES: 'gh not logged in', 'login github cli', 'gh: To get started with GitHub CLI, please run: gh auth login'."
---

# gh CLI Device-Flow Login (Headless)

Your shell has no TTY. A direct `gh auth login --web` dies at the "Press Enter"
prompt with `could not prompt: EOF`. This skill works around that: run the
login in the background through a pseudo-TTY, read the one-time code and URL
from its output, and give them to the user. The user authorizes in any browser,
on any device. The token never passes through you — gh stores it in its own
keyring.

## Step 1 — Check first

Run `gh auth status`. If it says `✓ Logged in to github.com`, stop — nothing to
do. Only continue when it reports not logged in.

## Step 2 — Start the login in the background

Copy-paste this command and run it in the background (do not run it in the
foreground — it blocks for minutes while polling for the user's approval):

```bash
printf '\n' | script -qec "gh auth login --hostname github.com --git-protocol https --web" /dev/null
```

What each part does (do not remove any part):

- `script -qec "..." /dev/null` — wraps gh in a pseudo-TTY so its prompt works.
- `printf '\n'` — answers the "Press Enter to open ... in your browser" prompt.
- `--hostname github.com --git-protocol https` — skips gh's interactive
  host/protocol menus, which cannot be answered from a pipe.
- `--web` — selects the device flow: gh prints a code and URL instead of
  requiring a local browser.

If the repo's remote points to a GitHub Enterprise host, replace
`github.com` with that hostname (read it from `git remote get-url origin`).

## Step 3 — Read the code and URL, send them to the user

Wait a few seconds, then read the background output. It contains:

```text
! First copy your one-time code: ABCD-1234
- Press Enter to open https://github.com/login/device in your browser...
```

Send the user a message with both values, for example:

> Mở <https://github.com/login/device> trong browser và nhập mã: `ABCD-1234`

Notes:

- `! failed to open browser` in the output is normal in a headless
  environment — ignore it and keep waiting.
- The one-time code is safe to show: it is useless without the user's own
  GitHub sign-in.
- The URL is always `https://github.com/login/device` (or
  `https://<hostname>/login/device` for Enterprise).

## Step 4 — Poll until login completes

Do not kill the background process while the user is entering the code. Check
the background output (and `gh auth status`) until you see:

```text
✓ Authentication complete.
✓ Logged in as <username>
```

Then verify with `gh auth status` and report the account name to the user.

If the output says the code **expired** (codes last about 15 minutes), kill the
background process and restart from Step 2 to get a fresh code.

## Hard rules

- Never read, echo, or paste the access token (`gho_...`, `ghp_...`). gh saves
  it to the keyring itself; you only ever see the code and the URL.
- Never use `gh auth login --with-token` unless the user explicitly hands you a
  token. Never invent, guess, or reuse a token.
- Never run `gh auth login` in the foreground in a non-TTY shell — it fails
  with EOF and wastes a device code.
