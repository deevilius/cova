# Releasing

Voight is versioned with [Changesets](https://github.com/changesets/changesets) and published to the private
**Nexus** npm repository. `@comdirect-qa/voight-core`, `@comdirect-qa/voight-comdirect` and
`@comdirect-qa/voight-cli` are released together and always share the same version (`fixed` group in
`.changeset/config.json`). Private workspaces (`projects/*`, `docs`) are not versioned.

## 1. Describe your change

Every pull request that changes `packages/*` needs a changeset:

```sh
npm run changeset
```

Pick the bump type and write one or two sentences for the changelog. This creates a Markdown file in `.changeset/`;
commit it with your change. The Jenkins build of a pull request fails without one. Changes without user impact can use
`npx changeset add --empty`.

| Bump    | When                                                                                         |
| ------- | -------------------------------------------------------------------------------------------- |
| `patch` | bug fixes, documentation in packages, internal changes                                       |
| `minor` | new features, new building blocks, new CLI commands – backwards compatible                   |
| `major` | breaking changes, e.g. renamed exports or changed environment schema (while on 0.x: `minor`) |

## 2. Release with Jenkins

Start the job of `Jenkinsfile.release` on `main`. Leave `DRY_RUN` checked first to see the pending changesets, then
run it again without. The job

1. collects all pending changesets: bumps the versions, updates the `CHANGELOG.md` files and the lock file, and
   commits **“chore: version packages”**,
2. builds the packages and publishes every version that is not yet in Nexus (`changeset publish`),
3. creates Git tags (`@comdirect-qa/voight-core@0.3.0`, …),
4. pushes the commit and the tags to Bitbucket.

The same locally (with publish rights in your `.npmrc`):

```sh
npm run version-packages   # step 1, then commit
npm run release            # steps 2 and 3
git push --follow-tags
```

## Using a release

Projects outside this repository install the packages from Nexus – with an `.npmrc` as in `.npmrc.example`:

```sh
npm install -D @comdirect-qa/voight-cli
npm install @comdirect-qa/voight-core @comdirect-qa/voight-comdirect
```
