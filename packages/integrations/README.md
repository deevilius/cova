# @comdirect-qa/cova-integrations

Clients of the tools around [COVA](../../README.md) – Jira, Octane, Jenkins – and the store for the personal tokens
they need. Used by COVA Studio (release scope, test library, results) and by `cova octane push` on Jenkins. Only
Node's `fetch`; the one dependency, `@napi-rs/keyring`, is optional.

| Module                                    | What it does                                                                                                                                                                                                                                                |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JiraClient`                              | Jira Server / Data Center, REST v2, personal access token: `fixVersions(project)`, `issuesOfFixVersion(project, version)` (components, labels, status), `issue(key)`, `search(jql)`.                                                                        |
| `OctaneClient`                            | API access key (client id / secret) for one shared space and workspace: `getTest(id)` (manual with script, automated), `createTest`, `updateTest`, `latestRuns`, `defectsOfTests`.                                                                          |
|                                           | `pushTestResults` + `waitForTestResults` send automated results – **only on CI** (`CI` set): Octane results are written from Jenkins only.                                                                                                                  |
| `JenkinsClient`                           | User + API token: `builds(job)`, `build(job, n)`, `artifact(job, n, path)`, `findArtifacts`, `testSummary`; multibranch jobs as `{ job: 'team/cova', branch: 'feature/x' }`.                                                                                |
| `createCredentialStore()`                 | Personal secrets per service (`jira`, `octane`, `jenkins`, `confluence`) in the **Windows Credential Manager** (entries `cova:<service>`); without `@napi-rs/keyring` a **plaintext** fallback file `%USERPROFILE%\.cova\credentials.json`, with a warning. |
| `HttpClient`, `redact`, `networkSettings` | Shared HTTP: timeouts, error messages a tester can act on, tokens/cookies redacted in every message and log line, proxy (`HTTPS_PROXY`, `NO_PROXY`, `NODE_USE_ENV_PROXY`) and `NODE_EXTRA_CA_CERTS` hints.                                                  |

Errors the user can fix are `IntegrationError`s (with `service` and HTTP `status`); their message is meant to be shown
as it is and never contains a token.

```ts
import { createCredentialStore, JiraClient, jiraSettings } from '@comdirect-qa/cova-integrations';

const store = createCredentialStore();
const jira = new JiraClient(jiraSettings(process.env, await store.get('jira')));
for (const issue of await jira.issuesOfFixVersion('SHOP', '2026.12')) {
  console.log(issue.key, issue.components.join(', '), issue.status);
}
```

Settings come from the environment (`JIRA_URL`, `JIRA_TOKEN`; `OCTANE_URL`, `OCTANE_SHARED_SPACE`,
`OCTANE_WORKSPACE`, `OCTANE_CLIENT_ID`, `OCTANE_CLIENT_SECRET`; `JENKINS_URL`, `JENKINS_USER`, `JENKINS_TOKEN`); a
secret from the credential store is used when its variable is not set. `OCTANE_URL` may be the browser URL with
`?p=<shared space>/<workspace>`.

Behind a proxy, Node's `fetch` needs `NODE_USE_ENV_PROXY=1` next to `HTTPS_PROXY`; a company CA goes into
`NODE_EXTRA_CA_CERTS` (read at start-up).

To check on a real Octane: the defect field that links tests (`defectTestField`, default `test`) and the fields your
workspace requires for new tests.
