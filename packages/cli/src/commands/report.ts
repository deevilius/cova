import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { CliError } from '../output.js';
import type { ProjectInfo } from '../workspace.js';
import { listStageReports, resolvePlaywrightCli, type StageReport } from './run.js';
import { createRequire } from 'node:module';

export interface ReportOptions {
  playwright?: boolean;
  /** Stage whose report to open. Default: the most recently written one. */
  env?: string;
  /** Asks which stage to open when there are several and no `env`. */
  chooseStage?: (reports: StageReport[]) => Promise<StageReport>;
}

/** `cova report` – serves the Serenity/JS HTML report (or the Playwright report with --playwright) of a stage. */
export async function report(root: string, options: ReportOptions = {}): Promise<number> {
  const { command, args } = await reportServer(root, options);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [command, ...args], { cwd: root, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 0));
  });
}

/** A report server running in the background (the cova app): it opens the report in the browser itself. */
export interface BackgroundReport {
  stage: string;
  child: ChildProcess;
}

/**
 * Starts the report server of a stage without the terminal – its output goes to `onOutput` – so the report opens
 * in the browser while cova stays usable. Stop it with `child.kill()`.
 */
export async function startReport(
  root: string,
  options: ReportOptions,
  onOutput: (text: string) => void,
): Promise<BackgroundReport> {
  const { command, args, stage } = await reportServer(root, options);
  const child = spawn(process.execPath, [command, ...args], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout?.on('data', (chunk: Buffer) => onOutput(chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => onOutput(chunk.toString()));
  return { stage, child };
}

/** The command that serves the report of a stage. */
async function reportServer(
  root: string,
  options: ReportOptions,
): Promise<{ command: string; args: string[]; stage: string }> {
  const kind = options.playwright ? 'playwright' : 'serenity';
  const reports = listStageReports(root, kind);
  if (reports.length === 0) {
    throw new CliError(
      `No ${kind === 'serenity' ? 'Serenity/JS' : 'Playwright'} report found in ${path.join(root, 'target')}. Run "cova run" first.`,
    );
  }

  let selected: StageReport | undefined;
  if (options.env) {
    selected = reports.find((candidate) => candidate.stage === options.env);
    if (!selected) {
      throw new CliError(
        `No report for stage "${options.env}". Reports exist for: ${reports.map((candidate) => candidate.stage).join(', ')}`,
      );
    }
  } else if (reports.length > 1 && options.chooseStage) {
    selected = await options.chooseStage(reports);
  } else {
    selected = reports[0];
  }

  const [command, args] = options.playwright
    ? [resolvePlaywrightCli(root), ['show-report', selected!.directory]]
    : [
        resolveHtmlReporterCli(root),
        ['serve', '--dir', selected!.directory, '--host', '127.0.0.1', '--open'],
      ];

  return { command, args, stage: selected!.stage };
}

/** Opens a Playwright trace (`trace.zip`) in the trace viewer; returns when it is closed. */
export function showTrace(root: string, trace: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [resolvePlaywrightCli(root), 'show-trace', trace], {
      cwd: root,
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 0));
  });
}

function resolveHtmlReporterCli(root: string): string {
  try {
    const manifest = createRequire(import.meta.url).resolve('@serenity-js/html-reporter/package.json', {
      paths: [root],
    });
    return path.join(path.dirname(manifest), 'bin', 'html-reporter.mjs');
  } catch {
    throw new CliError(`@serenity-js/html-reporter is not installed in ${root}. Run "npm install" first.`);
  }
}

/** One project × stage on the overview page. */
export interface CollectedReport {
  project: string;
  stage: string;
  /** Path of the report relative to the overview page, e.g. `shop/int/index.html`. */
  link: string;
  summary?: SerenitySummary;
}

/** The parts of the `summary.json` of the Serenity/JS HTML reporter that the overview shows. */
export interface SerenitySummary {
  title?: string;
  runs?: number;
  latestRun?: {
    timestamp?: string;
    label?: string;
    duration?: number;
    totals?: Partial<Record<'passed' | 'failed' | 'pending' | 'skipped' | 'compromised' | 'error', number>>;
  };
  scores?: { passRate?: number };
  consistency?: Partial<Record<'flaky' | 'inconsistent' | 'degraded' | 'recovered', unknown[]>>;
}

/**
 * `cova report --collect <dir>` – copies the Serenity/JS report of every project and stage into
 * `<dir>/<project>/<stage>/` and writes `<dir>/index.html`, an overview without JavaScript (works under the
 * Content Security Policy of Jenkins' HTML Publisher).
 */
