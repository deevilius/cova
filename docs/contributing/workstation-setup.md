# Workstation & Jenkins setup

Voight is developed on a private machine first and then moved to the work PC, from where it goes to Bitbucket.
This page is the checklist for that move and for setting up Jenkins.

## 1. Export the repository

On the current machine, commit everything, then:

```sh
npm run export-bundle
```

This writes `dist-transfer/voight-<date>-<commit>.bundle` – the complete history with all branches and tags in a
single file – and a `.sha256` checksum next to it. Copy both to the work PC using a channel approved for this.
The bundle contains no secrets: `.env*` files and `.npmrc` are git-ignored.

## 2. Import on the work PC

```sh
# check the checksum (PowerShell: Get-FileHash voight-….bundle -Algorithm SHA256)
sha256sum -c voight-….bundle.sha256

git clone voight-….bundle voight
cd voight
git remote set-url origin <bitbucket url of the new repository>
git push -u origin --all
git push origin --tags
```

## 3. Node.js, npm and network

1. Install **Node.js 24** (see `.nvmrc`).
2. Copy `.npmrc.example` to `.npmrc` (or your user `.npmrc`) and fill in the Nexus URLs:
   - `registry=` – the Nexus **npm group** (proxy of the public npm registry plus the hosted repository),
   - `@comdirect-qa:registry=` – the Nexus **npm hosted** repository of the framework packages,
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
   npx voight doctor --setup --dir projects/protrader
   ```

7. Git hooks: `npm ci` / `npm install` activates them through Husky (`git config core.hooksPath` shows
   `.husky/_`). Git GUI clients (Sourcetree, IDEs) run the hooks too – Node.js and `npx` must be on their `PATH`.
   `CONTRIBUTING.md` in the repository root ("Git hooks") explains what they check.

## 4. Replace the placeholders

Search for `placeholder.invalid` and `TODO(work PC)`:

- `projects/*/environments/*.ts` – the real addresses of the stages (`voight doctor` fails until done),
- `CookieConsent.selector` in `packages/comdirect`, `LoginPage` of Protrader and the other selectors,
- the health endpoint of the API in `projects/comdirect-api/spec/api/health.spec.ts`.

Create `.env.<stage>` files with the credentials of **test** customers (see `.env.example` of each project); they are
git-ignored.

## Jenkins

### Plugins

Pipeline, Bitbucket Branch Source, NodeJS, Config File Provider, Credentials Binding, SSH Agent, JUnit,
HTML Publisher, Copy Artifact, Timestamper.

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

| File id                | Type       | Content                                                                   |
| ---------------------- | ---------- | ------------------------------------------------------------------------- |
| `voight-npmrc`         | npm config | `registry=` Nexus npm group, `@comdirect-qa:registry=` hosted, read token |
| `voight-npmrc-publish` | npm config | as above, with a token allowed to publish to the hosted repository        |

### Credentials

| Id                | Type                        | Used for                                           |
| ----------------- | --------------------------- | -------------------------------------------------- |
| `voight-dev-env`  | Secret file (`.env` format) | test customer credentials of stage `dev`           |
| `voight-int-env`  | Secret file                 | … stage `int`                                      |
| `voight-abn-env`  | Secret file                 | … stage `abn`                                      |
| `voight-prod-env` | Secret file                 | … stage `prod` (test customers in production only) |
| `bitbucket-ssh`   | SSH username with key       | release job: push of the version commit and tags   |

### Jobs

1. **Multibranch pipeline** `voight` – Bitbucket source, script path `Jenkinsfile`, webhook from Bitbucket for
   pushes and pull requests.
2. **Pipeline** `voight-release` – branch `main`, script path `Jenkinsfile.release`, started manually.
