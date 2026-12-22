# 0005 – AI sessions through the GitHub Copilot SDK

- Status: accepted (pending Nexus approval of the SDK packages)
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

**Update 2026-12-22:** the ACP path is removed; the SDK is the only transport for the chats of `cova ai` and Studio.

## Implementation status

- **ACP removed (done, 2026-12-22):** no fallback and no `COVA_AI_BACKEND` any more. Where the SDK is not installed or
  its runtime does not start, the chat ends with a message that says what to do; `--print` gives the prompt for
  Copilot Chat. The guard rails, the audit log and the session types moved from `src/acp/` to
  `packages/engine/src/ai/`. `cova ai check` and `--handover` still start Copilot CLI itself – that never was ACP.
- **Phase 2 (done):** the COVA Studio chat (`packages/server/src/chat.ts`) talks to the agents through a
  `ChatBackend` interface (first on ACP).
- **SDK backend (done):** `packages/engine/src/ai/copilotSdk.ts` opens the session on `@github/copilot-sdk` (1.0.34,
  MIT, an optional dependency of `@comdirect-qa/cova-cli`); `packages/engine/src/ai/backend.ts` opens it for the
  Studio chat and for `cova ai` in the terminal. It maps the SDK onto COVA's `SessionEvents`, so `GuardedEvents`,
  the audit log and both chat screens are unchanged:
  - the agents of `.github/agents/*.agent.md` are passed as custom agents (front matter `tools`, `skills`, body as
    prompt), `.github/skills` as skill directory; the rulebook `.github/copilot-instructions.md` is loaded by the
    runtime as custom instructions; no autopilot;
  - `onPermissionRequest` (shell, write with diff, read, URL, MCP …) goes through `GuardedEvents` to the tester;
    COVA answers only `approve-once` or `reject` – never for the session, the location or permanently;
  - `hooks.onPreToolUse` runs `checkToolCall` before every tool call, also before those the runtime would run
    without asking; a refusal goes through `GuardedEvents` (warning + audit entry) and denies the call;
  - `ask_user` and forms go to the tester; sub-agent output is not streamed into the chat;
- `cova doctor --setup` shows whether the SDK and a runtime are there.
- **Runtime and the exe rule:** the SDK runs the agent in a runtime process. By default it is the platform package
  `@github/copilot-sdk-<os>-<arch>` (Windows: about 200 MB with `copilot-runtime.exe`, `rg.exe` and native
  modules) – an npm package from Nexus, not a separate download, but it contains exe files and may be blocked like
  them. `COPILOT_CLI_PATH` points the SDK at another runtime instead; it must speak the SDK's protocol version:
  Copilot CLI 1.0.128 (protocol 4) does not work with SDK 1.0.34 (protocol 3). Where neither is possible,
  there is no chat inside cova or Studio.
- **Open:** Nexus and security approval of `@github/copilot-sdk` and its platform package – since ACP is gone, the
  chats on work laptops depend on it.

## Consequences

- Good: no hand-written protocol code; one session layer for the browser and the terminal.
- Bad: the SDK is young and may change; a dependency on its release cycle.
- Follow-up: `packages/engine/src/ai/`, chat screen in Studio, `docs/security/ai-harness.md` (controls unchanged,
  implementation moves), `cova doctor --setup` checks the SDK instead of the CLI's ACP mode.
