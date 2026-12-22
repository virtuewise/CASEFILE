# CASEFILE Editorial-Forensic Design System

## Design intent

CASEFILE uses two deliberate visual environments:

- **Archival Paper** is the default for public archive pages, published dossiers, methodology, and printable reports.
- **Obsidian Record** is reserved for dense research and analysis interfaces where a dark working surface improves focus.

The interface should read like an investigative dossier crossed with a broadsheet newspaper. Avoid generic SaaS card grids, decorative gradients, soft shadows, and rounded component styling.

## Token source

The canonical archive tokens live in `archive/src/styles/tokens.css`. Archival Paper is the default; apply `data-theme="obsidian"` to a research-workspace root for Obsidian Record. Semantic state colors must never replace visible text labels.

## Evidence and date labels

Use explicit labels alongside color. Distinguish verified, documented, reported, alleged, disputed, unverified, unknown, and inference. Date labels must retain the precision recorded by the source; never infer a more precise date. Every approximate or partial date must expose its caveat in visible or keyboard-accessible text.

## Component principles

Starwind UI v3.7 is integrated through its pinned Astro primitive adapter, which supplies accessible Dialog and Tabs interactions. CASEFILE owns the composition, semantics, and visual styling. Prefer native HTML semantics and progressive enhancement; add client-side JavaScript only where it materially improves an interaction.

- Claim-to-evidence inspector: disclosure panel with keyboard-operable tabs and a visible text alternative.
- Status and precision: semantic labels and native disclosure descriptions.
- Chronology: keyboard-operable filters and a range scrubber; all events remain available in an ordered text list.
- Archive search: Pagefind static index, accessible search dialog, and a no-JavaScript archive fallback.

## Print requirements

Published dossiers must preserve caveats and limitations in print. All disclosure content must be expanded in print. Interactive controls may be hidden only when their complete information remains visible in the printed document.

## Validation boundary

The existing CASEFILE validator remains authoritative for investigation and publication rules. UI components must not introduce competing evidence classifications or silently change publication status.
