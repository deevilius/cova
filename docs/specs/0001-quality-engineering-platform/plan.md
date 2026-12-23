# 0001 – Plan: from the pilot to three repositories

- Status: draft
- What and why: [spec](./spec.md)

No dates on purpose: a wave starts when the approvals and the time for it are there. Sizes are a first estimate that the
team has to confirm.

## Architecture

A thin Studio app connects to a project repository. COVA is installed there, in the version that repository names – the
same one the IDE and Jenkins use.

| Repository       | Holds                                                                                                   | Released                     |
| ---------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `cova-framework` | all `packages/*` including the Studio UI, a new `standards` package (rules, ESLint, skills), demo, docs | to Nexus, one shared version |
| `cova-projects`  | the test projects with their library, `requirements/`, project rules                                    | not versioned, pins COVA     |
| `cova-studio`    | the shell: window, setup, connecting repositories, starting the server                                  | rarely, distributed by IT    |

Rules, test data queries and the library get no repository of their own; each split costs one more pull request per
change.

**Contract between app and framework** – the only part that has to stay stable; the app supports the current and the
previous protocol:

```text
> cova app --no-open --json      (--json is new)
{ "protocol": 1, "version": "1.4.0", "url": "http://127.0.0.1:<port>", "loginUrl": "…?token=<one-time>" }
```

**The shell** is a signed app from IT (Tauri or Electron). Until then the Edge window of today stays.

### New building blocks

| Block                            | Where                 | How                                                                             |
| -------------------------------- | --------------------- | ------------------------------------------------------------------------------- |
| Bitbucket                        | `integrations`        | REST: read pull requests and diffs, comment, set the build status               |
| SSH, batches, logs               | `core`                | like the Oracle ability; npm package `ssh2`; only named batches and paths       |
| Laws and standards               | `standards` (new)     | `defineRules` with `extends`, skills and agents for `.github/`                  |
| Search in Octane, create defects | `integrations`        | extends the Octane client                                                       |
| Tools of the assistant           | `engine/ai`           | Copilot SDK tools instead of MCP; reading is free, writing needs a confirmation |
| Requirement change alarm         | `engine/quality`      | remembers the checked page version and finds the cases of the ticket            |
| Test data finder                 | projects and `server` | named SQL files with parameters, run with a read-only user                      |

### A batch in a project (sketch, does not exist yet)

```ts
batches: {
  settlement: {
    script: '/opt/batch/run_orders.sh',
    parameters: { date: 'date' },
    success: [0],
    warning: [4],
    timeout: '15m',
    log: { file: '/var/log/batch/orders.log', error: /ERROR|Exception/, counters: { rejected: /rejected=(\d+)/ } },
  },
},
```

The change to the batch user uses a `sudo` rule for exactly these scripts (`sudo -n -u batch <script>`). Testers must not
be able to change the scripts, and both COVA and the script check the parameters.

## Waves

| Wave        | Packages                 | Goal                                                                                             |
| ----------- | ------------------------ | ------------------------------------------------------------------------------------------------ |
| 1 Prepare   | A1, A2, A4, A5, A8       | clarify access, check the technology                                                             |
| 2 Prove     | A3, A6, A7               | pilot with the comdirect API                                                                     |
| **Stop**    |                          | Did it replace manual work? Extend, improve or end.                                              |
| 3 Save time | B1, B2, B7, B10, B13     | test cases, test data, limits for AI                                                             |
| 4 Test more | B5, B6, B12              | logs, batches, the second team                                                                   |
| 5 Round off | B3, B4, B8, B9, B11, B14 | warn earlier, review, answer questions                                                           |
| **Stop**    |                          | Is a second team working with COVA, are the packages in Nexus? Otherwise stay in one repository. |
| 6 Split     | C1, C2                   | projects in their own repository                                                                 |
| **Stop**    |                          | Does IT allow a signed app? Otherwise keep the Edge window.                                      |
| 7 Roll out  | C3, C4, C5               | a real program for all teams                                                                     |

