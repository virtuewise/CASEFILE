# DEMO-001 — The Northstar Catalogue Date Discrepancy

<badge>FICTIONAL TRAINING EXAMPLE</badge>

**Case status:** Demonstration only  
**Prepared:** 2026-12-17  
**Version:** 1.0  
**Scope:** Reconcile three synthetic catalogue records for a fictional public-domain photo collection.

> Every entity, date, record, and document in this exercise is invented. This is not a real-world allegation or investigation.

## 1. Executive summary

Three mock catalogue exports contain different dates for the same fictional photograph collection. The supplied records indicate that the dates refer to different events: a photograph's estimated creation period, its digitization date, and its catalogue import date.

**Finding:** The apparent discrepancy is explained by inconsistent field labels and a later catalogue migration in the synthetic records. The exercise does not establish that any source record was altered improperly.

## 2. Research question

Do the three supplied catalogue dates describe the same event, or do they represent different stages in the collection's lifecycle?

### Scope and exclusions

Included:
- Three synthetic catalogue extracts.
- One synthetic migration note.
- One synthetic collection handling note.

Excluded:
- Any real archive, collection, institution, or person.
- Any claim about motive, misconduct, or legal responsibility.
- Any inference beyond the supplied mock records.

## 3. Method

1. Assign stable source and evidence identifiers.
2. Record what each mock document says, without silently harmonizing its terminology.
3. Separate the underlying event date from the record creation or import date.
4. Compare the records and preserve conflicts or gaps.
5. State the narrowest conclusion supported by the complete mock set.

## 4. Findings

### Finding F-01 — The dates describe different lifecycle events

The mock handling note describes the photograph as dating to approximately 1984. The digitization log records a scan completed on 2021-06-14. The catalogue export records an import on 2023-02-03.

These dates are not contradictory if their fields are interpreted according to the event each one represents. [SRC-001] [SRC-002] [SRC-003]

### Finding F-02 — A migration changed the field label

The mock migration note says an older field named `record_date` was mapped to `catalogue_import_date` during a test migration. That explains why one export may display a date that readers could mistake for the photograph's creation date. [SRC-004]

## 5. Chronology

| Date       | Event                                                | Evidence |
| ---------- | ---------------------------------------------------- | -------- |
| c. 1984    | Approximate date assigned to the original photograph | EV-001   |
| 2021-06-14 | Digitization recorded in the mock scan log            | EV-002   |
| 2023-02-03 | Catalogue import recorded in the mock export          | EV-003   |
| 2023-02-10 | Mock migration note documents a field mapping         | EV-004   |

The approximate date is deliberately shown as approximate. The table does not imply that the exact day or month is known.

## 6. Limitations

- All records are synthetic and exist only to demonstrate the method.
- No original photograph or real archival system was examined.
- The exercise assumes the supplied mock records are internally authentic to the scenario.
- No independent institution or custodian corroborates the synthetic records.
- The example does not establish the history of any real collection.

## 7. Conclusion

Within this fictional exercise, the date discrepancy is best explained by three fields representing three different events, compounded by an ambiguous field mapping during a mock migration. The available material does not support a claim of wrongdoing.

## 8. Source and evidence index

See [source register](source-register.csv), [evidence register](evidence-register.csv), [claim register](claim-register.csv), and [chronology](chronology.csv).

## 9. Change log

| Version | Date       | Change                              |
| ------- | ---------- | ----------------------------------- |
| 1.0     | 2026-12-17 | Initial fictional training dossier |
