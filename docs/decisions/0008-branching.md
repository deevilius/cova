# 0008 – One `main`, short ticket branches, and clones that update themselves

- Status: proposed
- Date: 2026-12-21
- Deciders: COVA QA
- Amends: [0006](./0006-tester-sync.md) (ticket branches instead of one long-lived `tester/<name>` branch)

## Context and problem

Framework, projects and docs live in one repository, and that stays so. Most of the people who use it are testers:
some write tests, some only run them or work in COVA Studio, many don't know Git. In theory anybody may change
anything, in practice a few developers change the framework. What has to be avoided is a tester who did not pull for
two months and works on an old COVA. Releases are already tags on `main` (see [Releasing](../contributing/releasing.md)).

## Options

1. **Git Flow** (`develop`, `release/*`, `hotfix/*`) – common in large companies, but more long-lived branches mean
   more confusion and more outdated clones. Nothing here is shipped on a schedule that would need release branches.
2. **Testers on the latest release tag, developers on `main`** – protects testers from a broken `main`, but they lag
   until the next release, and releases would have to be made far more often.
3. **Framework as an npm package, tests in their own repository** – the usual way for a framework with many teams, but
   it splits the repository, and updating needs a step again (`npm update`). Worth a look once several teams use COVA.
4. **Testers push straight to `main`** – simplest, but no review.
5. **Trunk-based: one `main`, short-lived branches per ticket, pull requests only, and tooling that keeps every clone
   on the latest `main`.**

## Decision

Option 5.

- **`main` is always the current state** of framework and projects. No `develop`, no release branches – a version
  stays a tag `vX.Y.Z` on `main`.
- **`main` changes only through pull requests** – for everyone, developers included. Bitbucket enforces it (branch
  permissions, see [Branching](../contributing/branching.md)). A green Jenkins build is not required to merge; the
  pull request build runs anyway and reviewers look at it.
- **One short-lived branch per Jira ticket**, deleted when its pull request is merged. Testers get theirs from Studio:
  **Work on QA-123** in the ticket workspace switches to `ticket/QA-123` (the existing one, the one on Bitbucket, or a
  new one from the latest `main`) after saving the work of the branch it leaves. Work that belongs to no ticket still
  goes to the fallback `tester/<name>` of 0006. Developers name their branches as they like (`feat/…`, `fix/…`).
- **Clones keep themselves up to date** – this, not the branching model, solves the old-clone problem:
  - `cova` (and so `cova app`) checks on start, at most once an hour, whether `origin/main` has new commits
    (`packages/cli/bin/self-update.js`). On `main` without local commits it fast-forwards and runs `npm install` when
    the lock file changed; on any other branch it only says how far behind it is. It never merges, never stashes and
    never touches a conflict. CI, non-terminal output, `COVA_SKIP_UPDATE=1` and `git config cova.autoUpdate false`
    turn it off.
  - With Studio's sync on, `main` without own changes is fast-forwarded on every sync, and a ticket branch gets
    `main` merged in. When Bitbucket has merged and deleted the branch, Studio switches back to `main` and deletes it
    locally. A branch deleted without being merged pauses sync – the work stays on the laptop.
  - Studio asks once per clone: _"Do you use Git yourself?"_ – _No_ turns sync on.

**Merge conflicts** are never resolved automatically. Updating `main` can't conflict (fast-forward only; an
uncommitted change in a file that changed upstream stops the update and keeps the change). Merging `main` into a
ticket branch aborts on a conflict, keeps the tester's work and pauses with a report for a developer (as in 0006). A
conflict in the pull request is resolved by the reviewer, or by syncing the branch first.

## Consequences

- Good: everybody works on the latest `main` without Git commands; one branch name per ticket links Jira, the pull
  request and the work.
- Good: short branches mean small reviews and few conflicts.
- Bad: a broken `main` reaches every tester within the hour – reviews have to look at the pull request build.
- Bad: a paused sync or a failed update still needs a developer.
- Follow-up: Bitbucket branch permissions and "delete source branch after merging" (done by an admin);
  [Branching](../contributing/branching.md), [Studio](../guide/studio.md#sync-for-testers), `CONTRIBUTING.md`.