export function collectReports(projects: ProjectInfo[], outputDir: string): CollectedReport[] {
  const target = path.resolve(outputDir);
  fs.mkdirSync(target, { recursive: true });

  const collected: CollectedReport[] = [];
  for (const project of projects) {
    for (const stageReport of listStageReports(project.root, 'serenity').sort((a, b) =>
      a.stage.localeCompare(b.stage),
    )) {
      const destination = path.join(target, project.name, stageReport.stage);
      fs.rmSync(destination, { recursive: true, force: true });
      fs.cpSync(stageReport.directory, destination, { recursive: true });
      collected.push({
        project: project.name,
        stage: stageReport.stage,
        link: `${encodeURIComponent(project.name)}/${encodeURIComponent(stageReport.stage)}/index.html`,
        summary: readSerenitySummary(stageReport.directory),
      });
    }
  }

  fs.writeFileSync(path.join(target, 'index.html'), overviewPage(collected));
  return collected;
}

function readSerenitySummary(directory: string): SerenitySummary | undefined {
  try {
    return JSON.parse(fs.readFileSync(path.join(directory, 'summary.json'), 'utf8')) as SerenitySummary;
  } catch {
    return undefined;
  }
}

/** Static overview page: one tile per project × stage. */
export function overviewPage(reports: CollectedReport[], generated = new Date()): string {
  const projects = [...new Set(reports.map((report) => report.project))];
  const sections = projects
    .map((project) => {
      const tiles = reports
        .filter((report) => report.project === project)
        .map(tile)
        .join('\n');
      return `<section><h2>${escape(project)}</h2><div class="tiles">${tiles}</div></section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>COVA reports</title>
<style>
  :root { color-scheme: light dark; --ok: #1a7f37; --fail: #cf222e; --warn: #9a6700; --muted: #6e7781; --line: #d0d7de; --accent: #0969da; }
  body { font: 15px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif; margin: 0; padding: 2rem; max-width: 1100px; }
  h1 { margin: 0 0 .25rem; font-size: 1.6rem; }
  h2 { margin: 2rem 0 .75rem; font-size: 1.15rem; }
  .muted { color: var(--muted); }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 1rem; }
  a.tile { display: block; text-decoration: none; color: inherit; border: 1px solid var(--line); border-left: 6px solid var(--muted); border-radius: 8px; padding: .9rem 1rem; }
  a.tile:hover { border-color: var(--accent); }
  a.tile.ok { border-left-color: var(--ok); }
  a.tile.fail { border-left-color: var(--fail); }
  .stage { font-weight: 600; font-size: 1.05rem; }
  .rate { float: right; font-weight: 600; }
  .ok .rate { color: var(--ok); } .fail .rate { color: var(--fail); }
  .counts { margin: .35rem 0; }
  .counts span { margin-right: .6rem; }
  .failed { color: var(--fail); } .flaky { color: var(--warn); }
  footer { margin-top: 3rem; font-size: .85rem; }
</style>
</head>
<body>
<h1>COVA reports</h1>
<div class="muted">Serenity/JS reports per project and stage, each with its own history. Generated ${escape(generated.toISOString().replace('T', ' ').slice(0, 16))} UTC.</div>
${sections || '<p>No reports found. Run <code>cova run</code> first.</p>'}
<footer class="muted">Open a tile for the full report: test results, screenshots, HTTP requests, history, trends and flaky tests. Help: <code>npx cova docs reports</code></footer>
</body>
</html>
`;
}

function tile(report: CollectedReport): string {
  const totals = report.summary?.latestRun?.totals;
  const failed = (totals?.failed ?? 0) + (totals?.error ?? 0) + (totals?.compromised ?? 0);
  const flaky = report.summary?.consistency?.flaky?.length ?? 0;
  const status = !totals ? '' : failed > 0 ? 'fail' : 'ok';
  const rate = report.summary?.scores?.passRate;
  const run = report.summary?.latestRun;
  const details = totals
    ? `<div class="counts"><span>✔ ${totals.passed ?? 0} passed</span>${failed > 0 ? `<span class="failed">✘ ${failed} failed</span>` : ''}${flaky > 0 ? `<span class="flaky">⚠ ${flaky} flaky</span>` : ''}${totals.skipped ? `<span class="muted">${totals.skipped} skipped</span>` : ''}</div>`
    : '<div class="counts muted">no summary</div>';
  const last = run ? `last run ${escape(run.label ?? run.timestamp ?? '')}` : '';
  const count = report.summary?.runs;
  const runs = count ? ` · ${count} ${count === 1 ? 'run' : 'runs'} in history` : '';
  return `<a class="tile ${status}" href="${report.link}"><span class="stage">${escape(report.stage)}</span>${rate !== undefined ? `<span class="rate">${rate}%</span>` : ''}${details}<div class="muted">${last}${runs}</div></a>`;
}

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}
