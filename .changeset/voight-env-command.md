---
'@comdirect-qa/voight-cli': minor
---

New command `voight env [-p <project>] [--env <stages>] [--json]`: shows the resolved environments of a project –
name, default stage, base URL, API URL, credential role names, tag filters, production flag and placeholder
addresses. It never prints credentials, headers, databases, vars or secret names, so AI agents (e.g. GitHub Copilot
with `playwright-cli`) can read the base URL instead of guessing it. Like `list`, it never asks questions and uses all
projects when none is selected; an unknown stage exits with code 1.
