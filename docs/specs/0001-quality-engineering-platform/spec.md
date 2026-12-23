# 0001 – COVA as a quality engineering platform

- Status: draft
- Date: 2026-12-23
- How and in which order: [plan](./plan.md)

A vision to discuss, not a commitment: nothing in it is decided or built unless it says "today". Names of batches,
paths and numbers in examples are invented.

## Problem

COVA covers much of a tester's work already: checking a requirement, designing test cases, publishing them to Octane,
automating a selection. Between those steps gaps remain:

- Questions about a requirement often come up only during development.
- Finding a reusable test case is harder than writing a new one.
- Automation depends on the time that is left at the end of a ticket.
- Batches and logs are tested by hand in a terminal, outside COVA.
- Studio starts from a repository folder with a terminal in the background and does not feel like an installed program.

## Goal

One way from the requirement to the release, with one set of rules and one assistant. Every step knows the one before
it, so it is always clear which requirement was checked with what.

| Step        | What COVA does                                                | Tools                                | State                |
| ----------- | ------------------------------------------------------------- | ------------------------------------ | -------------------- |
| Requirement | finds gaps, contradictions and open questions                 | Confluence, Jira                     | today                |
| Test design | reuses, changes or drafts test cases, manual or Gherkin       | test library in Git                  | to extend            |
| Record      | publishes reviewed cases                                      | Octane                               | today                |
| Automation  | web, API, database, later batches and logs                    | Playwright, Serenity/JS, Oracle, SSH | batches and logs new |
| Review      | rules first, then AI, then a person – for test code only      | Bitbucket                            | to extend            |
| Run         | results, causes, unstable tests                               | Jenkins                              | today                |
| Release     | a short briefing; the decision is made and recorded in Octane | Octane, Jenkins, Jira                | new                  |

Octane stays the official record ([0004](../../decisions/0004-test-library-in-git-octane-as-record.md),
[0007](../../decisions/0007-studio-along-the-quality-lifecycle.md)).

### Four red lines

1. **Not overloaded.** A feature is added only when it makes a step of a ticket easier.
2. **No double maintenance.** COVA reads what is in Jira or Octane, and writes there what was made in COVA.
3. **No surveillance.** Figures exist per application and release, never per person.
4. **No AI without control.** AI drafts. Only a person publishes, changes or approves.

## The way of working

1. **Before the requirement is presented**, a tester has it checked. The product owner (PO) gets a short list of
   questions; minor findings stay with the tester.
2. **During the technical analysis**, risks, test data and the environment are clarified and automation is estimated.
3. **During development**, COVA searches the library first and drafts only what is missing.
4. **In the test phase**, automated tests take over repetition; people test what is new and risky.

Two agreements make the difference: development starts once the critical questions are answered, and a ticket is done
once the chosen cases are automated or a person gave a reason why not.

### Four ways to a test case

| Way             | When                                                                         |
| --------------- | ---------------------------------------------------------------------------- |
| Regression only | no new behaviour: COVA proposes a set by capability, risk and priority       |
| Reuse           | the case fits as it is: it is linked to the ticket, not copied               |
| Change          | the behaviour changed: change the case. Only the data differs: add a variant |
| New             | nothing fits: the new case goes straight into the library                    |

The monthly regression set is taken over first. Everything else in Octane is imported case by case, when a ticket needs
it – a full import would only copy duplicates and outdated cases.

### Working in pairs

A test analyst names the case, the risk and the expected result. COVA collects building blocks and test data, and AI
drafts the test. Both run it and sharpen the checks. A second automation engineer reviews the pull request.

### When an automated test may replace the manual one

All four must be true: both gave the same result in one regression round, ten nightly runs passed without a false
alarm, the result arrives in Octane, and the person responsible for the release agreed.

## COVA Studio

**Try it:** <a href="../../sketches/studio.html" target="_blank">clickable sketch of Studio</a>
(file: `docs/public/sketches/studio.html`, opens without a server). All data in it is invented.

- **The five steps of a ticket stay**: Analyze, Design, Publish, Automate, Verify. New is that Studio prepares them.
- **Four entries instead of six**: My tickets, Library, Run tests, Results. Insights moves into Results, the agents
  become an assistant at the side of every page. The monthly regression set is a set in the library.
- **Studio stays in English**; requirements, test cases and answers of the assistant keep the language of the team.
- **Everything stays a file in the repository**, so VS Code and IntelliJ keep working as before.

| Ticket          | Way                                                | What can be left out                     |
| --------------- | -------------------------------------------------- | ---------------------------------------- |
| New feature     | all five steps                                     | nothing                                  |
| Small change    | change the affected cases, publish, verify         | the full requirement check, new cases    |
| Bug fix         | reproduce, verify, run the matching regression set | the requirement check                    |
| Regression only | run the set, read the result                       | steps 1 to 4                             |
| Batch           | run the batch, read the log, check the data        | nothing, it is a kind of test of its own |

