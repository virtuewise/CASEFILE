# CASEFILE private packages and containers

CASEFILE distributes its validator through GitHub Packages and its runnable
images through GitHub Container Registry (GHCR). New packages are private by
default where GitHub's package visibility defaults permit it. Verify each
package's visibility in the GitHub Packages settings before sharing access.

## Artifacts

| Artifact                                | Registry              | Release tag        |
| --------------------------------------- | --------------------- | ------------------ |
| `@virtuewise/validator`                 | GitHub Packages (npm) | `validator-v0.1.0` |
| `ghcr.io/virtuewise/casefile-validator` | GHCR                  | `validator-v0.1.0` |
| `ghcr.io/virtuewise/casefile-archive`   | GHCR                  | `archive-v0.1.0`   |

The validator package and image use the same source and semantic version.
The archive image is versioned independently.

## Build and publish

The validator npm package is published by
`.github/workflows/publish-validator.yml`. Container images are built by
`.github/workflows/publish-containers.yml`.

After the configuration has landed on `main`, create and push the release
tags from the commit intended for release:

```sh
git tag validator-v0.1.0
git push origin validator-v0.1.0

git tag archive-v0.1.0
git push origin archive-v0.1.0
```

The validator tag publishes the npm package and validator image. The archive
tag builds and publishes the archive image. Both container builds run tests;
the archive additionally runs the publication gate before building. Images
include BuildKit provenance and an SBOM.

The publishing workflows use the repository-scoped `GITHUB_TOKEN` with
`packages: write`; no npmjs account or personal publishing token is needed.

## Install and run

Authenticate to GitHub Packages and GHCR with a GitHub personal access token
(classic) that has `read:packages`:

```sh
npm config set @virtuewise:registry https://npm.pkg.github.com
npm install @virtuewise/validator --registry=https://npm.pkg.github.com

echo "$GHCR_TOKEN" | docker login ghcr.io -u YOUR_GITHUB_USERNAME --password-stdin
docker pull ghcr.io/virtuewise/casefile-validator:validator-v0.1.0
docker run --rm -v "$PWD:/work" ghcr.io/virtuewise/casefile-validator:validator-v0.1.0 /work/investigation.json

docker pull ghcr.io/virtuewise/casefile-archive:archive-v0.1.0
docker run --rm -p 8080:8080 ghcr.io/virtuewise/casefile-archive:archive-v0.1.0
```

Open `http://localhost:8080` to view the containerized archive.

## Visibility and rights

Confirm that each newly created package is **Private** under the repository's
Packages section before distributing credentials or installation
instructions. GitHub may apply inherited access or organization policies;
verify actual package settings rather than relying only on workflow defaults.

The validator software is licensed under Apache-2.0. The archive application
software is also covered by Apache-2.0 within the scope defined in the
repository's [LICENSES.md](../LICENSES.md). Package and container distribution
does not expand that license to cover the research content served by the
archive.

Investigative dossiers, source material, evidence, reports, exhibits, brand
assets, and third-party materials remain subject to their separate rights and
terms. Making a package or image public does not grant reuse rights in those
materials. Verify package visibility and review the included license and
notice files before distribution.

## Release safeguards

- Version tags must point to the reviewed commit.
- Validator tests and package contents are checked before publishing.
- Archive publication validation and tests must pass before image creation.
- Images carry BuildKit provenance and an SBOM.
- A successful build does not constitute factual, editorial, legal, or safety
  approval of any investigation.
