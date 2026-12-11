export { main } from './cli';
export { doctor, type DoctorResult } from './commands/doctor';
export { init, type InitOptions } from './commands/init';
export { newEnvironment, registerEnvironment } from './commands/newEnvironment';
export { newSpec } from './commands/newSpec';
export { playwrightInvocation, type RunOptions, type RunResult } from './commands/run';
export { type EnvironmentOptions, type SpecKind, specKinds } from './templates';
export { findPlaceholders } from './commands/doctor';
export { workstationChecks, type Check, type CheckStatus, type WorkstationFacts } from './commands/setup';
export {
  summarize,
  formatSummary,
  type RunSummary,
  type FailedTest,
  type JsonResults,
  type JsonResultSuite,
} from './commands/summary';
export {
  catalogFromReport,
  collectTests,
  type TestCase,
  type TestCatalog,
  type ProjectOverview,
  type JsonReport,
  type JsonSuite,
} from './commands/list';
export { debugInvocation, uiInvocation, codegenUrl, type DebugOptions } from './commands/debug';
export { complete, completionScript, type CompletionContext } from './commands/completion';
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
} from './commands/agent';
export {
  findWorkspace,
  selectProjects,
  type ProjectInfo,
  type ProjectSelection,
  type Workspace,
} from './workspace';