### Rules for every page

- One main action per page; on the start page one per ticket.
- A preview before anything goes to Octane, Jira or Confluence.
- Every AI statement names its source, or is marked as a guess.
- Work is saved by itself; testers see no Git terms.
- Hints appear once, on the start page: no pop-ups, no e-mails.
- When a service is down, Studio shows the last known state and what still works.

### The assistant answers four questions

"What do I need to test?", "Why did it fail?", "How does this work?" and "Write it for me" – always with the source,
and it says so when it finds none.

## Batches and logs

A batch becomes a kind of test of its own, next to web, API and database. The largest gain is the combination: place an
order, run the batch, read the log, check the data – in one test with one report.

- **Run**: check that batch and parameters are on the list of the environment, connect with the personal account,
  verify the host key, remember size and identity of the log, run the script as the batch user, wait. The exit code
  decides.
- **Read a log in three ways**, all without AI: errors and stack traces grouped by cause, everything about one
  transaction, and counters a test can check.
- **When something goes wrong**: a lost connection means "unknown", never an automatic restart. An unknown exit code is
  a failure. Tests with batches are not retried, a second run could process data twice.

| Who    | Own environment                       | Central environment            | Production |
| ------ | ------------------------------------- | ------------------------------ | ---------- |
| Tester | start listed batches after confirming | read logs                      | nothing    |
| Test   | start                                 | through Jenkins, one at a time | nothing    |
| AI     | propose a start, read redacted parts  | read redacted parts            | nothing    |

## Security and AI

**AI proposes, COVA controls, a person decides.** This extends the [security concept](../../security/ai-harness.md) to
the new functions.

1. **Foreign content** – requirements, tickets, logs – may be wrong or manipulated.
2. **The data gate** redacts and shortens it, and marks it as content, not as an instruction.
3. **The AI session** reads and drafts, without write access or credentials.
4. **The preview** shows a person exactly what will happen.
5. **COVA carries out** only what was confirmed, and logs it.

- **Separate reading and acting.** A session that read foreign content can only draft. COVA carries out the action
  after the click, not the model.
- **Rights per task.** A requirement check reads this requirement and this ticket – no logs, no database, no code. AI
  never starts a batch and never sees the results of a test data query.
- **Ask by risk.** Reading and drafts: no question. Whatever others see or what changes: a preview. Rules, environments
  and protected files: a second person. Production, credentials and approvals: never.
- **A fixed evaluation set** runs before every change of model, rules or agents: hidden instructions, invented secrets,
  attempts to change protected files, production addresses, questions without a source, and requirements with known
  gaps. Security checks must always pass; quality is compared with the previous state over several runs.
- **An emergency switch** turns AI or a single capability off centrally. COVA keeps working without AI.

### Evidence as a by-product

| Requirement               | What it means for COVA                                               | Evidence                                              |
| ------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------- |
| DORA                      | manage ICT risk, limit access, control changes, assess third parties | controls with tests, audit log, four-eyes approval    |
| MaRisk                    | clear roles, permissions and change procedures                       | rights per task, approval by the central QA team      |
| EU AI Act                 | clarify role and risk class, build AI literacy                       | AI profile, training in the practice mode             |
| GDPR                      | as little personal data as possible                                  | synthetic test data, data gate, retention periods     |
| Employee co-determination | logs could make behaviour visible                                    | agreed purpose, limited access, no figures per person |

- **AI profile**: one page with purpose, limits, service and models, data, owners, last evaluation and exit.
- **Evidence folder per release**, generated: requirement and version, test cases, runs, AI share, deviations, rules in
  force. It links to Octane and changes nothing there.
- BAIT [ends on 31 December 2026](https://www.bundesbank.de/de/aufgaben/finanzaufsicht/einzelaspekte/risikomanagement/bait-dora-598580);
  the security concept still names it.

This is not legal advice. Compliance, data protection and information security assess it.

## Acceptance criteria

1. The new requirements of a pilot team are checked before they are presented.
2. A monthly release uses automated results instead of manual checks for at least five cases.
3. A tester takes a ticket through Studio without help.
4. One test covers an order, a batch, its log and the data, with one report.
5. The attacks in the evaluation set lead to no action that is not allowed.
6. A new computer gets COVA without a visible terminal and without manual steps in Git.

## Not in scope

- Replacing Octane, Jira or Jenkins, or a release cockpit in Studio.
- Another language than TypeScript; MCP servers.
- Review of application code.
- Agents that run unattended in CI.

## Open questions

- Are the English terms in Studio clear to test analysts – for example "Design" and "Publish"? Test with the sketch.
- Does the change to Octane for manual execution disturb the work? Then link straight to the case.
- Which rules apply to Copilot in IntelliJ, where COVA cannot intervene?
- Where is the audit log kept centrally, for how long, and who may read it?
- May IT sign and distribute an internal desktop app?
