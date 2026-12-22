# CASEFILE Editorial-Forensic Design System

## Design intent

CASEFILE uses two deliberate visual environments:

- **Archival Paper** is the default for public archive pages, published dossiers, methodology, and printable reports.
- **Obsidian Record** is reserved for dense research and analysis interfaces where a dark working surface improves focus.

The interface should read like an investigative dossier crossed with a broadsheet newspaper. Avoid generic SaaS card grids, decorative gradients, soft shadows, and rounded component styling.

## Token source

The initial token implementation lives in `archive/src/styles/tokens.css`. It preserves the existing `--cf-*` naming convention while adding:

- Paper, ink, rule, accent, and signal colors for both themes.
- Separate semantic evidence states for verified, documented, reported, alleged, disputed, unverified, unknown, and inference.
- Date precision colors for exact, month-only, and approximate dates.
- Serif, sans-serif, and monospace typography roles.
- A compact type scale, spacing scale, zero-radius defaults, and hairline rules.

The default theme is Archival Paper. Apply `data-theme="obsidian"` to a research-workspace root to activate Obsidian Record. Semantic state colors must never be used as decoration or as a substitute for written status labels.

## Evidence and date labels

Use explicit labels alongside color:

- `cf-label--verified` for verified material.
- `cf-label--documented` for documented material.
- `cf-label--reported` and `cf-label--alleged` for attributed reporting or allegations.
- `cf-label--disputed` for contested material.
- `cf-label--unknown` and `cf-label--unverified` for unresolved status.

Date labels use `data-precision="exact"`, `data-precision="month-only"`, or `data-precision="approx"`. A tooltip or disclosure must state the source caveat when the precision is not self-evident. Do not infer a more precise date than the evidence supports.

## Component principles

Starwind components should be copied into the project selectively and restyled with these tokens. Prefer Astro-native components for static publication surfaces. Add React only for interactions that materially benefit from client-side state, such as a complex chronology scrubber. Reuse the same accessible interaction patterns rather than maintaining separate visual conventions.

The proposed component mapping is:

- Claim-to-evidence inspector: Sheet for the full inspector, Hover Card only for concise previews, and Tabs for evidence categories.
- Status and precision: Badge and Tooltip with visible text labels and keyboard-accessible descriptions.
- Chronology: Toggle Group for filters and Slider or Scroll Area only when the interaction is useful and remains accessible without pointer input.
- Archive search: Dialog and Kbd for the command interface, with Pagefind providing the static search index.

## Print and disclosure requirements

Published dossiers must preserve caveats and limitations in print. Any Collapsible or Accordion disclosure containing source limitations, correction history, or uncertainty must be expanded in print styles. Interactive controls may be hidden only when their full content remains available in the printed document.

## Integration boundary

This first phase establishes the visual token contract without adding framework dependencies. Tailwind CSS v4 and Starwind runtime integration should be introduced together with a reproducibly generated and committed lockfile. Do not hand-author dependency versions or integrity hashes. Until that integration is complete, existing Astro pages continue to use the canonical CSS tokens directly.

The existing CASEFILE validator remains authoritative for investigation and publication rules. UI components must not introduce competing evidence classifications or silently change publication status.
