# @comdirect-qa/cova-cli

The `cova` command of COVA.

```sh
cova                                          # terminal app: run, debug, record, results, setup, create, AI
cova run -p protrader --stage test --tag @smoke  # run tests, then a summary of the results
cova debug spec/web/home.spec.ts:7            # headed browser + Playwright Inspector
cova ui --stage test                             # Playwright UI mode
cova record /login --stage test                 # record selectors on a stage
cova list --tests                             # projects, stages, browsers, tags, tests
cova doctor --setup                           # check machine, stages, secrets, placeholders
cova report                                   # open the Serenity/JS report
cova new spec web checkout                    # scaffold specs, stages, projects
cova completion powershell                    # tab completion
```

Run `cova --help` for all options. See the documentation in `docs/cli.md` for details.
