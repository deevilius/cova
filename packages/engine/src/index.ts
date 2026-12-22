// The public API of the COVA command layer, re-exported by @comdirect-qa/cova-cli. Other modules are reachable
// by path (`@comdirect-qa/cova-engine/commands/run.js`) for the CLI and the Studio server.
export { doctor, type DoctorResult } from './commands/doctor.js';
export { init, type InitOptions } from './commands/init.js';
export { newEnvironment, registerEnvironment } from './commands/newEnvironment.js';
export { newSpec } from './commands/newSpec.js';
export { playwrightInvocation, type RunOptions, type RunResult } from './commands/run.js';
export { type EnvironmentOptions, type SpecKind, specKinds } from './templates.js';
export { findPlaceholders } from './commands/doctor.js';
export { workstationChecks, type Check, type CheckStatus, type WorkstationFacts } from './commands/setup.js';
export {
  summarize,
  formatSummary,
  type RunSummary,
  type FailedTest,
  type JsonResults,
  type JsonResultSuite,
} from './commands/summary.js';
export {
  catalogFromReport,
  collectTests,
  type TestCase,
  type TestCatalog,
  type ProjectOverview,
  type JsonReport,
  type JsonSuite,
} from './commands/list.js';
export { debugInvocation, uiInvocation, codegenUrl, type DebugOptions } from './commands/debug.js';
export { complete, completionScript, type CompletionContext } from './commands/completion.js';
export {
  agents,
  agentByName,
  agentInvocation,
  agentPrompt,
  findCopilot,
  runAgent,
  type AgentName,
  type AgentRequest,
  type AgentDefinition,
  type CopilotCommand,
  type RunAgentOptions,
  portablePrompt,
} from './commands/agent.js';
export {
  findWorkspace,
  selectProjects,
  type ProjectInfo,
  type ProjectSelection,
  type Workspace,
} from './workspace.js';
export {
  capabilitiesForTicket,
  defaultPrefix,
  nextTestCaseId,
  parseCapabilities,
  parseCatalog,
  parseSpecLink,
  parseTestCase,
  parseTestCaseBody,
  renderTestCase,
  scanLibrary,
  testCaseHash,
  TEST_CASE_KINDS,
  TEST_CASE_PRIORITIES,
  TEST_CASE_STATUSES,
  type Capabilities,
  type Capability,
  type Domain,
  type DomainCatalog,
  type LibraryCase,
  type LibraryScan,
  type SpecLink,
  type TestCase as LibraryTestCase,
  type TestCaseContent,
} from './commands/library.js';
export { loadRules, RULES_FILE } from './rules.js';
export { checkQa, scanQa, type QaProblem, type QaScan } from './commands/qa.js';