At most two packages at a time. The monthly release sets the rhythm: choose after a release, build in the middle, only
fix before the regression round.

### Packages

| Package                        | Done when                                                                      | Needs                             | Size   |
| ------------------------------ | ------------------------------------------------------------------------------ | --------------------------------- | ------ |
| A1 Approvals                   | every approval has a contact and an answer                                     | –                                 | small  |
| A2 COVA in the company network | `cova doctor --work` passes                                                    | A1; read access to Nexus, Copilot | small  |
| A3 Requirement check           | the PO uses the questions in the meeting                                       | A2                                | small  |
| A4 Regression set sorted       | every case is marked API, web, batch or manual; ten are chosen                 | –                                 | small  |
| A5 Foundation                  | peer dependencies match, the self-protection of the agents is covered by tests | –                                 | small  |
| A6 API and nightly run         | five nights without a false alarm                                              | A2                                | medium |
| A7 Ten regression cases        | a release uses the results of five, five more run alongside                    | A4, A5, A6                        | medium |
| A8 AI profile                  | information security and compliance have seen it                               | –                                 | small  |
| B1 Library                     | testers search first, then write                                               | A7                                | large  |
| B2 Simpler Studio              | a test analyst takes a ticket through it without help                          | A7                                | medium |
| B3 Requirement change alarm    | a late change shows up before the test                                         | A3, B1                            | medium |
| B4 Early warning               | open acceptances per release are on the start page                             | A2                                | small  |
| B5 Read logs                   | a real error in a log was found in Studio                                      | A1; SSH access                    | medium |
| B6 Run batches                 | one test checks order, batch and result                                        | B5; `sudo` rule                   | medium |
| B7 Test data finder            | somebody without SQL finds matching test data                                  | A1; read-only database user       | medium |
| B8 Pull request review         | every test pull request is checked beforehand                                  | A5; Bitbucket token               | medium |
| B9 Open assistant              | the evaluation set confirms good answers                                       | B1, B13                           | large  |
| B10 Evaluation set             | every change of AI or rules is compared before and after                       | A3                                | small  |
| B11 Decouple and publish       | an empty computer installs COVA from Nexus only                                | A5; write access to Nexus         | medium |
| B12 Second team                | it completes a release without daily help                                      | B1, B2                            | medium |
| B13 Tighter limits for AI      | all attacks in the evaluation set fail                                         | A5, B10                           | medium |
| B14 Evidence                   | a sample audit needs no extra work                                             | A7, A8; storage, works council    | medium |
| C1 Split the repositories      | a nightly run and an update worked in the new repository                       | B11, B12                          | medium |
| C2 Connect a repository        | a new computer is ready without instructions                                   | C1                                | medium |
| C3 Desktop app                 | IT distributes it                                                              | C2; signing, distribution         | large  |
| C4 Release briefing            | a release decision was prepared with it                                        | B4, B9                            | medium |
| C5 More teams                  | every team has a trained contact                                               | B12                               | large  |

The longest chain is A1 → A2 → A6 → A7 → B1 → B12 → C1 → C2 → C3; B2 has to be done before B12 as well. B10 and B13 come
before AI reads logs or prepares batches.

**If there is time for half of it:** A1–A8, B1, B5, B6 and B7. They need neither separate repositories nor a desktop app.

### Until an approval is there

| Missing               | Work with                                               |
| --------------------- | ------------------------------------------------------- |
| Copilot in Studio     | the printed prompt (`--print`) in Copilot Chat          |
| SSH                   | downloaded log files; batches started by hand           |
| Database user         | collect the queries in the repository, run them by hand |
| Write access to Nexus | one repository                                          |
| Signed app            | the Edge window with its own icon                       |

## AI costs

