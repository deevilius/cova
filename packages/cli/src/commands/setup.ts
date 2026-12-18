import { execSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import { dim, fail, ok, warn } from '../output.js';
import { heading } from '../ui/theme.js';
import { findCopilot } from './agent.js';

export type CheckStatus = 'ok' | 'warn' | 'fail';

export interface Check {
  status: CheckStatus;
  message: string;
  hint?: string;
}

export interface WorkstationFacts {
  nodeVersion: string;
  npmRegistry?: string;
  env: NodeJS.ProcessEnv;
  playwrightBrowsers: string[];
  gitRemote?: string;
  /** GitHub Copilot CLI found (optional: only `cova ai` needs it). */
  copilotCli?: boolean;
  /** GitHub Copilot SDK and a runtime for it (the platform package or `COPILOT_CLI_PATH`) – what `cova ai` and the Studio chat use first. */
  copilotSdk?: 'ready' | 'no-runtime' | 'missing';
}

const PUBLIC_NPM = /registry\.npmjs\.org/;

/**
 * Checks of a workstation or CI agent, e.g. after moving the repository to the corporate network:
 * Node.js version, npm registry (Nexus instead of the public registry), proxy and CA certificates,
 * installed Playwright browsers and the Git remote (Bitbucket).
 */
export function workstationChecks(facts: WorkstationFacts): Check[] {
  const checks: Check[] = [];
  const major = Number(facts.nodeVersion.split('.')[0]);

  checks.push(
    [22, 24].includes(major)
      ? { status: 'ok', message: `Node.js ${facts.nodeVersion}` }
      : {
          status: 'warn',
          message: `Node.js ${facts.nodeVersion}`,
          hint: 'Serenity/JS supports Node.js 22 and 24 (see .nvmrc)',
        },
  );

  if (!facts.npmRegistry || PUBLIC_NPM.test(facts.npmRegistry)) {
    checks.push({
      status: 'warn',
      message: `npm registry ${facts.npmRegistry ?? '(default)'} is the public registry`,
      hint: 'Inside the corporate network use the Nexus npm group – copy .npmrc.example to .npmrc',
    });
  } else {
    checks.push({ status: 'ok', message: `npm registry ${facts.npmRegistry}` });
  }

  const proxy =
    facts.env.HTTPS_PROXY ?? facts.env.https_proxy ?? facts.env.HTTP_PROXY ?? facts.env.http_proxy;
  checks.push(
    proxy
      ? {
          status: 'ok',
          message: `proxy ${redactUrlCredentials(proxy)}${facts.env.NO_PROXY ? dim(` (NO_PROXY ${facts.env.NO_PROXY})`) : ''}`,
        }
      : {
          status: 'warn',
          message: 'no HTTP(S)_PROXY set',
          hint: 'Only needed if the network requires a proxy',
        },
  );

  const ca = facts.env.NODE_EXTRA_CA_CERTS;
  if (!ca) {
    checks.push({
      status: 'warn',
      message: 'NODE_EXTRA_CA_CERTS not set',
      hint: 'Corporate TLS inspection needs the internal root CA: NODE_EXTRA_CA_CERTS=<path to .pem>',
    });
  } else if (!existsSync(ca)) {
    checks.push({ status: 'fail', message: `NODE_EXTRA_CA_CERTS points to a missing file: ${ca}` });
  } else {
    checks.push({ status: 'ok', message: `NODE_EXTRA_CA_CERTS ${ca}` });
  }

  checks.push(
    facts.playwrightBrowsers.length > 0
      ? { status: 'ok', message: `Playwright browsers: ${facts.playwrightBrowsers.join(', ')}` }
      : {
          status: 'fail',
          message: 'no Playwright browsers installed',
          hint: 'npx playwright install chromium (set PLAYWRIGHT_DOWNLOAD_HOST to the Nexus raw proxy)',
        },
  );
  if (facts.env.PLAYWRIGHT_DOWNLOAD_HOST) {
    checks.push({ status: 'ok', message: `PLAYWRIGHT_DOWNLOAD_HOST ${facts.env.PLAYWRIGHT_DOWNLOAD_HOST}` });
  }

  if (!facts.gitRemote) {
    checks.push({
      status: 'warn',
      message: 'no Git remote "origin"',
      hint: 'git remote add origin <bitbucket url>',
    });
  } else if (/github\.com|gitlab\.com|bitbucket\.org/.test(facts.gitRemote)) {
    checks.push({
      status: 'warn',
      message: `Git remote points to a public host: ${redactUrlCredentials(facts.gitRemote)}`,
      hint: 'The framework belongs in the internal Bitbucket',
    });
  } else {
    checks.push({ status: 'ok', message: `Git remote ${redactUrlCredentials(facts.gitRemote)}` });
  }

  if (facts.copilotSdk === 'ready') {
    checks.push({ status: 'ok', message: 'GitHub Copilot SDK (cova ai, COVA Studio chat)' });
  } else if (facts.copilotSdk !== undefined) {
    checks.push({
      status: 'warn',
      message:
        facts.copilotSdk === 'missing'
          ? 'GitHub Copilot SDK not installed – the AI chat uses Copilot CLI (ACP) instead'
          : `GitHub Copilot SDK without its runtime (@github/copilot-sdk-${process.platform}-${process.arch}) – the AI chat uses Copilot CLI (ACP) instead`,
      hint: 'npm install in the repository root (Nexus must serve @github/copilot-sdk and its platform package), or set COPILOT_CLI_PATH',
    });
  }

  if (facts.copilotCli !== undefined) {
    checks.push(
      facts.copilotCli
        ? { status: 'ok', message: 'GitHub Copilot CLI (cova ai)' }
        : {
            status: 'warn',
            message: 'GitHub Copilot CLI not found – optional, only cova ai needs it',
            hint: 'npm install -g @github/copilot (or let VS Code install it), then sign in with "copilot"',
          },
    );
  }

  return checks;
}

export function redactUrlCredentials(url: string): string {
  return url.replace(/\/\/[^/@\s]+@/, '//***@');
}

/** Collects the facts of this machine. */
export function gatherWorkstationFacts(root: string): WorkstationFacts {
  return {
    nodeVersion: process.versions.node,
    npmRegistry: npmConfig('registry', root),
    env: process.env,
    playwrightBrowsers: installedPlaywrightBrowsers(process.env),
    gitRemote: command('git remote get-url origin', root),
    copilotCli: findCopilot() !== undefined,
    copilotSdk: copilotSdkState(process.env),
  };
}

/** Whether the Copilot SDK is installed and has a runtime: its platform package, or `COPILOT_CLI_PATH`. */
export function copilotSdkState(
  env: NodeJS.ProcessEnv,
  resolve: (id: string) => string = createRequire(import.meta.url).resolve,
): 'ready' | 'no-runtime' | 'missing' {
  const found = (id: string) => {
    try {
      resolve(id);
      return true;
    } catch {
      return false;
    }
  };
  if (!found('@github/copilot-sdk')) {
    return 'missing';
  }
  return (env.COPILOT_CLI_PATH && existsSync(env.COPILOT_CLI_PATH)) ||
    found(`@github/copilot-sdk-${process.platform}-${process.arch}/package.json`)
    ? 'ready'
    : 'no-runtime';
}

export function installedPlaywrightBrowsers(env: NodeJS.ProcessEnv): string[] {
  const dir =
    env.PLAYWRIGHT_BROWSERS_PATH && env.PLAYWRIGHT_BROWSERS_PATH !== '0'
      ? env.PLAYWRIGHT_BROWSERS_PATH
      : process.platform === 'win32'
        ? path.join(env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'ms-playwright')
        : process.platform === 'darwin'
          ? path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')
          : path.join(os.homedir(), '.cache', 'ms-playwright');
  if (!existsSync(dir)) {
    return [];
  }
  const names = readdirSync(dir)
    .map((entry) => /^(chromium|firefox|webkit)(?:_headless_shell)?-\d+$/.exec(entry)?.[1])
    .filter((name): name is string => Boolean(name));
  return [...new Set(names)].sort();
}

function npmConfig(key: string, cwd: string): string | undefined {
  // --workspaces=false: `npm config` refuses to run inside a workspace otherwise
  const value = command(`npm config get ${key} --workspaces=false`, cwd);
  return value && value !== 'undefined' && value !== 'null' ? value : undefined;
}

/** Runs a fixed, internal command line (no user input). */
function command(commandLine: string, cwd: string): string | undefined {
  try {
    return execSync(commandLine, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
}

/** Prints the checks; returns the number of failed checks. */
export function printChecks(title: string, checks: Check[]): { problems: number; warnings: number } {
  console.log(heading(title));
  for (const check of checks) {
    const line = check.hint ? `${check.message}\n      ${dim(check.hint)}` : check.message;
    ({ ok, warn, fail })[check.status](line, 4);
  }
  return {
    problems: checks.filter((check) => check.status === 'fail').length,
    warnings: checks.filter((check) => check.status === 'warn').length,
  };
}
