# Tyrell – Testautomation-Framework

Modernes, wiederverwendbares Testautomation-Framework für **beliebige Webanwendungen und ihre APIs** auf Basis von
[Serenity/JS](https://serenity-js.org) (Screenplay Pattern) und [Playwright Test](https://playwright.dev).

- **Web, API, Oracle-DB und Hybrid** in einem Actor: UI-Aktion → API-Prüfung → DB-Verifikation
- **N Testumgebungen**: typisiert, schema-validiert, Secrets nur über Umgebungsvariablen
- **Matrix Umgebung × Browser** als Playwright-Projekte (`staging-chromium`, `prod-api`, …)
- **Barrierefreiheit**: WCAG-Prüfungen mit axe-core als Screenplay-Bausteine, Vorgaben pro Umgebung
- **Eigene CLI** `tyrell`: Projekte, Umgebungen und Specs anlegen, Setup prüfen, Tests starten
- **Living Documentation**: Serenity/JS-HTML-Report (ohne Java, mit Trends), Playwright-HTML-Report, JUnit, Traces, Videos, Screenshots

## Struktur

```
packages/core/        @tyrell/core – das Framework (zielunabhängig)
  src/config/         Environment-Schema (Zod), defineEnvironment, secret(), TEST_ENV-Auswahl
  src/playwright/     defineTyrellConfig (Projekt-Matrix, Reporter), Fixtures (test/it/describe)
  src/screenplay/     UseEnvironment, Web-Tasks, API-Auth, Hybrid, Oracle-DB, Accessibility
  src/data/           Testdaten (faker, Builder), automatisches Aufräumen
  test/               Unit-Tests (vitest)
packages/cli/         @tyrell/cli – Kommandozeile `tyrell` (init, new, doctor, run, report)
projects/example/     Beispielprojekt – Vorlage für eigene Zielanwendungen
  environments/       local.ts, staging.ts, prod.ts
  src/screenplay/     zielspezifische Page Elements, Tasks, Questions
  spec/web|api|hybrid|db
```

## Schnellstart

```powershell
npm install
npx playwright install chromium
npm test
```

`npm test` baut `@tyrell/core` und führt das Beispielprojekt gegen die Default-Umgebung (die erste in
`environments/index.ts`) aus. Reports liegen anschließend unter `projects/example/target/`.

## Umgebungen

Eine Umgebung ist reine Konfiguration – Tests enthalten nie `if (env === 'prod')`:

```ts
// projects/example/environments/staging.ts
export default defineEnvironment({
  name: 'staging',
  baseUrl: 'https://staging.example.com/',
  apiUrl: 'https://api.staging.example.com/',
  credentials: { admin: { username: 'admin', password: secret('STAGING_ADMIN_PASSWORD') } },
  databases: {
    main: {
      connectString: secret('STAGING_DB_CONNECT_STRING'),
      user: 'app',
      password: secret('STAGING_DB_PASSWORD'),
    },
  },
  excludeTags: ['@destructive'],
  features: { newCheckout: true },
  timeouts: { test: 90_000, expect: 10_000 },
});
```

- Tippfehler und ungültige Werte schlagen sofort beim Laden der Config mit lesbarer Meldung fehl.
- `secret('NAME')` wird erst bei Verwendung aus `process.env` gelesen. Lokal: git-ignorierte Datei
  `.env.<umgebung>` (Vorlage: `projects/example/.env.example`), in CI: Secrets des CI-Systems.
- `excludeTags` blendet getaggte Tests in dieser Umgebung aus (z. B. keine `@destructive`-Tests in prod).

Auswahl beim Start (funktioniert in PowerShell, bash und CI gleich):

```powershell
npx tyrell run --env staging
```

```powershell
npx tyrell run --env all --browsers chromium,firefox,webkit
```

```powershell
npx tyrell run --tag @smoke
```

Ohne CLI geht es auch direkt über die Variablen `TEST_ENV` und `TEST_BROWSERS` und `npx playwright test`.

Specs unter `spec/web` und `spec/hybrid` laufen pro Browser, `spec/api` und `spec/db` einmal pro Umgebung
im Projekt `<umgebung>-api`.

## Tests schreiben

```ts
import { Ensure, equals } from '@serenity-js/assertions';
import { describe, it, ExecuteQuery, QueryResult } from '@tyrell/core';

describe('Checkout', () => {
  it('stores the order', { tag: ['@regression'] }, async ({ actor, env }) => {
    await actor.attemptsTo(
      PlaceOrder(order), // UI (Task aus dem Zielprojekt)
      ExecuteQuery.of('SELECT status FROM orders WHERE ref = :ref', { ref: order.ref }),
      Ensure.that(QueryResult.valueOf('STATUS'), equals('NEW')),
    );
  });
});
```

Jeder Actor kann out of the box:

| Ability                      | Wofür                                                                                                                  |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `BrowseTheWebWithPlaywright` | Web-UI (Serenity/JS Web)                                                                                               |
| `CallAnApi`                  | REST gegen `apiUrl` der Umgebung, inkl. `Authenticate.withBearerToken / withBasicAuthAs / withOAuth2ClientCredentials` |
| `UseEnvironment`             | `Environment.url()`, `.username(role)`, `.password(role)`, `.feature(flag)`, `.variable(name)`                         |
| `QueryOracleDatabase`        | Oracle-Abfragen, siehe unten                                                                                           |
| `ManageCleanup`              | `CleanUp.afterwards(...)` – läuft am Testende, auch bei Fehlschlag                                                     |
| `TakeNotes`                  | Werte zwischen Schritten merken (`notes()`)                                                                            |

Weitere Bausteine: `NavigateTo.path()`, `LogIn.as(role).using(form)`, `DismissIfPresent.the(banner)`,
`WaitForNetworkIdle.now()`, `SetLocalStorageItem`, `AddCookie`, `matchesSchema(zodSchema)`,
`Builder<T>`, `testData` (faker, reproduzierbar über `TYRELL_SEED`), `uniqueId()`.

## Oracle-DB

```ts
await actor.attemptsTo(
  InTransaction.perform(
    // Rollback am Ende → keine Testdaten-Reste
    ExecuteStatement.of('INSERT INTO orders (reference) VALUES (:ref)', { ref }),
    ExecuteQuery.of('SELECT COUNT(*) AS CNT FROM orders WHERE reference = :ref', { ref }),
    Ensure.that(QueryResult.valueOf('CNT'), equals(1)),
  ),
  ExecuteQuery.of('SELECT * FROM report_view').on('reporting'), // weitere Datenbank per Alias
);
```

- node-oracledb im **Thin Mode** – kein Oracle Instant Client nötig.
- Ein Connection-Pool pro Datenbank und Playwright-Worker, lazy geöffnet.
- `readOnly: true` erlaubt nur `SELECT`/`WITH` und verbietet Commits (z. B. für prod).
- Bind-Variablen statt String-Konkatenation; SQL, Binds (sensible maskiert) und Ergebnis landen im Report.
- `databaseUnavailable(env)` für `test.skip(...)`, wenn eine Umgebung keine DB hat.

Lokale Datenbank (Docker):

```powershell
npm run db:up -w @tyrell/example
```

Danach `LOCAL_DB_PASSWORD=tyrell` in `projects/example/.env.local` eintragen und `npx tyrell run -- spec/db` ausführen.

## Barrierefreiheit

Prüfungen mit [axe-core](https://github.com/dequelabs/axe-core), als Screenplay-Bausteine:

```ts
await actor.attemptsTo(
  EnsureAccessible.page(), // ganze Seite, Vorgaben der Umgebung
  EnsureAccessible.page({ standard: 'wcag22aa', minImpact: 'serious' }),
  EnsureAccessible.within('main form', { disableRules: ['color-contrast'] }), // nur ein Bereich
  Ensure.that(Accessibility.violatedRules(), equals(['color-contrast'])), // Baseline bekannter Probleme
);
```

- Standards: `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` (Default), `wcag22aa`, `best-practice`.
- `minImpact` (`minor` … `critical`) filtert nach Schwere, `exclude` blendet Bereiche aus (z. B. Fremd-Widgets),
  `disableRules` überspringt Regeln (z. B. bekannte, getrackte Probleme).
- Vorgaben pro Umgebung im Abschnitt `accessibility` von `defineEnvironment`; Angaben im Test ergänzen sie.
- Fehlschläge nennen Regel, Schwere, Doku-Link und betroffene Elemente; jeder Scan hängt als JSON im Report.
- Tests mit `@a11y` taggen und separat starten: `npx tyrell run --tag @a11y`.

## CLI

`@tyrell/cli` stellt den Befehl `tyrell` bereit (`npx tyrell --help`):

| Befehl                                                                           | Wirkung                                                                                     |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `tyrell init <dir> --base-url <url> [--api-url <url>]`                           | neues Testprojekt für eine Zielanwendung                                                    |
| `tyrell new env <name> --base-url <url> [--with-db]`                             | Umgebung anlegen, in `environments/index.ts` registrieren, Secrets in `.env.example`        |
| `tyrell new spec <web\|api\|hybrid\|db\|a11y> <name>`                            | Spec aus Vorlage                                                                            |
| `tyrell doctor [--env <namen>]`                                                  | Umgebungen validieren, fehlende Secrets und Node-Version prüfen (Exit-Code 1 bei Problemen) |
| `tyrell run [--env] [--browsers] [--tag] [--exclude-tag] [-- <playwright-args>]` | Tests starten                                                                               |
| `tyrell report [--playwright]`                                                   | Serenity/JS- bzw. Playwright-Report öffnen                                                  |

## Neue Zielanwendung onboarden

1. `npx tyrell init projects/<ziel> --base-url <url> --api-url <url>`, danach `npm install` im Repo-Root.
2. Weitere Umgebungen mit `npx tyrell new env <name> --base-url <url>` anlegen.
3. Zielspezifische Page Elements, Tasks und Questions unter `src/screenplay/` anlegen (Vorlage: `projects/example`).
4. Specs mit `npx tyrell new spec <art> <name>` anlegen, mit `@smoke`/`@regression`/`@destructive`/`@a11y` taggen.
5. Secrets als CI-Secrets hinterlegen; `npx tyrell doctor --env <name>` zeigt, was fehlt.

## Reports

| Report                                  | Ort                                                              |
| --------------------------------------- | ---------------------------------------------------------------- |
| Serenity/JS HTML (Living Documentation) | `target/serenity-report` – `npx tyrell report` (kein Java nötig) |
| Playwright HTML (Traces, Videos)        | `target/playwright-report` – `npx tyrell report --playwright`    |
| JUnit                                   | `target/junit/results.xml`                                       |

Der Serenity/JS-Report ([`@serenity-js/html-reporter`](https://serenity-js.org/handbook/reporting/html-reporter/))
ist eine eigenständige `index.html` mit Activity-Trees, Screenshots, HTTP-Requests und SQL-Statements. Er hält die
Historie der letzten Läufe (`report.maxHistory` in `defineTyrellConfig`, im Beispiel 30) für Trends und
Flaky-Erkennung: `target/serenity-report` daher nicht löschen bzw. in CI zwischen den Läufen cachen.

## Roadmap (Featurevorschläge)

**Umgesetzt (MVP):** N Umgebungen mit Schema-Validierung und Secrets · Umgebung×Browser-Matrix inkl. Mobile ·
Web/API/Oracle/Hybrid in einem Actor · Serenity/JS-HTML-Report mit Historie und Trends, Playwright-HTML- und JUnit-Reports · Tag-basiertes Ausschließen pro
Umgebung · CI-Workflow mit Sharding und Oracle-Service-Container · Barrierefreiheits-Checks (axe-core) ·
CLI `tyrell` (init, new env/spec, doctor, run, report).

**Nächste Ausbaustufe**

- Contract-Tests gegen OpenAPI-Specs, generierte typisierte API-Clients
- Visual Regression (`toHaveScreenshot`) mit Baselines pro Umgebung/Browser
- Network-Mocking und HAR-Replay für isolierte UI-Tests
- Testdaten-Seeding per API/DB mit deklarativen Fixtures
- Auth-State-Caching (`storageState` pro Umgebung und Rolle)
- Flaky-Test-Erkennung mit Quarantäne-Tag und Trend-Report
- Performance-Budgets: Web Vitals und API-Antwortzeiten je Umgebung
- Benachrichtigungen (Slack/Teams) mit Report-Link
- Weitere DB-Abilities (PostgreSQL, MSSQL) über ein gemeinsames `QueryDatabase`-Interface

**Zukunftsweisend**

- CLI-Ausbau: interaktiver Modus, `tyrell new page` (Page Elements per Recorder), `tyrell upgrade`
- KI-Unterstützung: Locator-Self-Healing-Vorschläge, Testfälle aus OpenAPI/User Stories, Trace-Analyse
- Multi-Rollen-Szenarien (Admin + Kunde parallel, Multi-Tab/-Context)
- Synthetic Monitoring: Smoke-Tests zeitgesteuert gegen prod mit Alerting
- Umschaltbare Cloud-Grids (BrowserStack, LambdaTest, Playwright Service) per Umgebungs-Config
- Dashboard mit Ergebnis-Historie pro Umgebung
