# Releasing

COVA is not published anywhere – **the repository is the release**. A version is a commit
`chore(release): vX.Y.Z` with a Git tag `vX.Y.Z`. `@comdirect-qa/cova-core`, `@comdirect-qa/cova-comdirect`,
`@comdirect-qa/cova-confluence`, `@comdirect-qa/cova-integrations`, `@comdirect-qa/cova-engine`, `@comdirect-qa/cova-server` and `@comdirect-qa/cova-cli` always share one version. The projects (`projects/*`) and the docs are not versioned: they use
the framework straight from the workspace.

Versions and the [changelog](../changelog) are generated from the commit messages. Nobody writes a version number or
a changelog entry by hand.

## 1. Write conventional commits

Every commit message follows [Conventional Commits](https://www.conventionalcommits.org). The `commit-msg` hook rejects
anything else.

```
<type>(<scope>): <description>

feat(cli): show the run context in the banner
fix(core): redact tokens in URL parameters
feat(core)!: passwords must be secret(…)
docs: explain stage reports
```

Scopes are the package names: `core`, `comdirect`, `confluence`, `integrations`, `engine`, `server`, `cli`, `studio`; for projects their folder name, e.g. `protrader`.

| Type                                                        | Changelog section | Bump (only for commits in `packages/*`) |
| ----------------------------------------------------------- | ----------------- | --------------------------------------- |
| `feat`                                                      | Features          | minor                                   |
| `fix`                                                       | Bug fixes         | patch                                   |
| `perf`                                                      | Performance       | patch                                   |
| `revert`                                                    | Reverts           | patch                                   |
| `!` after the type, or a `BREAKING CHANGE: …` footer        | Breaking changes  | major (minor while on 0.x)              |
| `docs`, `test`, `refactor`, `chore`, `build`, `ci`, `style` | –                 | none                                    |

**Only the framework counts.** Commits that touch only `projects/*`, `docs/`, CI or tooling never make a release and
never appear in the changelog, whatever their type.

## 2. Make a release

On an up-to-date `main` with no uncommitted changes:

```sh
npm run release -- --dry-run   # shows the next version and its changelog entry, changes nothing
npm run release                # bumps the versions, writes CHANGELOG.md, commits and tags vX.Y.Z
git push --follow-tags
```

`npm run release` looks at the commits since the tag of the current version that touch `packages/*`. If none of them is
a `feat`, `fix`, `perf`, `revert` or breaking change, it says "Nothing to release" and changes nothing.
Otherwise it

1. picks the bump from the commits (the biggest wins),
2. writes the entry into `CHANGELOG.md`, grouped by section, each line with its commit,
3. sets the new version in the three packages and in every workspace that depends on them, and updates the lock file,
4. commits `chore(release): vX.Y.Z` and creates the annotated tag `vX.Y.Z`.

Nothing is uploaded; push the commit and the tag like any other change.

## Using a version

Everything lives in this repository: projects are folders in `projects/` and use the packages from the workspace.
To look at or check out a version, use its tag:

```sh
git tag --list "v*"
git checkout v0.3.0
```
