# Releasing

Tyrell is versioned with [Changesets](https://github.com/changesets/changesets). `@tyrell/core` and `@tyrell/cli`
are released together and always share the same version (`fixed` group in `.changeset/config.json`) – the CLI
scaffolds projects depending on the core version it belongs to. Private workspaces (`projects/*`, `docs`) are not
versioned.

## 1. Describe your change

Every pull request that changes `packages/*` needs a changeset:

```sh
npm run changeset
```

Pick the bump type and write one or two sentences for the changelog. This creates a Markdown file in `.changeset/`;
commit it with your change. A CI check fails pull requests without one. Changes without user impact can use
`npx changeset add --empty`.

| Bump    | When                                                                                         |
| ------- | -------------------------------------------------------------------------------------------- |
| `patch` | bug fixes, documentation in packages, internal changes                                       |
| `minor` | new features, new building blocks, new CLI commands – backwards compatible                   |
| `major` | breaking changes, e.g. renamed exports or changed environment schema (while on 0.x: `minor`) |

## 2. Version packages

On every push to `main`, the `release` workflow collects pending changesets into a pull request
**“chore: version packages”**. It bumps the versions, updates `CHANGELOG.md` of each package and the lock file.
Review the changelog there.

Locally, the same is `npm run version-packages`.

## 3. Release

Merging the version PR triggers the workflow again, now without pending changesets. It

1. builds the packages,
2. creates Git tags (`@tyrell/core@0.2.0`, `@tyrell/cli@0.2.0`),
3. creates a GitHub Release per package with the changelog,
4. attaches the package tarballs (`npm pack`) to the releases.

Until a registry is available, install a release directly from its tarball:

```sh
npm install https://github.com/<owner>/tyrell/releases/download/%40tyrell%2Fcore%400.2.0/tyrell-core-0.2.0.tgz
```

## Publishing to Nexus

Publishing to a private Nexus npm repository is prepared but disabled. To enable it:

1. Create the repository variable `NEXUS_REGISTRY_URL`, e.g. `https://nexus.example.com/repository/npm-private/`.
2. Create the secret `NEXUS_TOKEN` with publish rights.

From then on, the `publish-nexus` job of the release workflow publishes every released package. Consumers configure
the registry with an `.npmrc` – see `.npmrc.example`.

## Changelog with links

Once the repository is on GitHub, switch to changelogs with links to pull requests and authors:

```json
// .changeset/config.json
"changelog": ["@changesets/changelog-github", { "repo": "<owner>/tyrell" }]
```

and add `@changesets/changelog-github` to the root `devDependencies`.
