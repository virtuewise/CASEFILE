# CASEFILE Research Interface

## Dependency and build pipeline

The archive uses Tailwind CSS v4 through the official `@tailwindcss/vite` plugin. Starwind UI's Astro adapter provides accessible Dialog and Tabs primitives; CASEFILE owns the composition, semantics, and visual tokens. Pagefind runs after the Astro static build and indexes the generated HTML locally.

The build command is:

```sh
npm ci
npm run build
```

The production build runs `astro build` followed by `pagefind --site dist`. The GitHub Pages workflow passes `ASTRO_SITE` and `ASTRO_BASE` to Astro so the generated archive and Pagefind loader resolve correctly when hosted below the repository path.

## Claim-to-evidence inspector

Each published claim opens an accessible Starwind Dialog with Starwind Tabs for:

- Supporting evidence linked by stable evidence ID.
- Counter-evidence linked by stable evidence ID.
- Limiting material and unresolved issues.

The inspector includes source titles and recorded confidence where available. It does not independently validate the source or turn an author's assessment into proof. Missing counter-evidence links are explicitly described as missing links, not evidence that no contradiction exists.

## Uncertainty and date precision

Chronology dates retain their stored value and precision label. The disclosure explains that the source-recorded precision is preserved and that no finer date is inferred. The underlying event notes remain available as the source caveat.

## Interactive chronology

The Starwind Slider supports pointer and keyboard navigation, highlights and scrolls to the selected event, and never filters or removes other events. The ordered list remains the complete accessible alternative, including when JavaScript is unavailable.

## Search

The archive search dialog uses the Pagefind JavaScript API against the static index created during the production build. It loads result data on demand, renders text through `textContent`, and supports Ctrl/Cmd+K. Existing archive filters remain available as a simple fallback.

## Print behavior

Disclosure content, claim evidence panels and limitation text are expanded for print. Interactive controls are suppressed only where the full underlying information remains visible.
