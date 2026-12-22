import path from 'node:path';

import {
  defineConfig,
  devices,
  type PlaywrightTestConfig,
  type Project,
  type ReporterDescription,
} from '@playwright/test';
import type { SerenityFixtures, SerenityWorkerFixtures } from '@serenity-js/playwright-test';
import { config as loadDotenv } from 'dotenv';

import { isRunningOnCI } from '../config/ci';
import { DEFAULT_TRACE, isProtected, OUTPUT_DIR, stageOutput } from '../config/output';
import { COVA_QUARANTINE, isQuarantined, quarantinePattern, readQuarantine } from '../config/quarantine';
import type { EnvironmentDefinition } from '../config/schema';
import { listPlaintextValues, listSecrets } from '../config/secrets';
import { selectEnvironments } from '../config/selectEnvironments';
import { COVA_EVENTS } from '../reporting/CovaEventReporter';
import type { CovaWorkerOptions } from './fixtures';

export const browserDevices = {
  chromium: devices['Desktop Chrome'],
  firefox: devices['Desktop Firefox'],
  webkit: devices['Desktop Safari'],
  'mobile-chrome': devices['Pixel 7'],
  'mobile-safari': devices['iPhone 15'],
} as const;

export type BrowserName = keyof typeof browserDevices;

type CovaUse = PlaywrightTestConfig<
  Partial<SerenityFixtures> & Partial<CovaWorkerOptions>,
  Partial<SerenityWorkerFixtures>
>['use'];

export interface CovaConfigOptions {
  /** All environments of the project. Which ones run is controlled via `TEST_ENV` (default: the first one). */
  environments: EnvironmentDefinition[];
  /** Browsers for web and hybrid tests. Override via `TEST_BROWSERS=chromium,firefox`. Default: chromium. */
  browsers?: BrowserName[];
  /** Directory with specs. Default: `./spec`. */
  testDir?: string;
  /** Specs that need a browser. Default: `web/**` and `hybrid/**`. */
  browserTestMatch?: string[];
  /** Specs that don't interact with a UI (API, DB). Run once per environment in the `<env>-api` project. */
  apiTestMatch?: string[];
  /** Directory of the project, used to locate `.env` files. Default: `process.cwd()`. */
  rootDir?: string;
  /**
   * Output directory for reports and artifacts. Default: `target`. Every stage gets its own folder in it
   * (`target/int/serenity-report`, …), so reports and history of different stages never mix.
   */
  outputDir?: string;
  /** Serenity/JS HTML report settings. */
  report?: {
    /** Title in the report header. Default: name of the closest package.json. */
    title?: string;
    /** Number of test runs kept per stage for history and trend analysis. Default: 30. */
    maxHistory?: number;
    /**
     * Additional key patterns to redact in report artifacts. Passwords, PINs, TANs, tokens, authorization
     * headers, cookies and the values of all secrets of the selected environments are always redacted.
     */
    redactKeys?: Array<RegExp | string>;
  };
  /** Additional `use` options applied to all projects. */
  use?: CovaUse;
  /** Additional Playwright config, merged last. */
  playwright?: Omit<PlaywrightTestConfig, 'projects' | 'use'>;
}

/**
 * Creates a Playwright Test configuration with one project per environment × browser
 * (`staging-chromium`, `staging-firefox`, …) plus one browser-less `<env>-api` project per environment.
 *
 * Environment selection: `TEST_ENV=staging`, `TEST_ENV=staging,prod`, `TEST_ENV=all`.
 */
