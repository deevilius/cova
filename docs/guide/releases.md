# Releases and Octane

A release of the bank is a **Jira fix version**. **Octane is the official record** for it: the test cases of an
acceptance, their runs, the go/no-go, review and audit live there. COVA Studio is the workbench in front of Octane: it
works **per ticket** – analyse the requirement, design cases with AI, publish them to Octane, automate a selection
(see [COVA Studio](studio.md)) – and filters _My tickets_ by fix version.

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
it through a pull request. A project with `"octane": false` in its `package.json`
([title and Octane](getting-started.md#title-and-octane)) publishes nothing. A later change of the case shows **changed** (drift) until it is published again, which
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
npx cova octane push -p protrader -s test21 --release 2026.12   # needs CI and the OCTANE_* variables
npx cova octane push -p protrader -s test21 --dry-run           # what would be sent – also on a workstation
```

Tests that name no case, cases not yet published and cases whose Octane test is manual are listed and skipped. In the
`Jenkinsfile` the step runs when the build parameter `PUSH_OCTANE` is on; it reads the `OCTANE_*` variables from the
"Secret file" credential `cova-octane-env`.

## After a release

Tests for the coming release carry `@next`, tests of behaviour it changes `@outgoing`
([Tags](./comdirect.md#tests-for-the-coming-release)). When the release is in production and on `test19`:

1. `npx cova release finish -p all --dry-run` shows what will change.
2. `npx cova release finish -p all` removes every `@next` and lists the `@outgoing` tests with file and line.
3. Delete the `@outgoing` tests and set library cases that only they covered to `obsolete`.
4. Open a pull request with the changes.

## Release files

Older versions of Studio had a release screen with a go/no-go gate, a traceability table and a manual-testing
worklist. They are gone (decision [0007](../decisions/0007-studio-along-the-quality-lifecycle.md)): Octane does
all three. Release scopes saved back then stay valid files:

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

## Checking

`cova qa check` also checks `qa/releases/`: every file is readable, named after its version and lists only cases that
are in a test library.
