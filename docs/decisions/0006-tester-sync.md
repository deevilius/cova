# 0006 – Studio syncs a tester's work to a personal branch

- Status: accepted, amended by [0008](./0008-branching.md) (a branch per ticket, `main` kept up to date)
- Date: 2026-12-18
- Deciders: COVA QA

## Context and problem

Testers work in their own clone on their laptop, mostly through COVA Studio. The agents write their results as
files – exploration reports, test plans, library cases in `projects/<p>/qa/`, sometimes specs. Testers don't use Git:
they stay on `main`, never commit, pull or push. Their work never reaches the team, and their clone drifts from
`main` until a developer untangles it by hand.

## Options

1. Teach Git – training and a cheat sheet. Has not worked so far.
2. Studio commits and pushes straight to `main`. Simple, but needs `main` open to every tester and skips review.
3. Studio syncs to a personal branch `tester/<name>`, keeps `main` merged into it and offers a pull request link.

## Decision

Option 3. Opt-in per clone (`git config cova.sync true`, the switch "Keep my work synced" in Studio's header), so
developers keep their own Git. Studio (`packages/cli/src/server/sync.ts`) runs on start, every 5 minutes, after an
agent's turn or chat and 30 s after a save in the editor:

1. the first time on `main`: switch to `tester/<git user.name>` at the current commit – unpushed commits and
   uncommitted changes come along;
2. commit the changes in `projects/` only (conventional message, normal hooks); changes elsewhere are reported, never
   committed;
3. fetch, merge `origin/tester/<name>` (a second laptop) and `origin/main`; on a conflict abort the merge, keep the
   tester's work and pause with a banner and a report to copy for a developer – never resolve automatically;
4. push the branch; Bitbucket sign-in comes from Git's credential manager.

"Share for review" opens the create-pull-request page of Bitbucket Cloud or Data Center (or GitHub); the tester clicks
Create, a reviewer merges. The agents still never commit or push themselves.

The pre-push hook (`scripts/pre-push.mjs`) runs `npm run verify` as before, but only `npm run qa:check` when the push
changes nothing but test artefacts in `projects/*/qa/` – a rule of the hook, not a bypass.

## Consequences

- Good: a tester's work is on Bitbucket within minutes, reviewed through pull requests, and their clone follows
  `main` without Git commands.
- Good: nothing is lost on a conflict – the merge is aborted, the commit stays on the branch.
- Bad: one long-lived branch per tester; merge commits from `main` in its history.
- Bad: a paused sync needs a developer.
- Follow-up: docs/guide/studio.md (sync, editor); CI of pull requests runs `npm run verify` as for every branch.
