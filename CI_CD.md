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

The dedicated validator and archive PR workflows remain in place for focused feedback. Super-Linter provides repository-wide static checks.

## Security automation

`.github/workflows/security.yml` runs on pushes, pull requests, weekly, and manually. It provides:

- **Secret scanning:** Gitleaks scans the full Git history for exposed credentials and secrets.
- **Source and configuration scanning:** Trivy checks dependencies, source files, secrets, and infrastructure configuration for critical and high-severity findings.
- **Dependency auditing:** `npm audit` checks the archive's locked dependency tree against the npm advisory database.

GitHub's repository-level **CodeQL default setup** performs JavaScript/TypeScript code scanning. CASEFILE intentionally does not run a second advanced CodeQL workflow: GitHub rejects advanced CodeQL uploads when default setup is enabled. Keep default setup enabled and review code-scanning alerts in the repository Security tab.

`.github/dependabot.yml` checks GitHub Actions and both npm project directories weekly. Updates use a seven-day cooldown to avoid immediately adopting a newly published dependency release.

All third-party Actions are pinned to verified, full-length commit SHAs, with their exact release versions retained as comments. This prevents a mutable version tag from silently changing the action code executed by a workflow. Dependabot proposes updates to these pins.

The container release workflow scans published images for critical and high vulnerabilities, generates CycloneDX SBOMs, creates signed provenance attestations for images and SBOM files, and verifies the SBOM attestations with GitHub CLI. BuildKit also emits image provenance and SBOM attestations as part of the image build.

Security automation is a detection layer, not a guarantee. Review alerts and dependency-update pull requests before merging. Keep repository secrets out of untrusted pull-request workflows and use least-privilege workflow permissions. See [SECURITY.md](SECURITY.md) for responsible disclosure and remediation targets.

## Continuous delivery and release

- `.github/workflows/astro.yml` builds and deploys the approved static archive to GitHub Pages after changes affecting the archive or its deployment configuration reach `main`.
- `.github/workflows/publish-archive.yml` creates the approved archive release artifact on its configured release trigger.
- `.github/workflows/publish-validator.yml` publishes the validator to GitHub Packages when its version tag is pushed.
- `.github/workflows/publish-containers.yml` builds, scans, and attests the validator and archive container images on their respective version tags.

## Release safeguards

- CI must pass before a change is considered ready to merge.
- The archive publication validator runs before the production site is built.
- Only dossiers that pass the explicit publication gate are included in the public archive.
- Human editorial, legal, privacy and safety review remains mandatory; successful automation is not approval.
- Package and container publication is tag-driven. Verify registry visibility is **Private** before sharing any package.
- GitHub Pages is the initial public delivery target. Private registry releases remain separate from public site deployment.
- Verify published image attestations and SBOMs before promoting or distributing container images.

## Operational checks

Review the **Actions** tab after pushes and pull requests. A successful Pages deployment requires both the build and deploy jobs to complete successfully. A successful container or package release requires its tag-triggered publication workflow to complete and the resulting registry entry to be checked.
