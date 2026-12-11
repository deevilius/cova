---
name: explain-test
description: 'Explain a Voight test or Screenplay building block in simple words. Use when the user asks what a test or building block does. Read-only.'
argument-hint: 'file or selection to explain'
---

# Explain

Explain the selected test or file to a tester who is not a developer. Answer in the tester's language.

1. What does it test, in one or two sentences (business view)?
2. Walk through the steps: for each task / interaction / assertion say what the actor does and where it is defined
   (link the file in `src/screenplay/` or the voight-core building block).
3. Which tags does it have, in which environments does it run (see `environments/*.ts`, `onlyTags`/`excludeTags`)?
4. How to run it: `npx voight run -p <project> -- <spec>` and how to debug it: `npx voight debug <spec>:<line>`.
5. Point out anything that breaks the rulebook ([copilot-instructions.md](../../copilot-instructions.md)), briefly.
