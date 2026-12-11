# @comdirect-qa/tyrell-cli

The `tyrell` command of Tyrell.

```sh
tyrell                                          # interactive menu: run, debug, record, reports, setup, create
tyrell run -p protrader --env int --tag @smoke  # run tests, then a summary of the results
tyrell debug spec/web/home.spec.ts:7            # headed browser + Playwright Inspector
tyrell ui --env int                             # Playwright UI mode
tyrell codegen /login --env int                 # record selectors on a stage
tyrell list --tests                             # projects, stages, browsers, tags, tests
tyrell doctor --setup                           # check machine, stages, secrets, placeholders
tyrell report                                   # open the Serenity/JS report
tyrell new spec web checkout                    # scaffold specs, stages, projects
tyrell completion powershell                    # tab completion
```

Run `tyrell --help` for all options. See the documentation in `docs/cli.md` for details.
