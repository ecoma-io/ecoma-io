# Infrastructure lane (GitHub Actions + container images)

Two surfaces whose "dependencies" are not lockfiles: pinned composite
actions and base images. Both execute third-party code in privileged
positions, so every bump here is gated (see SKILL.md), even when a
version comment suggests a trivial change.

## GitHub Actions

- House policy lives in `.github/AGENTS.md` and is enforced by zizmor +
  jactionlint through `nx lint github`: every `uses:` is pinned to a
  full commit SHA with a trailing version comment. Never convert a SHA
  pin to a tag ref; never bump a SHA without swapping the comment.
- An actions "update" is mostly a supply-chain review: osv-scanner does
  not cover workflows. Advisories for actions DO exist (the GitHub
  Advisory Database has an `actions` ecosystem — query it during
  triage), and the workflow-side detector is zizmor's audit catalog
  (already enforced via `nx lint github`; see `.github/AGENTS.md`).
  For any bump: read the release notes / changelog for every release
  between the pinned version comment and the target, note behavior
  changes that affect the calling workflows, THEN swap the SHA and its
  comment in one change.
- Internal reusable workflows and composite actions under
  `.github/` are code, not dependencies — changes there follow normal
  review, not this lane.
- Verify with `nx lint github` (zizmor + jactionlint; findings fail by
  design), then the touched workflows' own run paths
  (`workflow_dispatch` entry points where available).
- Commit scope for anything under `.github/`: `github`.

## Container images

- Dockerfiles live with their owning Nx project (currently one, under
  `infras/containers/`); the owning project is also the commit scope.
- Base image tags are dependencies: bumping a tag changes the OS, the
  engine, and every apt package in the image — gate before bumping, and
  bump BOTH stages in a multi-stage Dockerfile in the same change
  (builder and final must not drift). A tag is a mutable pointer; a
  digest pins content. This workspace pins by versioned tag (the tag
  encodes the component versions); if stronger content pinning is ever
  wanted, that is a policy change to gate, not a routine bump. The
  base-tag version scheme is that image's own contract — read the
  image's release notes to map tag → component changes before choosing
  the next tag.
- OS-package vulnerabilities inside an image are a rebuild problem:
  remediate by moving to a base that contains the fix — never by
  ad-hoc apt pinning or a per-run upgrade step in the Dockerfile (both
  anti-patterns, hadolint-visible). An ad-hoc patch is a gate item,
  not a fix.
- Verification: the owning project's `lint` target runs the Dockerfile
  tooling (hadolint, dockerfmt, and trivy's Dockerfile scanner via the
  devtools dockerfile class in `lint-format.json` — trivy runs per
  file, not per repo). A full image scan (trivy image mode) applies
  only once an image build target exists for the project; until then,
  filesystem-level scanning is the available surface.
- Known DS findings (e.g. USER root in a builder stage) may be
  intentional and annotated; an annotation is a claim to re-verify, not
  a rubber stamp. hadolint ignore-comments do not suppress trivy.
