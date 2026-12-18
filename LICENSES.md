# CASEFILE licensing and rights

**Software license:** Apache License 2.0 (SPDX: `Apache-2.0`)  
**Effective for designated software contributions:** 18 December 2026

This document defines the scope of the license in the repository. The presence
of the root `LICENSE` file does not place every research, editorial, visual,
or third-party asset in this repository under Apache-2.0.

## 1. Software covered by Apache-2.0

Apache-2.0 applies to CASEFILE software and software configuration maintained
in this repository, including:

- `packages/validator/`: validator implementation, command-line interface,
  and JSON Schema distributed as part of the validator software.
- `archive/src/` and `archive/scripts/`: the CASEFILE archive application
  source and its application scripts. The dossier data directory
  `archive/src/data/investigations/` is excluded. Prose and editorial copy
  embedded in Astro pages is excluded; this license covers the application
  and template code in those files, not the embedded publication text.
- `archive/schemas/`: machine-readable application schemas.
- `.github/workflows/`: CASEFILE-authored workflow automation.
- CASEFILE-authored Dockerfiles, container configuration, CI configuration,
  and other build/deployment configuration that is clearly software.

For a file or component to be covered, it must be part of the software scope
above or carry an explicit `SPDX-License-Identifier: Apache-2.0` or equivalent
license notice. A more specific file-level license notice takes precedence.
This designation applies only to copyrightable material for which the relevant
rights holder has authority to grant Apache-2.0. It does not relicense
third-party code, material under incompatible terms, or contributions whose
licensing authority has not been established. Review provenance and existing
contributor permissions before distributing a release.

The license grants the permissions and imposes the conditions in the
unmodified Apache License 2.0 text in `LICENSE`. It does not transfer
copyright ownership.

## 2. Material not covered by the software license

Unless a file or a separate written license expressly says otherwise, the
following remain **all rights reserved** and are not licensed under
Apache-2.0:

- Investigative dossiers, case files, findings, reports, source registers,
  evidence registers, chronology records, and research notes.
- Original editorial writing, articles, photographs, recordings, scans,
  documents, datasets, maps, charts, and other research exhibits.
- Third-party source material, which remains subject to its own copyright,
  database rights, terms, permissions, and other applicable restrictions.
- Fictional training dossiers and their accompanying exhibits in
  `examples/` and `archive/src/data/investigations/`.
- Reusable editorial, investigation, production, presentation, and video
  templates in `templates/`, `production/`, and `archive/templates/`.
- Published and downloadable content, static media, and brand assets under
  `archive/public/`, including the favicon and generated dossier exports.
- Brand identity assets, logos, wordmarks, design assets, and the CASEFILE
  name and marks in `brand/`.
- Editorial policies, methodology, guides, and other prose documentation,
  except where a particular file is expressly identified as software
  documentation covered by Apache-2.0.

The generated archive website does not change the rights in the content it
publishes. A software license for the archive application is not permission
to reproduce the investigations or exhibits displayed by that application.

## 3. Third-party material

A repository copy, link, citation, screenshot, or exhibit does not establish
that CASEFILE owns or can relicense the underlying material. Third-party
copyright notices and license terms must be preserved. Do not assume that
material is reusable merely because it is publicly accessible or appears in
a CASEFILE publication.

## 4. Name, logo, and other marks

Apache-2.0 does not grant permission to use CASEFILE, Virtuewise, or related
names, logos, wordmarks, or other trademarks as branding, or to imply
endorsement or affiliation. Nominative use necessary to identify the origin
of the software is not a general trademark license.

## 5. Contributions

Code contributions intentionally submitted for inclusion in the software
covered by Apache-2.0 are accepted under Apache-2.0, subject to Section 5 of
that license. Contributors retain copyright in their contributions and
grant the permissions stated in the license. A contributor must have the
right to submit and license the contribution.

Submitting research, evidence, editorial writing, photographs, or other
non-software material does not place that material under Apache-2.0 and does
not grant CASEFILE publication or reuse rights. Obtain and document separate
permission or an appropriate content license before accepting or publishing
such material.

## 6. Questions and exceptions

A specific file may carry its own license or rights statement. Review that
statement and any third-party notices before reuse. If the rights status of a
file is unclear, do not assume permission; treat it as all rights reserved
until the rights holder clarifies it.

This document is a repository rights guide, not legal advice. Rights holders
should obtain qualified legal advice for material licensing questions.