export function defineCovaConfig(options: CovaConfigOptions): PlaywrightTestConfig {
  const rootDir = options.rootDir ?? process.cwd();
  const isCI = isRunningOnCI();

  const environments = selectEnvironments(options.environments, process.env.TEST_ENV);
  const output = stageOutput(
    path.resolve(rootDir, options.outputDir ?? OUTPUT_DIR),
    environments.map((environment) => environment.name),
  );
  loadDotenvFiles(rootDir, environments);

  const browsers = selectBrowsers(options.browsers ?? ['chromium'], process.env.TEST_BROWSERS);
  const browserTestMatch = options.browserTestMatch ?? ['web/**/*.spec.ts', 'hybrid/**/*.spec.ts'];
  const apiTestMatch = options.apiTestMatch ?? ['api/**/*.spec.ts', 'db/**/*.spec.ts'];

  // unstable tests stay out of the run until their quarantine ends (qa/quarantine.json)
  const quarantine =
    process.env[COVA_QUARANTINE] === 'off'
      ? undefined
      : quarantinePattern(readQuarantine(rootDir).filter((entry) => isQuarantined(entry)));

  const projects: Project[] = environments.flatMap((environment) => {
    const common = projectSettings(environment, isCI, quarantine);

    return [
      ...browsers.map((browser) => ({
        ...common,
        name: `${environment.name}-${browser}`,
        testMatch: browserTestMatch,
        use: {
          ...browserDevices[browser],
          ...common.use,
          baseURL: environment.baseUrl,
        },
      })),
      {
        ...common,
        name: `${environment.name}-api`,
        testMatch: apiTestMatch,
        use: {
          ...browserDevices.chromium,
          ...common.use,
          baseURL: environment.apiUrl ?? environment.baseUrl,
        },
      },
    ];
  });

  // only the NAMES of variables: the reporter options end up in files such as results.json, so the values are looked
  // up by the reporters themselves
  const redact = {
    keys: options.report?.redactKeys ?? [],
    variables: [...secretVariables(environments), ...plaintextVariables(environments)],
  };

  const reporter: ReporterDescription[] = [
    [isCI ? 'dot' : 'list'],
    ['html', { open: 'never', outputFolder: output.playwrightReport }],
    ['junit', { outputFile: output.junit }],
    // machine-readable results, e.g. for the summary of `cova run`
    ['json', { outputFile: output.results }],
    [
      '@serenity-js/playwright-test',
      {
        // Serenity/JS HTML report: self-contained, no Java required, keeps history and trends across runs
        crew: [
          // …with sensitive data (passwords, PINs, TANs, tokens, cookies, secrets) redacted
          [
            `${ownPackageName}:RedactingHtmlReporter`,
            {
              htmlReporter: {
                outputDirectory: output.serenityReport,
                specDirectory: path.resolve(rootDir, options.testDir ?? 'spec'),
                ...(options.report?.title ? { title: options.report.title } : {}),
                maxHistory: options.report?.maxHistory ?? DEFAULT_MAX_HISTORY,
              },
              redact,
            },
          ],
        ],
      },
    ],
  ];

  // same extension as this file: .js when built, .ts when run from source (unit tests)
  const ownReporter = (name: string) =>
    path.join(__dirname, '..', 'reporting', `${name}${path.extname(__filename)}`);

  // live progress for the dashboard of `cova run`, only when it asks for it and listens on an IPC channel
  if (process.env[COVA_EVENTS] === 'ipc' && typeof process.send === 'function') {
    reporter.push([ownReporter('CovaEventReporter'), { redact }]);
  }
  // last: takes secrets out of the results before the files above are written at the end of the run
  reporter.push([ownReporter('ResultRedactor'), { redact, resultsFile: output.results }]);

  return defineConfig({
    testDir: path.resolve(rootDir, options.testDir ?? 'spec'),
    outputDir: output.testResults,
    fullyParallel: true,
    forbidOnly: isCI,
    workers: isCI ? 4 : undefined,
    reporter,
    ...options.playwright,
    use: {
      trace: DEFAULT_TRACE,
      screenshot: 'only-on-failure',
      video: 'retain-on-failure',
      crew: [['@serenity-js/web:Photographer', { strategy: 'TakePhotosOfFailures' }]],
      ...options.use,
    } as PlaywrightTestConfig['use'],
    projects,
  });
}

/** Test runs kept per stage in the Serenity/JS report, unless `report.maxHistory` says otherwise. */
export const DEFAULT_MAX_HISTORY = 30;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ownPackageName: string = require('../../package.json').name;

/** Names of the variables holding the secrets of the given environments – their values must never appear in reports. */
function secretVariables(environments: EnvironmentDefinition[]): string[] {
  return [
    ...new Set(
      environments.flatMap((environment) => listSecrets(environment).map((secret) => secret.variable)),
    ),
  ];
}

/**
 * Plaintext passwords of the given environments. Public by definition, but still kept out of reports: they are passed on
 * as variables of this process, whose names go into the options of the reporters.
 */
function plaintextVariables(environments: EnvironmentDefinition[]): string[] {
  const values = environments.flatMap((environment) =>
    listPlaintextValues(environment).map((usage) => usage.value),
  );
  return [...new Set(values)].map((value, index) => {
    const name = `COVA_PLAINTEXT_${index + 1}`;
    process.env[name] = value;
    return name;
  });
}

function projectSettings(environment: EnvironmentDefinition, isCI: boolean, quarantine?: RegExp) {
  const { timeouts } = environment;
  const excluded = [
    ...(environment.excludeTags.length > 0 ? [tagsPattern(environment.excludeTags)] : []),
    ...(quarantine ? [quarantine] : []),
  ];

  return {
    timeout: timeouts.test,
    retries: environment.retries ?? (isCI ? 2 : 0),
    expect: timeouts.expect ? { timeout: timeouts.expect } : undefined,
    grep: environment.onlyTags.length > 0 ? tagsPattern(environment.onlyTags) : undefined,
    grepInvert: excluded.length > 1 ? excluded : excluded[0],
    metadata: { environment: environment.name },
    use: {
      environment,
      actionTimeout: timeouts.action,
      navigationTimeout: timeouts.navigation,
      // a trace or video shows typed passwords and customer data: none from shared stages and production
      ...(isProtected(environment) ? { trace: 'off', video: 'off' } : {}),
      ...(timeouts.expect ? { cueTimeout: timeouts.expect } : {}),
    } as Record<string, unknown>,
  };
}

function tagsPattern(tags: string[]): RegExp {
  const escaped = tags.map((tag) => tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<![\\w@-])(${escaped.join('|')})(?![\\w-])`);
}

function selectBrowsers(configured: BrowserName[], selector: string | undefined): BrowserName[] {
  const requested = (selector ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  if (requested.length === 0) {
    return configured;
  }
  const unknown = requested.filter((name) => !(name in browserDevices));
  if (unknown.length > 0) {
    throw new Error(
      `Unknown browser(s): ${unknown.join(', ')}. Available: ${Object.keys(browserDevices).join(', ')}`,
    );
  }
  return requested as BrowserName[];
}

function loadDotenvFiles(rootDir: string, environments: EnvironmentDefinition[]): void {
  // Variables already set (e.g. by CI) always win over .env files.
  const files = [...environments.map((environment) => `.env.${environment.name}`), '.env'];
  loadDotenv({ path: files.map((file) => path.join(rootDir, file)), quiet: true });
}
