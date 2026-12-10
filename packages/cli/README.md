# @comdirect-qa/tyrell-cli

The `tyrell` command of Tyrell.

```sh
tyrell init <dir> --base-url <url> [--api-url <url>]       # new test project
tyrell new env <name> --base-url <url> [--with-db]         # new environment, registered and documented
tyrell new spec <web|api|hybrid|db|a11y> <name>            # new spec from a template
tyrell doctor [--env <names>]                              # validate environments, check secrets
tyrell run [--env <names>] [--browsers <list>] [--tag @smoke] [-- <playwright args>]
tyrell report [--playwright]                               # open the Serenity/JS or Playwright report
```

Run `tyrell --help` for all options. See the documentation in `docs/` for details.
