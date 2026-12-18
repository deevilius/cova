<!-- Written by "cova qa index" – do not edit by hand. Layout: docs/decisions/0002-qa-artifact-layout.md -->

# Test artefacts of restful-booker

## Test plans

| Feature | Status | Specs | Source |
| --- | --- | --- | --- |
| [Retrieving a nonexistent booking](features/nonexistent-booking/plan.md) | draft | – | User request: retrieve a booking that does not exist |

## Exploration sessions

None yet – `cova ai explore` writes one to `qa/sessions/<yyyy-mm-dd>-<area>/report.md`.

## Page snapshots

None yet – `cova browser snapshot --keep <page>` keeps one in `qa/pages/<stage>/<page>.yml`.

## Test library

None yet – one file per case in `qa/library/<capability>/<ID>.md`, see docs/guide/test-library.md.
