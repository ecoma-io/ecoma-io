# Infrastructure lane (GitHub Actions + container images)

Two surfaces whose "dependencies" are not lockfiles: pinned composite
actions and base images. Both execute third-party code in privileged
positions, so every bump here is gated (see SKILL.md), even when a
version comment suggests a trivial change. Resolved versions here are
read from SHA pins, tags, and comments — not from a lockfile; apply
SKILL.md's vulnerability-response step to the pin itself.

## GitHub Actions

- House policy lives in `.github/AGENTS.md` and is enforced by zizmor +
  jactionlint through `nx lint github-configs`: jactionlint's
  `unpinned-uses` enforces a full commit SHA on every `uses:`; zizmor's
  hash-pin audit covers `actions/*`. The trailing version comment on
  each pin is house policy only — NO tool enforces it, so "never bump a
  SHA without swapping the comment" is a review obligation, not a lint
  gate. Never convert a SHA pin to a tag ref.
- An actions "update" is mostly a supply-chain review: osv-scanner does
  not cover workflows. Advisories for actions DO exist (the GitHub
  Advisory Database has an `actions` ecosystem — query it during
  triage), and the workflow-side detector is zizmor's audit catalog
  (already enforced via `nx lint github-configs`; see
  `.github/AGENTS.md`). For any bump: read the release notes /
  changelog for every release between the pinned version comment and
  the target, note behavior changes that affect the calling workflows,
  THEN swap the SHA and its comment in one change.
- Internal reusable workflows and composite actions under
  `.github/` are code, not dependencies — changes there follow normal
  review, not this lane.
- Verify with `nx lint github-configs` (zizmor + jactionlint; findings
  fail by design), then the touched workflows' own run paths
  (`workflow_dispatch` entry points where available).
- Commit scope for anything under `.github/`: `github-configs`.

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
  the next tag. Extension versions compiled into the image from source
  are the owning project's compatibility contract — its `project.json`
  non-responsibilities require a dedicated research pass before such a
  bump; this lane routes the request there, it does not bump them.
- **Build-time source downloads** are their own dependency class inside
  a Dockerfile: any `RUN` that fetches third-party source (release
  tarball, tag archive) brings arbitrary code into the image and has NO
  scanner coverage (trivy's misconfig scan passes a plain `curl`).
  Rules: pin immutably — a commit-SHA archive URL or a release asset
  whose checksum is recorded in the Dockerfile (download the checksum
  from the release and `RUN` a verification step, toolchain.yaml-header
  style); a mutable `refs/tags/...` archive URL is a trust downgrade
  and is gated (SKILL.md). Track upstream releases for the fetched
  component manually — it is rarely in OSV. The owning project decides
  when such a component may be version-bumped (compatibility pass).
  When an image build/publish target lands for the project, every
  build-time download becomes a release-artifact dependency — review
  and strengthen its pinning BEFORE that target ships.
- OS-package vulnerabilities inside an image are a rebuild problem:
  remediate by moving to a base that contains the fix — never by
  ad-hoc apt pinning or a per-run upgrade step in the Dockerfile (both
  anti-patterns, hadolint-visible). Unpinned `apt-get install` versions
  in a builder stage are deliberate policy (the `.hadolint.yaml` DL3008
  ignore exists so base rebuilds pull security patches) — do not "fix"
  them. An ad-hoc patch is a gate item, not a fix.
- Verification: the owning project's `lint` target runs the Dockerfile
  tooling (hadolint, dockerfmt, and trivy's Dockerfile scanner via the
  devtools dockerfile class in `toolchain.yaml` — trivy runs per
  file, not per repo). A full image scan (trivy image mode) applies
  only once an image build target exists for the project; until then,
  filesystem-level scanning is the available surface.
- Known DS findings (e.g. USER root in a builder stage) may be
  intentional and annotated; an annotation is a claim to re-verify, not
  a rubber stamp. hadolint ignore-comments do not suppress trivy.
