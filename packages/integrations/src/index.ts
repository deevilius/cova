/**
 * Clients of the tools around COVA – Jira (releases and tickets), Octane (official test cases, runs, defects) and
 * Jenkins (builds and their results) – plus the personal credential store. No dependencies but the optional
 * `@napi-rs/keyring`; HTTP goes through Node's `fetch`.
 *
 * @packageDocumentation
 */
export { IntegrationError } from './errors.js';
export {
  baseUrlOf,
  bypassesProxy,
  DEFAULT_TIMEOUT_MS,
  type Fetch,
  HttpClient,
  type HttpOptions,
  type Log,
  networkSettings,
  type NetworkSettings,
  redact,
  type RequestOptions,
} from './http.js';
export {
  createCredentialStore,
  type CredentialService,
  type CredentialStore,
  type CredentialStoreOptions,
  DEFAULT_ACCOUNT,
  defaultCredentialsFile,
  FileCredentialStore,
  KEYRING_PREFIX,
  KeyringCredentialStore,
  type KeyringEntry,
  type KeyringEntryFactory,
  loadKeyring,
  MemoryCredentialStore,
  plaintextWarning,
} from './credentials.js';
export {
  type FixVersion,
  JIRA_VARIABLES,
  JiraClient,
  type JiraClientOptions,
  type JiraComment,
  type JiraIssue,
  type JiraSettings,
  jiraSettings,
  jqlString,
  type MyTicketsQuery,
  myTicketsJql,
  type RequirementPage,
} from './jira.js';
export {
  formatScript,
  htmlToText,
  OCTANE_TEST_FIELDS,
  OCTANE_VARIABLES,
  type OctaneField,
  OctaneClient,
  type OctaneClientOptions,
  type OctaneDefect,
  type OctaneRef,
  type OctaneResultRun,
  type OctaneResults,
  type OctaneResultStatus,
  type OctaneRun,
  type OctaneSettings,
  octaneSettings,
  type OctaneStep,
  type OctaneTest,
  type OctaneTestInput,
  type OctaneTestKind,
  parseScript,
  runIdentity,
  testResultsXml,
  textToHtml,
} from './octane.js';
export {
  type Artifact,
  type Build,
  type BuildRef,
  type BuildStatus,
  buildStatus,
  JENKINS_VARIABLES,
  JenkinsClient,
  type JenkinsClientOptions,
  type JenkinsSettings,
  jenkinsSettings,
  type JobRef,
  jobPath,
  type TestSummary,
} from './jenkins.js';
