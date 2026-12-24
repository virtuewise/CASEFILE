# Engineering, testing and releases

CASEFILE treats reliability and evidence integrity as product requirements.

## Engineering principles

- Prefer small, reviewable changes with explicit acceptance criteria.
- Preserve strict validation and authorization behavior.
- Keep dependencies on current stable releases and review breaking changes deliberately.
- Pin GitHub Actions to immutable commit SHAs.
- Use least-privilege workflow permissions.
- Never add secrets to repository files, workflow logs or examples.
- Add regression tests for every discovered defect.
- Benchmark large datasets and worst-case correlation workloads before optimizing critical paths.

## CI and security checks

The repository has used a layered validation approach including unit and integration tests, production build and archive validation, dependency review, secret scanning, CodeQL, GitHub Actions security analysis, linting and package checks.

The exact workflow names and required checks can evolve. Consult the current `.github/workflows` directory and branch protection settings for authoritative status.

## PostgreSQL testing

The PostgreSQL 17 integration workflow applies the real migration and exercises tenant isolation using a restricted runtime role. Mock-based adapter tests complement but do not replace this integration suite.

## Performance and resilience

Important future and ongoing test dimensions include:

- Large dataset and worst-case correlation benchmarks.
- Memory and browser-storage stress tests.
- Network concurrency, timeout and retry tests.
- Pagination and cursor correctness.
- No dropped intelligence records under load.
- No silent validation or authorization weakening.
- CI performance budgets for regression detection.

## Pull request checklist

- [ ] Scope and expected behavior are clear.
- [ ] Tests cover success, failure and authorization boundaries.
- [ ] Data migrations are safe and reversible where possible.
- [ ] Logs do not expose secrets or private evidence.
- [ ] Documentation and schemas are updated.
- [ ] Required checks pass on the exact PR head commit.
- [ ] No unreviewed dependency or workflow permission expansion.
- [ ] Publication and privacy implications are addressed.

## Releases and package publishing

Package manifests and an OIDC/provenance publishing workflow have been prepared for the public packages. Preparation does not mean packages have been published. Publishing also requires correct npm trusted-publisher configuration and a deliberate version tag/release process.

Never use a long-lived npm token in CI when trusted publishing is available.
