# Getting started

This guide is a repository orientation, not a claim that CASEFILE currently offers a one-click hosted analyst environment.

## 1. Obtain the source

```bash
git clone https://github.com/virtuewise/CASEFILE.git
cd CASEFILE
```

Use the Node.js version declared in the repository's `.nvmrc`. The project CI validates the configured runtime; use that exact version rather than an arbitrary system Node installation.

## 2. Install dependencies

Use the package manager and lockfile committed by the repository. Do not regenerate or replace the lockfile casually.

```bash
npm ci
```

If the repository's current package scripts differ from this handbook, follow the root `package.json` and package-specific READMEs.

## 3. Run validation

Start with the repository's documented scripts:

```bash
npm test
npm run lint
npm run build
```

Some workspaces may expose additional package-specific commands. Check the root and package manifests before assuming a script exists. CI is the definitive reference for the full validation matrix.

## 4. Explore the codebase

Useful areas include:

| Area | Responsibility |
| --- | --- |
| `packages/contracts` | Shared JSON Schema contracts |
| `packages/validator` | Record and package validation |
| `platform/data` | Persistence abstractions, PostgreSQL adapter and migrations |
| `platform/evidence` | Evidence-vault service core |
| `archive` | Public archive and dossier tooling |
| `.github/workflows` | CI, security scans and collection automation |

Paths evolve. Confirm the current tree before relying on this table as an exhaustive inventory.

## 5. Database integration status

The repository includes a PostgreSQL migration and a tenant-aware repository adapter, with PostgreSQL 17 integration coverage in CI. That does **not** mean a production database, credentials, identity provider or deployment environment has been provisioned.

Never put database credentials, API keys, tokens, private evidence or personal data into source control, issues or pull-request descriptions.

## 6. Make a change

1. Open or review an issue describing the problem and acceptance criteria.
2. Create a focused branch from the current `main`.
3. Add regression tests before or alongside the implementation.
4. Run the relevant package tests and full required checks.
5. Open a pull request with security, data-handling and migration impact explained.
6. Do not merge while required checks are failing or still queued.

See [Engineering, testing and releases](Engineering-and-Releases.md).
