# CASEFILE Toolchain

The repository uses exact toolchain releases to keep local work and GitHub Actions reproducible.

| Tool    | Pinned version | Source of truth                                        |
| ------- | -------------: | ------------------------------------------------------ |
| Node.js | 26.15.1        | `.nvmrc`, `.tool-versions`                             |
| Git     | 2.56.1         | `.git-version`, `.tool-versions`                       |
| Astro   | 7.5.2          | `archive/package.json` and `archive/package-lock.json` |

The archive also carries its own `archive/.nvmrc` so developers entering that directory can run `nvm use`.

## Local setup

Install the pinned Node.js release with your Node version manager. Install Git 2.56.1 from the official Git source release for your operating system, then verify:

```sh
node --version
git --version
```

Expected output:

```text
v26.15.1
git version 2.56.1
```

For the archive:

```sh
cd archive
nvm use
npm ci
npm test
npm run validate:publication
npm run build
```

GitHub Actions builds Git 2.56.1 from the official kernel.org source tarball, verifies the version, configures the repository's SHA-256 Git object format, and installs Node.js from the pinned version file. The archive dependencies are installed with `npm ci` from the committed lockfile.

Do not silently update these pins. Update the version files, CI workflows, dependency compatibility checks, and this document together.
