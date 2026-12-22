import { specKinds } from './templates.js';

/** An option of a command, as `node:util` parseArgs understands it, plus what the help says about it. */
export interface OptionSpec {
  name: string;
  short?: string;
  type: 'string' | 'boolean';
  multiple?: boolean;
  /** Placeholder for the value in the help, e.g. `<stages>`. */
  value?: string;
  description: string;
}

export interface SubcommandSpec {
  name: string;
  usage: string;
  summary: string;
}

export interface CommandSpec {
  name: string;
  /** `core`: shown first in `cova --help`; `more`: shown below. */
  group: 'core' | 'more';
  summary: string;
  /** Usage lines without the leading `cova <name>`. */
  usage: string[];
  options: OptionSpec[];
  subcommands?: SubcommandSpec[];
  examples: string[];
  /** Arguments after `--` are passed on (only `cova run`). */
  passThrough?: boolean;
}

const option = {
  stage: {
    name: 'stage',
    short: 's',
    type: 'string',
    value: '<stages>',
    description: 'stages (comma-separated, or "all"; default: the first one)',
  },
  oneStage: {
    name: 'stage',
    short: 's',
    type: 'string',
    value: '<stage>',
    description: 'stage (default: the first one)',
  },
  browsers: {
    name: 'browsers',
    short: 'b',
    type: 'string',
    value: '<list>',
    description: 'browsers (comma-separated, default: all of the project)',
  },
  browser: {
    name: 'browsers',
    short: 'b',
    type: 'string',
    value: '<browser>',
    description: 'browser (default: chromium)',
  },
  tag: {
    name: 'tag',
    short: 't',
    type: 'string',
    multiple: true,
    value: '<tags>',
    description: 'only tests with one of these tags, e.g. @smoke,@a11y',
  },
  allowProduction: {
    name: 'allow-production',
    type: 'boolean',
    description: 'allow a production stage without asking (needed without a terminal)',
  },
  json: { name: 'json', type: 'boolean', description: 'machine-readable output' },
  force: {
    name: 'force',
    type: 'boolean',
    description: 'overwrite existing files (asks first at a terminal)',
  },
  baseUrl: { name: 'base-url', type: 'string', value: '<url>', description: 'base URL of the application' },
  apiUrl: { name: 'api-url', type: 'string', value: '<url>', description: 'API URL, if it differs' },
  yes: {
    name: 'yes',
    short: 'y',
    type: 'boolean',
    description: 'post without asking (after you approved it)',
  },
} satisfies Record<string, OptionSpec>;

/** Options every command accepts. */
export const globalOptions: OptionSpec[] = [
  {
    name: 'project',
    short: 'p',
    type: 'string',
    value: '<names>',
    description: 'projects of the repository (folder names, comma-separated, or "all")',
  },
  {
    name: 'dir',
    type: 'string',
    value: '<path>',
    description: 'project directory (default: the project containing the current directory)',
  },
  {
    name: 'interactive',
    type: 'boolean',
    description: 'never ask questions (automatic in CI and when piped)',
  },
  { name: 'help', short: 'h', type: 'boolean', description: 'help for a command' },
  { name: 'version', short: 'v', type: 'boolean', description: 'version of cova' },
];