**An estimate, not a measurement** (December 2026): COVA does not show its AI usage yet. Assumed is a mid-range model at
about $2 per million input tokens and $10 per million output tokens; a top model costs about twice as much. The prices
come from a [third-party overview](https://www.cloudzero.com/blog/github-copilot-cost/) and have to be checked against
the price list of GitHub.

| Task                             | Cost       |
| -------------------------------- | ---------- |
| Ask a question                   | $0.05–0.20 |
| Check a requirement              | $0.05–0.20 |
| Draft the test cases of a ticket | $0.30–1    |
| Review a test pull request       | $0.20–0.50 |
| Repair a test                    | $0.50–2    |
| Build a test, with the browser   | $1–4       |

| Role                | Typical month                                          | Usage per person | Proposed budget |
| ------------------- | ------------------------------------------------------ | ---------------- | --------------- |
| Test analyst        | 10 requirement checks, 10 test designs, many questions | $10–20           | $50             |
| Automation engineer | 15 tests built, 15 repaired, 20 reviews                | $40–100          | $100            |
| AI expert           | long sessions every day, work on the framework         | $100–200         | $150            |

A team of 20 (15 test analysts, 4 automation engineers, 1 AI expert) would use roughly $600 a month, about $30 per
person. The functions of waves 3 to 7, such as the open assistant and the evaluation set, are not included.

- **Billing**: Copilot [charges by usage](https://docs.github.com/en/copilot/concepts/billing/usage-based-billing-for-organizations-and-enterprises);
  one credit is $0.01. An Enterprise licence includes 3,900 credits per person and month in a shared pool. A personal
  budget counts usage from that pool as well. The licence itself is not part of the figures above.
- **What drives the costs**: the model, long chats and browser sessions. Start a new chat for every task and reuse
  building blocks before exploring the application.
- **In the pilot**: start with the proposed budgets, compare them with the Copilot billing after the first monthly
  release and adjust them. Figures are reported per role or team, never per person.
- **To clarify with IT**: does AI stop when a budget is used up, or does it continue at extra cost?

## Splitting the repositories

[Decision 0008](../../decisions/0008-branching.md) keeps everything in one repository until several teams use COVA. That
stays right; the split needs a new decision.

### Trial, December 2026

Version 0.7.0 was packed with `npm pack` and installed into a separate repository with the three comdirect projects.
Listing environments, creating a spec, type check, rules, library check, starting Studio and an API test against a local
server worked. Not tested: Windows, Nexus, Jenkins, the real API. To change first:

1. The peer dependency on `@playwright/test` in `core` and `comdirect` is older than the version of the projects, so
   `npm install` fails.
2. The protected paths of the agents have to follow the layout of the new repository.
3. The automatic update expects the source of COVA and has to recognise a project repository.
4. The practice mode needs `projects/demo` as a template in a package.
5. The ESLint rules read the source of `core` and have to move into a package.
6. The release has to build the documentation before it packs `engine`.
7. `.github/` mixes rules for projects and for the framework.

### Steps

1. **Decouple** – these changes, in the repository of today. Every pull request builds a trial project repository.
2. **Publish** – packages in Nexus; the projects keep using the workspace.
3. **Move the projects** – with their history, right after a monthly release. The old folders become read-only.
4. **Start `cova-studio`** – once IT has approved the kind of app.

Steps 1 and 2 are useful without a split and change nothing in daily work. If step 3 fails, everyone continues in the
old repository.

- **Nexus must never look up `@comdirect-qa` in the public registry**, or somebody could plant a package of that name.
- **An update of the framework is a pull request** made by `cova upgrade` (new): version, lock file and AI rules. The
  way back is a revert. No updates shortly before the regression round.

## Next steps

1. Check one real requirement and show the result to its PO.
2. Sort the monthly regression set.
3. Hand in one application for all approvals, with the AI profile.
4. Let two or three test analysts try the sketch of Studio without an explanation.
