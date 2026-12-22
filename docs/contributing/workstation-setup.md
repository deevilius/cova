# Workstation & Jenkins setup

COVA is developed on a private machine first and then moved to the work PC, from where it goes to Bitbucket.
This page is the checklist for that move and for setting up Jenkins.

## 1. Export the repository

On the current machine, commit everything, then:

```sh
npm run export-bundle
```

This writes `dist-transfer/cova-<date>-<commit>.bundle` – the complete history of `main` and all tags in a single
file – and a `.sha256` checksum next to it. The script stops if `main` is behind `origin/main`
(`git fetch origin main:main`) and lists local branches whose commits would be left out: merge them first, or add
them with `npm run export-bundle -- --branches main,feature/x` (`--all` for every local branch). Copy both to the work PC using a channel approved for this.
The bundle contains no secrets: `.env*` files and `.npmrc` are git-ignored.

## 2. Import on the work PC

```sh
# check the checksum (PowerShell: Get-FileHash cova-….bundle -Algorithm SHA256)
sha256sum -c cova-….bundle.sha256

# name the branch: without it, a Git whose default branch is "master" leaves the folder empty
git clone --branch main cova-….bundle cova
cd cova
git remote set-url origin <bitbucket url of the new repository>
git push -u origin --all
git push origin --tags
```

## 3. Node.js, npm and network

1. Install **Node.js 24** (see `.nvmrc`).
2. Copy `.npmrc.example` to `.npmrc` (or your user `.npmrc`) and fill in the Nexus URLs:
   - `registry=` – the Nexus **npm group** (proxy of the public npm registry),
   - the auth tokens (`npm login --registry=<url>` or `NEXUS_TOKEN`).
3. Corporate TLS inspection: set `NODE_EXTRA_CA_CERTS` to the internal root CA (`.pem`), and `cafile=` in `.npmrc`.
4. Proxy, if required: `HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`.
5. Install and download the browsers:

   ```sh
   npm ci        # the lock file's registry.npmjs.org URLs are redirected to the configured registry
   # browsers through the Nexus raw proxy of https://playwright.azureedge.net, if direct access is blocked
   PLAYWRIGHT_DOWNLOAD_HOST=<nexus raw proxy url> npx playwright install chromium firefox webkit
   ```

6. Check everything:

   ```sh
   npm run build && npm run test:unit
   npx cova doctor --setup --dir projects/protrader
   ```

   Then start `npx cova app`, enter address and token of every system under **Connections**, and tick off what COVA
   assumes about them:

   ```sh
   npx cova doctor --work
   ```

7. Git hooks: `npm ci` / `npm install` activates them through Husky (`git config core.hooksPath` shows
   `.husky/_`). Git GUI clients (Sourcetree, IDEs) run the hooks too – Node.js and `npx` must be on their `PATH`.
   `CONTRIBUTING.md` in the repository root ("Git hooks") explains what they check.

## 4. Replace the placeholders

Search for `placeholder.invalid` and `TODO(work PC)`:

- your numbers and the addresses: enter your team and developer number and the pattern of each system in Studio under **Connections › Test environments**, never in the
  repository ([comdirect](../guide/comdirect#addresses); `cova doctor` fails until done),
- `CookieConsent.selector` in `packages/comdirect`, `LoginPage` of Protrader and the other selectors,
- the health endpoint of the API in `projects/comdirect-api/spec/api/health.spec.ts`,
- the test data procedures in `comdirectCustomerProcedures` (`packages/comdirect/src/customers/procedures.ts`):
  names, parameters and result columns for searching, creating and – if available – reserving customers; then add
  the database `testdata` in `settings` of `comdirectEnvironments`.

Create one `.env.<environment>` file per environment you use, e.g. `.env.test21`, with the credentials of **test** customers (see `.env.example` of each project); they are
git-ignored.

## Jenkins

### Plugins

Pipeline, Bitbucket Branch Source, NodeJS, Config File Provider, Credentials Binding, SSH Agent, JUnit,
HTML Publisher, Copy Artifact, Timestamper, Coverage.

_Coverage_ shows the unit test coverage of the framework packages (`recordCoverage` in the `Verify` stage, Cobertura
files from `npm run test:coverage`) with its trend and a view per file.

_Copy Artifact_ carries the Serenity/JS report history from build to build. The `Jenkinsfile` allows the branch jobs of
the multibranch project to copy from each other (`copyArtifactPermission`), so pull requests can start from the
history of `main` – no other job can copy its artifacts.

### Global configuration

| What                    | Value                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------- |
| NodeJS tool             | installation named `node-24` (Node.js 24)                                           |
| Global variable         | `PLAYWRIGHT_DOWNLOAD_HOST` = Nexus raw proxy for Playwright browsers (optional)     |
| Agents                  | Linux, label `linux`; once per agent: `sudo npx playwright install-deps`            |
| Content Security Policy | allow scripts for published HTML reports, see [CI](../guide/ci#reports-and-history) |

### Config files (Config File Provider)

| File id      | Type       | Content                                 |
| ------------ | ---------- | --------------------------------------- |
| `cova-npmrc` | npm config | `registry=` Nexus npm group, read token |

### Credentials

| Id                   | Type                        | Used for                                                                    |
| -------------------- | --------------------------- | --------------------------------------------------------------------------- |
| `cova-addresses-env` | Secret file (`.env` format) | address patterns of the systems ([variables](../guide/comdirect#addresses)) |
| `cova-test00-env`    | Secret file                 | test customer credentials of `test00`, needed for the nightly regression    |
| `cova-test19-env`    | Secret file                 | … of `test19`                                                               |
| `cova-<name>-env`    | Secret file                 | … of every other environment a team runs in Jenkins, e.g. `cova-test21-env` |

### Job

**Multibranch pipeline** `cova` – Bitbucket source, script path `Jenkinsfile`, webhook from Bitbucket for pushes and
pull requests. There is no release job: versions are made locally with `npm run release`, see
[Releasing](./releasing).
