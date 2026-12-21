# Checking requirements in Confluence

`cova ai check` reviews a requirement page in Confluence against the central
criteria catalog `requirements/catalog.md` in the repository root and drafts **one comment** with a status per criterion and numbered questions to the author. You read and edit
the draft – only after your OK does COVA post it on the page.

```sh
npx cova ai check https://confluence.example.com/pages/viewpage.action?pageId=123456
```

## Set-up (once)

1. Create a token:
   - **Server / Data Center**: Confluence → your profile → _Personal Access Tokens_ → create.
   - **Cloud** (`*.atlassian.net`): id.atlassian.com → _Security_ → _API tokens_.
2. Copy `.env.example` in the repository root to `.env` (git-ignored) and fill it in:

   ```sh
   CONFLUENCE_URL=https://confluence.example.com
   CONFLUENCE_TOKEN=<your token>
   # Cloud only:
   # CONFLUENCE_EMAIL=you@example.com
   ```

   Variables set in the shell win over `.env`. `CONFLUENCE_FLAVOR=server|cloud` overrides the detection
   (`*.atlassian.net` → Cloud).

3. Test it: `npx cova confluence test` – prints the user the token belongs to.

Never paste the token into a chat. Company CA not trusted? Set `NODE_EXTRA_CA_CERTS` to the CA file.

## How a check runs

1. COVA reads the page, its comments (with replies) and the catalog.
2. GitHub Copilot CLI runs the agent `cova-analyst` **once, without chat**: everything is in the prompt, shell and
   file changes are switched off, repository instructions are not loaded. That keeps the AI credits per check low.
3. The draft is saved under `target/requirements-review/<page id>.md` and shown in the terminal.
4. You choose: **post**, **edit first** (opens `$EDITOR`, VS Code or Notepad), or **do not post**.
5. Posted comments start with _COVA requirements review_ (comments of earlier versions, titled
   _COVA Anforderungsprüfung_, are recognised too). On the next check of the same page COVA reads them and their
   replies and only asks what is still open or new.

Ways to start it: `cova ai check <page>`, or COVA Studio (`cova` → Agents, agent **check**). The page is a URL (`…?pageId=…`, `/display/SPACE/Title`,
`/wiki/spaces/KEY/pages/…`) or the page id. Short links (`/x/…`) do not work.

**Without Copilot CLI** (Copilot Chat in the IDE): `npx cova ai check <page> --print | clip` and paste the prompt into
Copilot Chat. The chat writes the draft file; then post it yourself:

```sh
npx cova confluence comment 123456 --file target/requirements-review/123456.md
```

## The comment

```markdown
## COVA requirements review

Reviewed by Erika Muster · 2026-12-14 · page version 7 · catalog requirements/catalog.md

| Criterion                      | Status | Reason                                        |
| ------------------------------ | ------ | --------------------------------------------- |
| T1 Acceptance criteria present | ✅     | Section “Acceptance criteria” with 5 criteria |
| A1 No vague terms              | ⚠️     | “promptly” without a time limit               |

### Questions

1. **A1** – “The order is confirmed promptly.” – Within what time must the confirmation appear?
```

## A Jira ticket without business requirement

A component requirement (KA) usually comes with a business requirement (FA): the Confluence page linked to the
ticket's epic – check that page. A ticket without FA, e.g. a bug fix or an improvement, is checked in Jira itself:

```sh
npx cova ai check SHOP-123          # or the browse link of the ticket
```

COVA reads the ticket, its description and its comments (earlier COVA reviews included) and drafts the same comment
in `target/requirements-review/SHOP-123.md`. After your OK it posts it on the ticket, converted to Jira markup. A
draft from a chat (`--print`) is posted with `npx cova jira comment SHOP-123 --file target/requirements-review/SHOP-123.md`.
Jira is set up under Studio → Connections (`JIRA_URL`, token). In Studio the ticket workspace offers _Check the
ticket with the analyst_ for a ticket without FA.

## Changing the catalog

`requirements/catalog.md` is plain Markdown: one bullet per criterion with an id (`T1`, `A3`, …), the question and
hints. The ids are grouped by their letter: **T** testability, **A** ambiguity & completeness, **C** consistency &
dependencies. Change it by pull request. Keep it short – it goes to the AI with every check.

## Other Confluence commands

| Command                                              | What it does                                           |
| ---------------------------------------------------- | ------------------------------------------------------ |
| `cova confluence test`                               | checks settings and connection                         |
| `cova confluence page <page> [--json]`               | the page as Markdown                                   |
| `cova confluence comments <page> [--json]`           | its comments and replies                               |
| `cova confluence comment <page> --file <md> [--yes]` | posts a Markdown file as one comment after you confirm |