/** All commands of `cova`, in the order of the help. The single source for help, parsing and completion. */
export const commandSpecs: CommandSpec[] = [
  {
    name: 'app',
    group: 'core',
    summary:
      'COVA Studio: the web app in its own browser window, served on 127.0.0.1 (also: cova without a command)',
    usage: ['[--demo] [--no-window] [--no-open] [--port <port>]'],
    options: [
      {
        name: 'demo',
        type: 'boolean',
        description:
          'practice mode: invented tickets, simulated Jira, Confluence, Octane and Jenkins, recorded agents – nothing real is touched',
      },
      {
        name: 'open',
        type: 'boolean',
        description: 'open the browser (default; --no-open only prints the link)',
      },
      {
        name: 'window',
        type: 'boolean',
        description:
          'open its own app window of Edge or Chrome that stops the server when closed (default; --no-window: a tab)',
      },
      {
        name: 'port',
        type: 'string',
        value: '<port>',
        description: 'port on 127.0.0.1 (default: a free one)',
      },
    ],
    examples: ['cova app', 'cova app --demo', 'cova app --no-window', 'cova app --no-open'],
  },
  {
    name: 'run',
    group: 'core',
    summary: 'run tests, then a summary of the results',
    usage: [
      '[-s <stages>] [-b <browsers>] [-t <tags>] [--exclude-tag <tags>] [--domain <domains>] [--last-failed] [--quarantined] [-- <playwright args>]',
    ],
    options: [
      option.stage,
      option.browsers,
      option.tag,
      {
        name: 'exclude-tag',
        type: 'string',
        multiple: true,
        value: '<tags>',
        description: 'skip tests with these tags',
      },
      {
        name: 'domain',
        type: 'string',
        multiple: true,
        value: '<domains>',
        description: 'only tests of these domains, e.g. trading (spec/<kind>/<domain>/)',
      },
      { name: 'last-failed', type: 'boolean', description: 'only the tests that failed in the last run' },
      {
        name: 'quarantined',
        type: 'boolean',
        description: 'only the unstable tests in quarantine (qa/quarantine.json)',
      },
      { name: 'dry-run', type: 'boolean', description: 'only show what would run, run nothing' },
      option.allowProduction,
    ],
    examples: [
      'cova run -p protrader -s test21 -t @smoke',
      'cova run -p protrader,comdirect-web -s feat07 -b chromium --dry-run',
      'cova run -p protrader,comdirect-web -s test21 --domain trading',
      'cova run --last-failed',
      'cova run -- spec/web/home.spec.ts --headed',
    ],
    passThrough: true,
  },
  {
    name: 'browse',
    group: 'core',
    summary: 'find tests by file, title and tag – with the location to run each',
    usage: ['[<words…>] [-t <tags>]'],
    options: [option.tag],
    examples: ['cova browse cart', 'cova browse -p demo login -t @smoke'],
  },
  {
    name: 'debug',
    group: 'core',
    summary: 'step through a test: headed browser + Playwright Inspector',
    usage: ['[<spec>[:line]] [-s <stage>] [-b <browser>] [-t <tags>]'],
    options: [option.oneStage, option.browser, option.tag, option.allowProduction],
    examples: ['cova debug spec/web/home.spec.ts:7 -s test21'],
  },
  {
    name: 'report',
    group: 'core',
    summary: 'open the report of the last run',
    usage: ['[-s <stage>] [--playwright]', '--collect <dir>'],
    options: [
      option.oneStage,
      {
        name: 'playwright',
        type: 'boolean',
        description: 'the Playwright report (traces) instead of Serenity/JS',
      },
      {
        name: 'collect',
        type: 'string',
        value: '<dir>',
        description: 'copy all projects × stages into one folder with an overview page',
      },
    ],
    examples: ['cova report', 'cova report -s test21 --playwright', 'cova report -p all --collect reports'],
  },
  {
    name: 'results',
    group: 'core',
    summary: 'last runs with their failed and flaky tests, and how to re-run them',
    usage: ['[--json]'],
    options: [option.json],
    examples: ['cova results', 'cova results -p demo'],
  },
  {
    name: 'list',
    group: 'core',
    summary: 'projects, stages, browsers, tags and tests',
    usage: ['[--tests] [--json]', '--stages [-s <stages>] [--json]'],
    options: [
      { name: 'tests', type: 'boolean', description: 'also list every test' },
      {
        name: 'stages',
        type: 'boolean',
        description: 'details of the stages: URLs, roles, tag filters (no secrets)',
      },
      { ...option.stage, description: 'with --stages: only these stages' },
      option.json,
    ],
    examples: ['cova list -p comdirect-web --tests', 'cova list --stages -s test21 --json'],
  },
  {
    name: 'doctor',
    group: 'core',
    summary: 'check stages, secrets and placeholders (and the machine)',
    usage: ['[-s <stages>] [--setup]', '--work'],
    options: [
      option.stage,
      { name: 'setup', type: 'boolean', description: 'also check this machine' },
      {
        name: 'work',
        type: 'boolean',
        description: 'check Jira, Confluence, Octane and Jenkins instead (reads only)',
      },
    ],
    examples: ['cova doctor --setup', 'cova doctor --work'],
  },
  {
    name: 'new',
    group: 'core',
    summary: 'create a project, a stage or a spec',
    usage: [
      'project <name> [--base-url <url>] [--api-url <url>]',
      'stage <name> --base-url <url> [--api-url <url>] [--with-db]',
      `spec <${specKinds.join('|')}> <name>`,
    ],
    subcommands: [
      { name: 'project', usage: '<name>', summary: 'tests for another application, in projects/<name>' },
      { name: 'stage', usage: '<name> --base-url <url>', summary: 'environments/<name>.ts of the project' },
      {
        name: 'spec',
        usage: `<${specKinds.join('|')}> <name>`,
        summary: 'a test file from a template, name: <domain>/<capability>/<name>',
      },
    ],
    options: [
      option.baseUrl,
      option.apiUrl,
      { name: 'with-db', type: 'boolean', description: 'the stage uses an Oracle database' },
      { name: 'name', type: 'string', value: '<package>', description: 'npm package name of a new project' },
      option.force,
    ],
    examples: [
      'cova new project onlinebanking --base-url https://app.example.com/',
      'cova new stage test --base-url https://app.test.example.com/',
      'cova new spec web banking/transfers/standing-order',
    ],
  },
  {
    name: 'ai',
    group: 'core',
    summary: 'AI agents (GitHub Copilot): plan, write, heal, review, check, explore',
    usage: ['<plan|write|heal|review|check|explore> [<text>] [--print | --handover | --maintain]'],
    subcommands: [
      { name: 'plan', usage: '[<user story>]', summary: 'user story → test plan' },
      { name: 'write', usage: '[<plan file | description>]', summary: 'Screenplay code + specs' },
      { name: 'heal', usage: '[<spec>[:line]]', summary: 'diagnose and fix a red test' },
      { name: 'review', usage: '[<base branch>]', summary: 'read-only review of the changes' },
      {
        name: 'check',
        usage: '<confluence page | jira ticket> [--yes]',
        summary: 'requirement → criteria catalog → comment',
      },
      { name: 'explore', usage: '[<area | charter>]', summary: 'find and reproduce bugs → report' },
      { name: 'audit', usage: '[<log file>]', summary: 'check the audit logs of AI sessions (hash chain)' },
      {
        name: 'commits',
        usage: '[<base>] [--strict]',
        summary: 'AI-assisted commits of the branch, for review and CI',
      },
    ],
    options: [
      { name: 'print', type: 'boolean', description: 'only print the prompt – for Copilot Chat or any chat' },
      {
        name: 'handover',
        type: 'boolean',
        description: "hand the terminal over to Copilot CLI's own chat instead of chatting inside cova",
      },
      {
        name: 'maintain',
        type: 'boolean',
        description:
          'maintenance session on a working branch: the agent may change guard-rail files, each with your OK',
      },
      option.yes,
      {
        name: 'strict',
        type: 'boolean',
        description: 'cova ai commits: fail when an AI-assisted commit changes a guard-rail file',
      },
    ],
    examples: [
      'cova ai plan',
      'cova ai heal spec/web/shop/cart/cart.spec.ts:12 -p demo',
      'cova ai check 123456',
      'cova ai audit',
      'cova ai commits main --strict',
      'cova ai write "add a rule for date pickers" --maintain',
    ],
  },
  {
    name: 'docs',
    group: 'core',
    summary: 'the documentation in your browser – offline',
    usage: ['[<topic>]'],
    options: [],
    examples: ['cova docs start', 'cova docs secrets'],
  },
  {
    name: 'qa',
    group: 'more',
    summary:
      'check the test artefacts in qa/ (plans, sessions, page snapshots, test library) and write their index',
    usage: ['check', 'index', 'rules [--json]'],
    options: [option.json],
    subcommands: [
      {
        name: 'check',
        usage: 'check',
        summary:
          'front matter, links, evidence sizes, page age, library ids and spec links, an up-to-date index',
      },
      {
        name: 'index',
        usage: 'index',
        summary: 'write qa/README.md from the plans, sessions, page snapshots and library cases',
      },
      {
        name: 'rules',
        usage: 'rules [--json]',
        summary: 'the rules that apply to a project – from COVA and cova.rules.ts',
      },
    ],
    examples: ['cova qa check -p all', 'cova qa index -p demo', 'cova qa rules -p demo'],
  },
  {
    name: 'octane',
    group: 'more',
    summary: 'results of library cases to Octane – only on Jenkins',
    usage: ['push [-s <stage>] [--release <name>] [--dry-run]'],
    subcommands: [
      {
        name: 'push',
        usage: 'push',
        summary: 'the last run of a stage to the automated Octane tests of its library cases',
      },
    ],
    options: [
      option.oneStage,
      { name: 'release', type: 'string', value: '<name>', description: 'the Octane release of the runs' },
      { name: 'dry-run', type: 'boolean', description: 'show what would be sent, send nothing' },
    ],
    examples: [
      'cova octane push -p protrader -s test21 --dry-run',
      'cova octane push -p protrader -s test21 --release 2026.12',
    ],
  },
  {
    name: 'ui',
    group: 'more',
    summary: 'Playwright UI mode: watch, filter, time-travel',
    usage: ['[-s <stages>] [-b <browsers>]'],
    options: [option.stage, option.browsers, option.allowProduction],
    examples: ['cova ui -s test21'],
  },
  {
    name: 'record',
    group: 'more',
    summary: 'record selectors on a page of a stage (Playwright codegen)',
    usage: ['[<path>] [-s <stage>] [-b <browser>]'],
    options: [option.oneStage, option.browser, option.allowProduction],
    examples: ['cova record /login -s test21'],
  },
  {
    name: 'browser',
    group: 'more',
    summary: 'playwright-cli for AI agents: guard rails per environment, redacted output',
    usage: ['[-s=<session>] <playwright-cli command> [args] [--confirmed]'],
    options: [],
    examples: [
      'cova browser open https://www.saucedemo.com',
      'cova browser snapshot',
      'cova browser attr e15 data-test',
      'cova browser click e21 --confirmed',
    ],
  },
  {
    name: 'confluence',
    group: 'more',
    summary: 'read requirement pages, post review comments',
    usage: ['test', 'page <page> [--json]', 'comments <page> [--json]', 'comment <page> --file <md> [--yes]'],
    subcommands: [
      { name: 'test', usage: '', summary: 'settings and connection' },
      { name: 'page', usage: '<page>', summary: 'a page as Markdown' },
      { name: 'comments', usage: '<page>', summary: 'its comments and replies' },
      { name: 'comment', usage: '<page> --file <md>', summary: 'post a comment after you confirmed' },
    ],
    options: [
      option.json,
      { name: 'file', type: 'string', value: '<md>', description: 'the comment as a Markdown file' },
      option.yes,
    ],
    examples: [
      'cova confluence test',
      'cova confluence comment 123456 --file target/requirements-review/123456.md',
    ],
  },
  {
    name: 'jira',
    group: 'more',
    summary: 'post review comments on tickets',
    usage: ['comment <ticket> --file <md> [--yes]'],
    subcommands: [
      { name: 'comment', usage: '<ticket> --file <md>', summary: 'post a comment after you confirmed' },
    ],
    options: [
      { name: 'file', type: 'string', value: '<md>', description: 'the comment as a Markdown file' },
      option.yes,
    ],
    examples: ['cova jira comment SHOP-123 --file target/requirements-review/SHOP-123.md'],
  },
  {
    name: 'completion',
    group: 'more',
    summary: 'tab completion for commands, projects, stages, tags',
    usage: ['<powershell|bash>'],
    options: [],
    examples: ['npx cova completion powershell | Out-String | Invoke-Expression'],
  },
];

