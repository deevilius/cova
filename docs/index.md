---
layout: home
title: COVA – Comdirect Validation Engine

hero:
  name: COVA
  text: Comdirect Validation Engine
  tagline: COVA online. What shall we validate?
  actions:
    - theme: brand
      text: ▶ Quick start – 5 minutes
      link: /guide/quick-start
    - theme: alt
      text: $ cova --help
      link: /cli
    - theme: alt
      text: API reference
      link: /api/

features:
  - icon: ◆
    title: One actor, every layer
    details: Click through the UI, verify through the API and check the Oracle database in a single, readable scenario.
  - icon: ⇄
    title: N stages
    details: Typed, validated environment definitions. Secrets come from CI or git-ignored .env files, never from the repository. In production only @prod-safe tests run, never @destructive ones, and databases are read-only.
  - icon: ▦
    title: Stage × browser matrix
    details: Every environment runs as its own Playwright project – staging-chromium, prod-api – selectable with one option.
  - icon: ✔
    title: Accessibility built in
    details: WCAG checks with axe-core as Screenplay building blocks, with per-environment defaults and baselines of known issues.
  - icon: ◐
    title: Mission reports
    details: Self-contained Serenity/JS HTML report with history and trends per project and stage – no Java required – plus Playwright traces and JUnit. Passwords, PINs, TANs, tokens and cookies are redacted.
  - icon: ›_
    title: cova CLI + agents
    details: Scaffold projects, run a systems check with doctor, run tests the same way on every shell – and hand over to the Copilot agents with cova ai plan, write, heal and review.
---
