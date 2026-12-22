# Branching

One branch everybody shares – `main` – and a short branch for every piece of work. Why: [decision 0008](../decisions/0008-branching.md).

## The rules

| Rule                                        | What it means                                                                                    |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `main` is always the current state          | framework, projects and docs; there is no `develop` and no release branch                        |
| `main` changes only through a pull request  | for everybody, developers too – Bitbucket rejects a direct push                                  |
| one branch per ticket, gone after the merge | testers: `ticket/QA-123` (Studio makes it); developers: `feat/…`, `fix/…`, `docs/…` as they like |
| versions are tags on `main`                 | `vX.Y.Z`, made by `npm run release` – see [Releasing](./releasing.md)                            |
| every clone follows `main` by itself        | `cova` fast-forwards `main` on start; Studio's sync brings `main` into the ticket branch         |

## Testers: no Git needed

**Getting started** in Studio asks: _"Do you use Git yourself?"_ Click **Keep my work synced**, and from then on:

1. Your copy of COVA stays on the latest `main` – Studio and every `cova` start update it.
2. In a ticket's workspace click **Work on QA-123**. Studio saves what you were doing, switches to the branch
   `ticket/QA-123` and uploads your work to Bitbucket every few minutes.
3. **Share for review** opens the pull request in Bitbucket – click Create.
4. After the merge Studio notices that the branch is gone, takes you back to `main` and cleans up.

When Studio says **Sync paused**, you and a colleague changed the same file. Nothing is lost – click **Copy report
for a developer** and send it to one of us. More in the [Studio guide](../guide/studio.md#sync-for-testers).

## Developers

Use Git as you like; turn Studio's sync off (_"Yes, I use Git myself"_). Keep branches short, merge `main` into
them rather than letting them age, and delete them after the merge (Bitbucket does it with the setting below).

`cova` fast-forwards your `main` too when it has no commits of its own. Turn that off for a clone with
`git config cova.autoUpdate false`, or for a shell with `COVA_SKIP_UPDATE=1`. It never runs in Jenkins or when the
output is not a terminal.

## Merge conflicts

| Where                                     | What happens                                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| `cova` updates `main`                     | only a fast-forward; a changed file that also changed upstream stops it, your change stays   |
| Studio merges `main` into a ticket branch | the merge is aborted, the work stays committed on the branch, Studio pauses with a report    |
| the pull request in Bitbucket             | Bitbucket blocks the merge – the reviewer resolves it, or the tester syncs and asks for help |

Nothing ever resolves a conflict automatically.

## Bitbucket settings (once, by a repository admin)

Bitbucket Data Center, repository **Settings**:

1. **Branch permissions** → add for `main`: _Prevent changes without a pull request_ (everybody), _Prevent
   deletion_ and _Prevent rewriting history_.
2. **Merge strategies**: allow _Merge commit_ (or _Squash_ – Studio recognises both after the merge).
3. **Pull requests** → _Delete source branch after merging_ on by default. Studio relies on the deleted branch to
   know that a ticket is done.
4. Optional: **Merge checks** → _Minimum approvals_ 1. A green build is deliberately not required (decision 0008).

Bitbucket Cloud has the same under **Repository settings → Branch restrictions** and **Merge strategies**.