/** Old commands and options with what replaces them – a hard cut, so the error says exactly what to type now. */
export const renamedCommands: Record<string, string> = {
  test: 'cova run',
  codegen: 'cova record',
  env: 'cova list --stages',
  init: 'cova new project <name>',
  agent: 'cova ai <plan|write|heal|review|check|explore>',
  plan: 'cova ai plan',
  write: 'cova ai write',
  heal: 'cova ai heal',
  review: 'cova ai review',
  check: 'cova ai check',
  tui: 'cova app (COVA Studio, the web app)',
};

export const renamedOptions: Record<string, string> = {
  '--env': '--stage (-s)',
  '-e': '-s (--stage)',
  '--plain': 'always so (the live dashboard is gone) – drop it',
};

export function commandSpec(name: string | undefined): CommandSpec | undefined {
  return commandSpecs.find((spec) => spec.name === name);
}

export const commandNames = commandSpecs.map((spec) => spec.name);

/** The options of every command together, for the first parse (`parseArgs` needs them all to find the command). */
export function allOptions(): OptionSpec[] {
  const byName = new Map<string, OptionSpec>();
  for (const spec of [...globalOptions, ...commandSpecs.flatMap((command) => command.options)]) {
    byName.set(spec.name, { ...byName.get(spec.name), ...spec });
  }
  return [...byName.values()];
}

/** `--name` (and `-x`) of the options a command accepts, global ones included. */
export function optionFlags(spec: CommandSpec | undefined): string[] {
  return [...(spec?.options ?? []), ...globalOptions.filter((global) => global.name !== 'version')].flatMap(
    (candidate) => [
      `--${candidate.name}`,
      ...(candidate.name === 'interactive' ? ['--no-interactive'] : []),
      ...(candidate.short ? [`-${candidate.short}`] : []),
    ],
  );
}
