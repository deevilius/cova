# 0007 – COVA Studio follows the quality lifecycle of a ticket

- Status: proposed
- Date: 2026-12-21
- Extends: [0003](./0003-local-web-app.md), [0004](./0004-test-library-in-git-octane-as-record.md)

## Context and problem

COVA Studio grew screen by screen: 13 entries in 5 groups sorted by kind of tool (Test, AI, Quality, Tools, Help).
Testers had to know which tool fits which step, the AI sat in its own menu apart from the work, and Releases, Manual
testing and Traceability rebuilt what Octane – the official record for storing, running, reviewing and auditing test
cases (0004) – already does. At comdirect the work follows one lifecycle per ticket: a business requirement (FA,
Confluence) is split into component requirements (KA, Jira); the requirement is analysed, test cases are written
(manual or Gherkin), sent to Octane on request, and a selection is automated. Tickets without FA (bug fixes,
improvements) follow the same path.

## Options

1. Keep the tool menu and add a guide page on which screen to use when.
2. Order the sidebar along the lifecycle and give every ticket a workspace with the steps; leave what Octane does to
   Octane.
3. A separate app per role (test analysts, automation engineers).

## Decision

Option 2. Studio is the workbench in front of Octane, one surface for analysts and automation engineers:

- **Sidebar**: _Work_ (My tickets), _Library_ (Regression library), _Automation_ (Run tests with the views by tag and
  test tree, Results, Agents); _Settings & help_ folded at the foot.
- **My tickets** (start page): open Jira tickets assigned to me or naming me in the test lead field
  (`Test-Verantwortlicher`), with the FA found through the epic's Confluence links, the library cases that name the
  ticket and the next step.
- **Ticket workspace** with five steps, the AI inside each: _Analyze_ (FA in Confluence, or the ticket itself with
  the comment in Jira), _Design_ (manual or Gherkin per ticket), _Publish_ (a chosen set to Octane, no second review
  in Studio), _Automate_ (suggestions scored by `requirements/automation-criteria.md`, the tester decides), _Verify_
  (local runs; the nightly Jenkins job on test00 is the acceptance run of all team branches).
- **Removed**: the Releases, Traceability and Manual testing screens. Release scope, go/no-go, traceability and
  manual runs are done in Octane. Results of automated tests are not pushed to Octane from Studio.

| Model                     | Taken over                                                             |
| ------------------------- | ---------------------------------------------------------------------- |
| ISTQB test process        | analysis → design → implementation → execution, per requirement        |
| Jira / Octane hierarchies | epic → story; the requirement owns its tests                           |
| Workflow UIs (stepper)    | one object, its steps in order, the state of each step visible at once |

## Consequences

- Good: a tester starts from their ticket and sees the next step; 5 sidebar entries instead of 13; the AI is offered
  where it is needed; Octane stays the single record.
- Bad: the go/no-go gate and the traceability table of Studio are gone – the server API for them stays for now
  (`/api/releases`, `/api/releases/gate`, `/api/trace`, `/api/manual`) and can be removed or reused per ticket.
- Bad: My tickets depends on the Jira field `Test-Verantwortlicher` and on FA links on the epic – to be confirmed in
  the company network (see the plan).
- Follow-up: tune the automation criteria after the first tickets; decide whether Studio reports automated results
  to Octane.
