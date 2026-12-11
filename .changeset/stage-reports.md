---
'@comdirect-qa/voight-core': minor
'@comdirect-qa/voight-cli': minor
---

Reports and history per stage: every run writes to `target/<stage>/` (Serenity/JS report, Playwright report, JUnit,
`results.json`), so `int` and `abn` never share a history. The Serenity/JS report keeps the last 30 runs by default
(`report.maxHistory`). `voight run --env int,abn` runs each stage on its own with its own result box,
`voight report --env <stage>` opens the report of a stage, and `voight report --collect <dir>` writes all projects and
stages into one folder with an overview page (published on Jenkins as "Voight Reports").
