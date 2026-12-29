# CASEFILE editorial content foundation

This directory defines the first version of CASEFILE's newsroom domain. It is deliberately separate from investigative dossier records: a news report, opinion column, interview, live blog and evidence-heavy investigation share publication infrastructure but do not share the same content shape.

## Story record

The canonical public record is described by the JSON Schema at
`archive/schemas/story.schema.json` and the TypeScript domain types in this
directory. It covers stable identity and URL slug; headline and standfirst;
section, format and lifecycle status; author profile IDs; structured article
body blocks and credited media; topics and geographic metadata; related
coverage and timestamped live updates; correction records; and editorial
review and approval metadata.

## Author profiles and section registry

Author IDs are stable slugs, not display names. Public author profiles should contain only information the journalist has chosen and is authorised to publish. Private contact details, source identities, unpublished leads and internal review notes belong in the authenticated editorial backend, never in public story files.

The section registry in `sections.ts` is the initial navigation taxonomy. It is
data, not a claim that every section already has a live landing page or active
reporting desk.

## Publication invariants

1. Only records with status published and an approved editorial state may be rendered publicly.
2. Approval must be attributable to an authorised editor other than the submitting author for consequential reporting; enforce this in the authenticated publishing service, not with client-side UI.
3. Scheduled content is not public until the server-side publication service releases it.
4. Live updates are timestamped and attributable; corrections are explicit, visible and append-only.
5. Retractions remain represented in editorial history and must not silently erase a previously published record.
6. A story's public content must not contain confidential source notes or sensitive personal information.
7. Static builds may render approved public snapshots, but the authoritative workflow, permissions and schedule must be enforced server-side.

## Scope of this foundation

This milestone adds the domain model, section registry and JSON Schema contract. It does not yet create a live CMS, author directory, article routes, database tables, scheduled publisher, newsletter delivery or working editor interface. Those are subsequent milestones.
