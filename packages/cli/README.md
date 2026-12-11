# @comdirect-qa/voight-cli

The `voight` command of Voight.

```sh
voight                                          # interactive menu: run, debug, record, reports, setup, create
voight run -p protrader --env int --tag @smoke  # run tests, then a summary of the results
voight debug spec/web/home.spec.ts:7            # headed browser + Playwright Inspector
voight ui --env int                             # Playwright UI mode
voight codegen /login --env int                 # record selectors on a stage
voight list --tests                             # projects, stages, browsers, tags, tests
voight doctor --setup                           # check machine, stages, secrets, placeholders
voight report                                   # open the Serenity/JS report
voight new spec web checkout                    # scaffold specs, stages, projects
voight completion powershell                    # tab completion
```

Run `voight --help` for all options. See the documentation in `docs/cli.md` for details.
