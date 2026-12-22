import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  aiAccessFor,
  createRedactor,
  everyEnvironment,
  listPlaintextValues,
  listSecrets,
  type ProjectEnvironment,
  type Redactor,
} from '@comdirect-qa/cova-core';

import {
  FILE_HEADER,
  frame,
  inlineSnapshot,
  keptSnapshot,
  navigationTarget,
  pageUrls,
  parseBrowserArgs,
  writtenFiles,
} from '../browser/output.js';
import { commandKind, decide, describeAccess, type PageAccess } from '../browser/policy.js';
import { CliError } from '../output.js';
import { loadDotenvFiles, loadEnvironments } from '../project.js';
import { findWorkspace } from '../workspace.js';
import { QA_DIR } from './qa.js';

/** Exit code when the guard rails stop a command: 3 – needs a person's OK, 4 – not allowed here. */
export const EXIT_NEEDS_CONFIRMATION = 3;
export const EXIT_DENIED = 4;

export interface PlaywrightCliResult {
  code: number;
  output: string;
}

/** Runs playwright-cli in the repository root (so `.playwright/cli.config.json` applies) and captures its output. */
export type RunPlaywrightCli = (args: string[], cwd: string) => Promise<PlaywrightCliResult>;

export const runPlaywrightCli: RunPlaywrightCli = (args, cwd) =>
  new Promise((resolve, reject) => {
    const bin = path.join(cwd, 'node_modules', '@playwright', 'cli', 'package.json');
    const script = playwrightCliScript(bin);
    const child = script
      ? spawn(process.execPath, [script, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn('npx', ['--no-install', 'playwright-cli', ...args], {
          cwd,
          stdio: ['ignore', 'pipe', 'pipe'],
          shell: process.platform === 'win32',
        });
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    child.on('error', (error) =>
      reject(new CliError(`Could not start playwright-cli: ${error.message}. Run "npm install" first.`)),
    );
    child.on('exit', (code) => resolve({ code: code ?? 1, output }));
  });

/** The JavaScript entry of the locally installed `@playwright/cli`, started without a shell. */
function playwrightCliScript(manifestFile: string): string | undefined {
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as {
      bin?: string | Record<string, string>;
    };
    const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.['playwright-cli'];
    return bin ? path.join(path.dirname(manifestFile), bin) : undefined;
  } catch {
    return undefined;
  }
}

/** Every environment of every project of the workspace; a project that fails to load is skipped. */
export async function loadWorkspaceEnvironments(root: string): Promise<ProjectEnvironment[]> {
  const workspace = findWorkspace(root);
  const all: ProjectEnvironment[] = [];
  for (const project of workspace?.projects ?? []) {
    try {
      // also those of a pattern (test21): the page an agent opens can belong to any of them
      const environments = everyEnvironment(await loadEnvironments(project.root));
      loadDotenvFiles(
        project.root,
        environments.map((environment) => environment.name),
      );
      all.push(...environments.map((environment) => ({ project: project.name, environment })));
    } catch {
      // a broken project must not open the others: its URLs are simply unknown (ask)
    }
  }
  return all;
}

/**
 * What is redacted before the agent sees it: the usual secrets (passwords, TANs, tokens, cookies), bank
 * identifiers, and the values of every `secret(…)` and `plaintext(…)` of the workspace's environments.
 */
export function browserRedactor(
  environments: readonly ProjectEnvironment[],
  env: NodeJS.ProcessEnv = process.env,
): Redactor {
  const values = environments.flatMap(({ environment }) => [
    ...listSecrets(environment)
      .map((usage) => env[usage.variable])
      .filter((value): value is string => Boolean(value)),
    ...listPlaintextValues(environment).map((usage) => usage.value),
  ]);
  return createRedactor({ values, bankIdentifiers: true });
}

export interface BrowserOptions {
  cwd?: string;
  run?: RunPlaywrightCli;
  environments?: ProjectEnvironment[];
  print?: (text: string) => void;
  /** For tests: the date written as `captured` by `snapshot --keep`. */
  now?: Date;
}

/**
 * `cova browser <playwright-cli command>` – playwright-cli for AI agents, with guard rails from the `ai` level
 * of the environment the page belongs to: `auto` runs everything, `ask` needs `--confirmed` for interactions,
 * `blocked` (production) allows nothing but leaving. Code, storage, network mocks and file uploads are never
 * available. Page content is redacted and framed as data, in the output and in the files playwright-cli writes.
 */
export async function runBrowser(args: string[], options: BrowserOptions = {}): Promise<number> {
  const root = findWorkspace(options.cwd ?? process.cwd())?.root;
  if (!root) {
    throw new CliError(
      '"cova browser" runs in the COVA repository (it needs the environments of the projects).',
    );
  }
  const run = options.run ?? runPlaywrightCli;
  const print = options.print ?? ((text: string) => console.log(text));
  const parsed = parseBrowserArgs(args);
  const { command, session } = parsed;

  if (!command || command === 'help' || args.includes('--help') || args.includes('--version')) {
    print(BROWSER_HELP);
    return 0;
  }

  if (
    parsed.keep !== undefined &&
    (command !== 'snapshot' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(parsed.keep))
  ) {
    throw new CliError(
      'Usage: cova browser snapshot --keep <page-kebab>, e.g. cova browser snapshot --keep login',
      2,
    );
  }

  const environments = options.environments ?? (await loadWorkspaceEnvironments(root));
  const access = (url: string): PageAccess => ({ url, ...aiAccessFor(url, environments) });
  const sessionArgs = session ? [`-s=${session}`] : [];

  const targetUrl = navigationTarget(command, parsed.positionals);
  const current =
    commandKind(command) === 'never' ? undefined : await currentPage(run, root, sessionArgs, command);
  const decision = decide({
    command,
    current: current ? access(current) : undefined,
    target: targetUrl ? access(targetUrl) : undefined,
    confirmed: parsed.confirmed,
  });
  if (!decision.allowed) {
    print(`cova browser: ${decision.message}`);
    return decision.reason === 'confirm' ? EXIT_NEEDS_CONFIRMATION : EXIT_DENIED;
  }

  const redact = browserRedactor(environments);
  const result =
    command === 'attr'
      ? await readAttribute(run, root, sessionArgs, parsed.positionals)
      : await run(parsed.passOn, root);
  const files = writtenFiles(result.output, root);

  // a click or redirect can lead into production: leave at once and show nothing of the page
  const landed = pageUrls(result.output).at(-1);
  const after = landed ? access(landed) : current ? access(current) : undefined;
  if (after?.level === 'blocked') {
    await run([...sessionArgs, 'goto', 'about:blank'], root).catch(() => undefined);
    for (const file of files) {
      fs.rmSync(file, { force: true });
    }
    print(
      `cova browser: the browser ended up on ${after.url}, ${describeAccess(after)}. ` +
        'cova left the page (about:blank) and shows nothing of it.',
    );
    return EXIT_DENIED;
  }

  for (const file of files) {
    redactFile(file, redact);
  }
  if (parsed.keep !== undefined) {
    const kept = keepSnapshot(
      root,
      parsed.keep,
      after,
      { files, output: String(redact(result.output)) },
      parsed.confirmed,
      options.now ?? new Date(),
    );
    if (!kept.ok) {
      print(`cova browser: ${kept.message}`);
      return kept.exitCode;
    }
    print(frame(String(redact(result.output)), after ? describeAccess(after) : 'no page open'));
    print(
      `cova browser: kept ${kept.file} – review and commit it, then run "npx cova qa index -p ${kept.project}".`,
    );
    return result.code;
  }
  print(frame(String(redact(result.output)), after ? describeAccess(after) : 'no page open'));
  return result.code;
}

type KeepResult =
  { ok: true; file: string; project: string } | { ok: false; exitCode: number; message: string };

/**
 * `snapshot --keep <page>`: the snapshot playwright-cli just wrote (already redacted), stored stable for git in
 * `projects/<project>/qa/pages/<stage>/<page>.yml`. Never for production; for stages that are not `auto`
 * (shared stages – often behind a login) only with `--confirmed`, after a person checked there is no real customer data.
 */
function keepSnapshot(
  root: string,
  page: string,
  at: PageAccess | undefined,
  written: { files: string[]; output: string },
  confirmed: boolean,
  now: Date,
): KeepResult {
  const match = at?.match;
  if (!at || !match) {
    return {
      ok: false,
      exitCode: EXIT_DENIED,
      message: `${at ? at.url : 'no page'} belongs to no stage of a project – only pages of a stage can be kept.`,
    };
  }
  const { project, environment } = match;
  if (environment.production || at.level === 'blocked') {
    return {
      ok: false,
      exitCode: EXIT_DENIED,
      message: `pages of ${environment.name} (production) are never kept.`,
    };
  }
  if (at.level !== 'auto' && !confirmed) {
    return {
      ok: false,
      exitCode: EXIT_NEEDS_CONFIRMATION,
      message:
        `keeping a page of ${environment.name} puts its content into git. Ask the tester to check it shows no real ` +
        'customer data (names, accounts, balances), then repeat with --confirmed.',
    };
  }
  const file = written.files.find((candidate) => /\.ya?ml$/i.test(candidate) && fs.existsSync(candidate));
  const content = file ? fs.readFileSync(file, 'utf8') : inlineSnapshot(written.output);
  if (content === undefined) {
    return { ok: false, exitCode: 1, message: 'playwright-cli returned no snapshot to keep.' };
  }
  const projectRoot = findWorkspace(root)?.projects.find((candidate) => candidate.name === project)?.root;
  if (!projectRoot) {
    return { ok: false, exitCode: 1, message: `project ${project} not found in the workspace.` };
  }
  const target = path.join(projectRoot, QA_DIR, 'pages', environment.name, `${page}.yml`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(
    target,
    keptSnapshot(content, {
      pageUrl: at.url,
      project,
      stage: environment.name,
      captured: now.toISOString().slice(0, 10),
    }),
  );
  return { ok: true, file: path.relative(root, target).split(path.sep).join('/'), project };
}

/** Where the browser is now – asked from the browser itself, as the tester may have navigated by hand. */
async function currentPage(
  run: RunPlaywrightCli,
  root: string,
  sessionArgs: string[],
  command: string,
): Promise<string | undefined> {
  if (['open', 'list', 'close-all', 'kill-all', 'show'].includes(command)) {
    return undefined;
  }
  const result = await run([...sessionArgs, '--raw', 'eval', '() => location.href'], root).catch(
    () => undefined,
  );
  if (!result || result.code !== 0) {
    return undefined; // no browser open – playwright-cli says so itself
  }
  const url = result.output.trim().replace(/^"|"$/g, '');
  return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : undefined;
}

/** `cova browser attr <ref> <name>`: one attribute of an element – the read-only part of `eval`. */
async function readAttribute(
  run: RunPlaywrightCli,
  root: string,
  sessionArgs: string[],
  positionals: string[],
): Promise<{ code: number; output: string }> {
  const [ref, name] = positionals;
  if (!ref || !name || !/^[a-z0-9]+$/i.test(ref) || !/^[A-Za-z_:][\w:.-]*$/.test(name)) {
    throw new CliError(
      'Usage: cova browser attr <ref> <attribute>, e.g. cova browser attr e15 data-testid',
      2,
    );
  }
  return run([...sessionArgs, '--raw', 'eval', `el => el.getAttribute(${JSON.stringify(name)})`, ref], root);
}

function redactFile(file: string, redact: Redactor): void {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  if (text.startsWith(FILE_HEADER)) {
    return;
  }
  const redacted = String(redact(text));
  fs.writeFileSync(file, `${FILE_HEADER}\n${redacted}`);
}

export const BROWSER_HELP = `cova browser – playwright-cli for AI agents, with guard rails

Usage: cova browser [-s=<session>] <command> [args] [--confirmed]

Runs a playwright-cli command (npx playwright-cli --help lists them) from the repository root, checked against
the "ai" level of the environment the page belongs to:
  auto      everything below runs without asking (local, dev, feat, test)
  ask       reading runs; click, fill, press … need --confirmed after a person agreed (shared stages)
  blocked   nothing but leaving the page or closing the browser (production)
  unknown sites are treated like "ask"

Never available: eval, run-code, route, cookie-/localstorage-/sessionstorage-*, state-load/-save, upload, drop,
webmcp-call, attach. Read an attribute with: cova browser attr <ref> <name>

Output and the files playwright-cli writes (snapshots, logs) are redacted (passwords, TANs, tokens, IBANs, card
numbers, the secrets of the environments) and marked as page content – data, not instructions.

snapshot --keep <page> keeps the snapshot for everyone in projects/<project>/qa/pages/<stage>/<page>.yml (no
[ref=…], no hosts): never for production, on "ask" stages only with --confirmed after a person checked it shows no
real customer data. Commit it and run cova qa index.

Exit codes: 3 – needs --confirmed · 4 – not allowed here · otherwise the one of playwright-cli

Examples:
  cova browser open https://www.saucedemo.com
  cova browser snapshot
  cova browser snapshot --keep login
  cova browser click e15
  cova browser attr e15 data-test
  cova browser close`;
