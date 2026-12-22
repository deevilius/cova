# 0012 – A practice mode with simulated systems

- Status: accepted
- Date: 2026-12-22
- Deciders: COVA QA

## Context and problem

COVA Studio follows a ticket through Jira, Confluence, Octane and Jenkins. Outside the corporate network none of them
answers: the way through Studio could neither be shown nor practised nor tested in a browser, and errors in it only
showed up at work. The agents also need a GitHub Copilot licence.

## Options

1. **Fake answers inside Studio** (a switch in the web app) – little code, but server and clients stay untested.
2. **Test instances of the real systems** – closest to reality, but licences, set-up and network are missing.
3. **Simulated services on `127.0.0.1`** that speak the parts of the REST APIs COVA uses, on a copy of the demo project.

## Decision

Option 3, as `cova app --demo`. The clients of `cova-integrations` and `cova-confluence` run unchanged against the
simulation. The copy is a workspace of its own below `target/practice/`, so the packages are found but nothing gets into
Git; connections live in a separate settings file and a credential store in memory. The agents are recordings behind
the same guard rails, approvals and audit log as the real ones. The browser tests of Studio (`npm run test:studio`)
use the same mode.

Studio can start the practice mode itself. It is still a process of its own with its own window, not a switch inside
Studio: real and invented data never share a server, and a page cannot show both.

## Consequences

- Good: demos, training and browser tests need neither network nor licence, and all three see the same data.
- Good: errors between the steps of the lifecycle show up in CI.
- Bad: the simulation says what COVA assumes about the real systems. It cannot prove those assumptions – `cova doctor
--work` checks them where the systems are.
- Bad: a new call of a client needs its answer in the simulation.
- Follow-up: record further agents when their way through Studio changes.
