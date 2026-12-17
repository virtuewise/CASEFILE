# CASEFILE CI/CD pipelines

CASEFILE uses GitHub Actions to validate changes before they reach the public archive and to control publication of approved artifacts.

## Continuous integration

`.github/workflows/ci.yml` runs on every push to `main`, pull request targeting `main`, and manual dispatch. It:

- Verifies the pinned Node.js runtime from `.nvmrc`.
- Runs the validator package test suite and checks the distributable package contents.
- Installs the archive's locked dependencies with `npm ci`.
- Validates the fictional demonstration dossier and the publication eligibility gate.
- Runs the archive/editorial engine test suite.
- Builds the production Astro archive and retains a seven-day preview artifact.

The dedicated validator and archive PR workflows remain in place for focused feedback. Super-Linter and CodeQL provide additional static and security analysis.

## Continuous delivery and release

- `.github/workflows/astro.yml` builds and deploys the approved static archive to GitHub Pages after changes affecting the archive or its deployment configuration reach `main`.
- `.github/workflows/publish-archive.yml` creates the approved archive release artifact on its configured release trigger.
- `.github/workflows/publish-validator.yml` publishes the validator to GitHub Packages when its version tag is pushed.
- `.github/workflows/publish-containers.yml` builds and publishes the validator and archive container images to GHCR on their respective version tags.

## Release safeguards

- CI must pass before a change is considered ready to merge.
- The archive publication validator runs before the production site is built.
- Only dossiers that pass the explicit publication gate are included in the public archive.
- Human editorial, legal, privacy and safety review remains mandatory; successful automation is not approval.
- Package and container publication is tag-driven. Verify registry visibility is **Private** before sharing any package.
- GitHub Pages is the initial public delivery target. Private registry releases remain separate from public site deployment.

## Operational checks

Review the **Actions** tab after pushes and pull requests. A successful Pages deployment requires both the build and deploy jobs to complete successfully. A successful container or package release requires its tag-triggered publication workflow to complete and the resulting registry entry to be checked.
