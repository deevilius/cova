/**
 * The JSON shapes of the Studio API – what the routes in `api.ts` answer and the event stream sends. COVA Studio
 * imports its types from here (types only, nothing of the server ends up in the browser), so a change that Studio does
 * not expect fails its type check. The types stay where the code that fills them lives; this is the one list of them.
 */
export type { AgentInfo, DoctorReport, OverviewInfo, RunInfo, SessionInfo, StagesInfo } from './api.js';
export type { ChatItem, ChatState, ChatTool } from './chat.js';
export type { RepoFile, SavedFile } from './files.js';
export type { JenkinsInfo, LibraryCaseInfo, LibraryInfo, MyTicketsInfo, TicketDetail } from './quality.js';
export type { SyncState, SyncStatus } from './sync.js';
export type { TaskInfo, TaskSnapshot } from './tasks.js';

export type { FormField } from '@comdirect-qa/cova-engine/ai/toolCalls.js';
export type { NextStep } from '@comdirect-qa/cova-engine/commands/agent.js';
export type { DoctorCheck, DoctorItem } from '@comdirect-qa/cova-engine/commands/doctor.js';
export type { EnvironmentSummary } from '@comdirect-qa/cova-engine/commands/env.js';
export type { QaProblem } from '@comdirect-qa/cova-engine/commands/frontMatter.js';
export type {
  Capability,
  Domain,
  TestCaseKind,
  TestCasePriority,
  TestCaseStatus,
} from '@comdirect-qa/cova-engine/commands/library.js';
export type { TestCase } from '@comdirect-qa/cova-engine/commands/list.js';
export type { FailedTest } from '@comdirect-qa/cova-engine/commands/summary.js';
export type { Counts, Lane, RunState as LiveRun } from '@comdirect-qa/cova-engine/model/dashboard.js';
export type { AutomationSuggestion } from '@comdirect-qa/cova-engine/quality/automation.js';
export type {
  ConnectionsInfo,
  Service,
  ServiceState,
} from '@comdirect-qa/cova-engine/quality/connections.js';
export type { BugDraft, FailureKind, Verdict } from '@comdirect-qa/cova-engine/quality/failures.js';
export type { Insights } from '@comdirect-qa/cova-engine/quality/insights.js';
export type { CaseResult } from '@comdirect-qa/cova-engine/quality/results.js';
export type { MyTicket } from '@comdirect-qa/cova-engine/quality/tickets.js';
export type { PreviewRow } from '@comdirect-qa/cova-engine/ui/preview.js';
export type { FixVersion, RequirementPage } from '@comdirect-qa/cova-integrations';
