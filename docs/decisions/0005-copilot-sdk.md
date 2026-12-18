# 0005 – AI sessions through the GitHub Copilot SDK

- Status: proposed
- Date: 2026-12-18
- Deciders: COVA QA

## Context and problem

`cova ai` drives GitHub Copilot CLI through the Agent Client Protocol (ACP, `packages/cli/src/acp/`): a hand-written
JSON-RPC connection, with COVA's guard rails and audit log on top. COVA Studio (decision 0003) shows the chat in the
browser and needs the same agents, approvals and audit log there. GitHub now offers the Copilot SDK
(`@github/copilot-sdk`), which embeds the same agent runtime in a Node program, with custom agents, tool filtering,
an `onPreToolUse` hook and an `onPermissionRequest` handler.

## Options

1. Keep ACP and forward its events to the browser.
2. Switch the session layer to the Copilot SDK and keep COVA's guard rails (`checkToolCall`), approvals and audit log.

## Decision

Option 2, once the SDK is available through Nexus and approved. The guard rails stay COVA's own code and run in
`onPreToolUse`; approvals go through `onPermissionRequest` to a dialog in the browser (allow once or deny, never
"always"); every event is written to the existing audit log, so `cova ai audit` and `cova ai commits` keep working.
ACP stays until the SDK path is proven, then `acp/connection.ts` is removed.

## Consequences

- Good: no hand-written protocol code; one session layer for the browser and the terminal.
- Bad: the SDK is young and may change; a dependency on its release cycle.
- Follow-up: `packages/cli/src/ai/`, chat screen in Studio, `docs/security/ai-harness.md` (controls unchanged,
  implementation moves), `cova doctor --setup` checks the SDK instead of the CLI's ACP mode.
