# CASEFILE Visual Identity

**Positioning:** Independent open-source investigations.
**Design idea:** A modern records room — precise, restrained, legible, and transparent about uncertainty.

## Identity principles

1. Evidence before spectacle.
2. Editorial clarity over decorative complexity.
3. Every visual carries provenance or a clear explanatory purpose.
4. Distinguish fact, allegation, analysis, and unknowns at a glance.
5. Design for screen, print, accessibility, and later archival preservation.

## Logo

The primary mark is a typographic wordmark paired with a compact file-tab / index motif. Use the supplied `casefile-mark.svg` and `casefile-wordmark.svg` as the canonical vector masters. Do not redraw, skew, add effects, or place the mark on low-contrast backgrounds.

Clear space: at least the height of the “C” around the mark.
Minimum wordmark width: 150 px digital / 35 mm print.
Use the mark alone only where the CASEFILE name is already visible.

## Color system

| Token    | Hex       | Role                           |
| -------- | --------- | ------------------------------ |
| -------- | --------- | ------------------------------ |
| Ink      | `#111820` | Primary text, dark surfaces    |
| Paper    | `#F4F1E9` | Main light canvas              |
| Archive  | `#D9D3C6` | Rules, secondary surfaces      |
| Signal   | `#B64A35` | Primary accent, warnings       |
| Evidence | `#236B63` | Verified / documented evidence |
| Reported | `#9A6A22` | Reported / attributed material |
| Unknown  | `#66717C` | Unresolved / unknown           |
| White    | `#FFFFFF` | Reverse type and cards         |

Color is never the sole carrier of meaning. Always pair status colors with text labels or symbols. Check contrast for each actual foreground/background pairing.

## Typography

- **Display / headings:** a sturdy grotesk sans-serif (recommended: IBM Plex Sans).
- **Body:** IBM Plex Sans, regular; use 16–18 px for long-form digital reading.
- **Data / IDs / timestamps:** IBM Plex Mono.
- **Fallback stacks:** `Arial, Helvetica, sans-serif` and `ui-monospace, SFMono-Regular, Consolas, monospace`.

Use sentence case for headings. Prefer tabular numerals for IDs, dates, and measurements. Avoid condensed type for body copy and avoid all-caps paragraphs.

## Graphic language

- Fine rules, modular grids, measured margins, restrained numbering.
- Document-style headers, source footers, timestamps, map keys, scale bars, and revision marks.
- Crops and redactions must be explicit; never imply that a redaction is original source content.
- Use dashed outlines for inferred relationships; solid lines only for directly documented links.
- Every exhibit has an exhibit ID, descriptive title, source note, date prepared, and version.

## Case and exhibit identifiers

- Case: `CF-YYYY-NNN` (example: `CF-2026-001`).
- Exhibit: `CF-YYYY-NNN-EX-NNN`.
- Source: `CF-YYYY-NNN-SRC-NNN`.
- Claim: `CF-YYYY-NNN-CLM-NNN`.
- Timeline event: `CF-YYYY-NNN-EVT-NNN`.

IDs are permanent once published. Never recycle an ID; mark withdrawn records as withdrawn and preserve a change note.

## Evidence labels

Use the controlled vocabulary in `../METHODOLOGY.md`. For quick visual reference:
- **VERIFIED** — independently corroborated / directly established.
- **DOCUMENTED** — supported by an identifiable primary or reliable record; scope matters.
- **REPORTED** — attributed to a named source or publication.
- **ALLEGED** — a claim not established as fact.
- **DISPUTED** — materially contested by credible sources.
- **UNVERIFIED** — not independently substantiated.
- **UNKNOWN** — evidence currently does not resolve the question.
- **INFERENCE** — analytical conclusion, with reasoning shown.

Do not collapse “documented” into “true in every interpretation.” State what the record specifically establishes.

## Image and chart rules

- Preserve source aspect ratio unless a crop is essential; disclose material crops.
- Label illustrative, reconstructed, AI-generated, or synthetic visuals prominently.
- Charts must show units, time range, source, and any exclusions.
- Maps must show scale or explain that they are schematic; protect sensitive personal locations.
- Do not use visual emphasis to imply guilt, motive, or certainty beyond the evidence.

## Deliverables

Keep editable masters alongside publication exports. Prefer SVG for vector exhibits, PDF for fixed-layout review, PNG/WebP for raster previews, and CSV/JSON for structured underlying data. Embed fonts or document substitutions for print exports where licensing permits.

See `tokens.css` for design tokens and `assets/` for vector marks.
