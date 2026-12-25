# Architecture

CASEFILE is designed as a set of connected but separately governed capabilities.

## Conceptual architecture

```text
Public sources
     |
     v
Bounded collectors ---> Intake / review ---> Structured research records
                                              |
Private workbench <--- Authenticated API <---+
     |                                        |
     v                                        v
Sources, evidence, claims, chronology     Tenant-scoped persistence
     |                                        |
     v                                        v
Evidence vault + custody trail <-------- Audit events
     |
     v
Editorial review and explicit approval
     |
     v
Public dossier compiler ---> Public archive
     
AI policy gateway (optional specialist capability)
     | input / output / tool-call evaluation
     v
Approved model runtime adapters
```

This is a conceptual view, not a deployment diagram. Some connections are foundations or target integrations rather than deployed production services.

## Major boundaries

### Contracts and validation

Shared schemas define the shape of records crossing module boundaries. Validation checks structure and declared constraints. A valid schema instance does not establish authenticity, authorization, factual accuracy or publication approval.

### Collection and intake

Collectors retrieve bounded public-source material and normalize it for review. Collection output is an input to investigation, not a finding. Source failures and partial collection must remain visible.

### Research and persistence

The data layer includes tenant-scoped PostgreSQL schema policies and a PostgreSQL repository adapter. Operations set transaction-local actor context, use parameterized queries and constrain reads and writes to workspace and investigation scope.

### Evidence vault

The vault service core validates capture metadata, sniffs supported content types, computes SHA-256, requires a scanner dependency and uses injected private-storage and repository adapters. A production storage provider, scanner deployment, authentication integration and API route are not implied by the service core.

### Publication

The public archive is a separate publication surface. Private research and restricted evidence must not be included by default. Publication requires an explicit human editorial decision.

### AI governance

The AI policy layer evaluates inputs, outputs and proposed tool calls. It is not a general-purpose remote-control mechanism for models or tools outside traffic routed through the gateway.

## Design rules

- Keep public and private data paths separate by default.
- Fail closed when identity, authorization, scanning or audit requirements cannot be satisfied.
- Prefer explicit interfaces and injected providers over hidden infrastructure assumptions.
- Preserve source attribution, timestamps, uncertainty and limitations.
- Do not turn confidence heuristics into truth scores.
- Keep collection, analysis, verification and publication as distinct steps.
