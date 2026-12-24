# CASEFILE

> **Nothing without evidence.**

CASEFILE is an investigative intelligence and accountability platform designed to turn fragmented digital information into traceable evidence, rigorous investigations and accountable public knowledge.

It brings together four connected capabilities:

1. **Public intelligence intake** — curated collection of public cyber-security reporting and official advisories.
2. **Private investigative workbench** — structured investigations, sources, evidence, claims, chronology and relationships.
3. **Evidence integrity and provenance** — capture metadata, hashes, custody events and integrity checks.
4. **Responsible publication** — human-reviewed dossiers that communicate what is known, what remains uncertain and why.

## Product environments

### Public archive — Archival Paper

A public-facing publication for approved investigations and research. It is intended to present dossiers with clear source attribution, chronology, exhibits, limitations and editorial decisions.

Only explicitly approved material belongs in the public archive. Private workbench data, restricted evidence and unreviewed leads must not leak into public builds, search indexes or exports.

### Private workbench — Obsidian Record

A professional research environment for managing investigations and the records that support them. Its intended workflow includes structured sources, evidence-to-claim links, chronology, relationships, tasks, collaboration, version history and audit trails.

The workbench is an evolving product surface. Do not assume every planned workflow is already connected to production identity, persistence or storage.

## Core standard

CASEFILE does not equate collection with verification. A source can report a claim without proving it. A hash can show that bytes have not changed since capture without proving that the source was truthful. Human review and transparent limitations remain essential.

## What CASEFILE is not

- Not an automated guilt or attribution engine.
- Not a system that turns an allegation into a fact by collecting it repeatedly.
- Not an unrestricted crawler or a tool for accessing private systems.
- Not a substitute for legal advice, editorial judgment or professional investigation.
- Not a production-ready hosted service merely because foundational modules and tests exist.

## Project maturity

CASEFILE has meaningful foundations for contracts, validation, public-source collection, integrity reporting, tenant-scoped PostgreSQL persistence, evidence-vault service logic and AI policy governance. Production identity, live database provisioning, object-storage deployment, malware-scanner integration and complete workbench API wiring remain separate delivery tasks.

See [Roadmap and known limitations](Roadmap-and-Limitations.md) for the current boundaries.
