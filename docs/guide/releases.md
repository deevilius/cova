# Releases and Octane

A release of the bank is a **Jira fix version**. COVA Studio turns it into a test scope and a go/no-go for the
acceptance:

1. the tickets of the fix version (Jira) touch **capabilities** – through their components and labels in
   [`capabilities.yml`](test-library.md#capabilities-yml);
2. the regression cases of those capabilities, and the cases born from the tickets, are the **suggested scope**;
3. you confirm, add or remove cases and save the scope as `qa/releases/<version>.yml` – reviewed in a pull request
   like code;
4. the **gate** checks the scope live against the test library, Octane, Jenkins and Jira and says **GO**, **NO-GO**
   or **INCOMPLETE**.

Octane stays the official record (decision [0004](../decisions/0004-test-library-in-git-octane-as-record.md)): every
case of an acceptance must be in Octane, and its results come from Jenkins.

## Connections

Studio → **Connections** (<kbd>g</kbd> <kbd>c</kbd>) holds your access to Jira, Octane, Jenkins and Confluence:

| Service    | Settings                                                                                                                    | Token                             |
| ---------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Jira       | `JIRA_URL`, `JIRA_PROJECT` (default project key), `JIRA_TEST_LEAD_FIELD` (test lead field, default `Test-Verantwortlicher`) | personal access token             |
| Octane     | `OCTANE_URL`, `OCTANE_SHARED_SPACE`, `OCTANE_WORKSPACE`, `OCTANE_CLIENT_ID`                                                 | client secret of your API key     |
| Jenkins    | `JENKINS_URL`, `JENKINS_USER`, `JENKINS_JOB` (e.g. `team/cova/main`)                                                        | API token (user → Security)       |
| Confluence | `CONFLUENCE_URL`, `CONFLUENCE_EMAIL` (Cloud only)                                                                           | personal access token / API token |

Settings are saved per user in `%USERPROFILE%\.cova\settings.json`, tokens in the **Windows Credential Manager** –
never in the repository, and the page never gets a token back. Where the Credential Manager cannot be used, COVA
falls back to a file in your profile and says so on the screen. A value in the environment or in the root `.env`
wins over both (handy on Jenkins); see `.env.example` in the repository root.
**Test connection** signs in and names the user or workspace.

## Publishing a case to Octane

In the [test library](test-library.md) screen, **Publish to Octane** on a `reviewed` case:

| Case `kind`         | Octane test                                                                                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `manual`            | manual test; the steps become the script, the expected results its validation steps                                                           |
| `automated`, `both` | automated test with `component` = project, `package` = capability, `class name` = case id; steps and expected results go into the description |

The name is `<id> <title>`. COVA writes `octane`, `octaneHash` and `status: published` into the case file – commit
it through a pull request. A later change of the case shows **changed** (drift) until it is published again, which
updates the same Octane test. A `draft` or `obsolete` case is refused.

::: warning Check on your Octane
Required fields, user-defined fields and the test types of your workspace may need more than COVA sends today. Try
the first publish against a sandbox workspace and tell the framework team what Octane asks for.
:::

## Results from Jenkins: `cova octane push`

Results reach Octane **only from Jenkins** – never from a workstation. After the runs, the pipeline sends, per
project and stage, one run per library case: the worst result of the tests that name the case with
`testCase('<ID>')` (flaky counts as passed), on the automated Octane test of the case.

```sh
npx cova octane push -p saucedemo -s abn --release 2026.12   # needs CI and the OCTANE_* variables
npx cova octane push -p saucedemo -s abn --dry-run           # what would be sent – also on a workstation
```

Tests that name no case, cases not yet published and cases whose Octane test is manual are listed and skipped. In the
`Jenkinsfile` the step runs when the build parameter `PUSH_OCTANE` is on; it reads the `OCTANE_*` variables from the
"Secret file" credential `cova-octane-env`.

## The release screen

**New release** → Jira project → **Load fix versions** → pick one → acceptance stage → **Suggest scope from Jira**.
The screen lists the tickets with the capabilities they touch (tickets without one are named: give them a component
or label, or pick cases by hand) and every library case by capability, the suggested ones ticked. **Save scope**
writes:

```yaml
# qa/releases/2026.12.yml
type: release
version: '2026.12'
jira: SHOP
stage: abn
created: '2026-12-01'
tickets: [SHOP-101, SHOP-102]
cases: [SAUCE-TC-0003, SAUCE-TC-0005]
```

The file holds only the scope. The gate is evaluated each time you open the release:

| Check                  | Fails (NO-GO) / warns when                                                   | Needs   |
| ---------------------- | ---------------------------------------------------------------------------- | ------- |
| Scope                  | no case, or a case that is not in a library                                  | –       |
| Reviewed               | a case is `draft` or `obsolete`                                              | –       |
| In Octane              | a case has no Octane id                                                      | –       |
| Octane up to date      | warns: a case changed since its publish                                      | –       |
| Automation linked      | warns: an automated case without spec                                        | –       |
| Requirements covered   | a capability touched by a ticket has no case in scope                        | Jira    |
| Tickets mapped / done  | warns: a ticket touches no capability / is not done                          | Jira    |
| Last Octane run passed | the last run of a published case did not pass                                | Octane  |
| No blocking defects    | an open defect with severity high or above is linked to a case (others warn) | Octane  |
| Jenkins regression     | the last finished build of `JENKINS_JOB` is not green                        | Jenkins |
| Last local run         | warns: a case failed in its last local run                                   | –       |

A check whose tool is not connected is **skipped**: then the verdict is at best INCOMPLETE, never GO. **Copy as
Markdown** / **Download Markdown** give the gate with all checks and the traceability table for the acceptance
meeting, a Confluence page or a Jira comment.

## Traceability

Studio → **Traceability** shows, for the whole library or one release: requirement (the Confluence pages of the
capability) → Jira tickets → test case → spec → last local result → last Octane run → open defects – with the counts
of cases outside Octane, automated cases without spec and cases without ticket.

## Manual testing

Manual cases are **run in Octane** – the record with the evidence; COVA writes nothing there. Studio → **Manual
testing** (<kbd>g</kbd> <kbd>u</kbd>) is the worklist for a release (on its acceptance stage) or the whole library (on
any stage you pick): every `manual` case with its state from the newest Octane run on that stage.

| State         | Means                                                                      |
| ------------- | -------------------------------------------------------------------------- |
| not in Octane | the case has no Octane id – publish it in the test library first           |
| not run       | no run of its Octane test on the stage yet                                 |
| open          | the newest run on the stage is not finished (`Planned`, `Not Completed` …) |
| failed        | the newest run on the stage failed                                         |
| blocked       | the newest run on the stage is blocked                                     |
| passed        | the newest run on the stage passed                                         |

A run is on a stage when one of its environment values in Octane is the stage name (`Stage: ABN` for `abn`) – set
it when you plan the run. Each row links the Octane test and its run, and opens the steps to read along; **changed**
says the case was edited since its publish, so Octane may show older steps. Cases of kind `both` are automated
tests in Octane: their results come from Jenkins and count in the gate, not here.

## Checking

`cova qa check` also checks `qa/releases/`: every file is readable, named after its version and lists only cases that
are in a test library.
