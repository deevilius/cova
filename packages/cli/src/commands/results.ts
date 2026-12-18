import path from 'node:path';

import { ago, collectRuns, type RunRecord } from '../model/results.js';
import { formatDuration, heading, style, symbols } from '../ui/theme.js';
import type { ProjectInfo } from '../workspace.js';
import type { FailedTest } from './summary.js';

/** One line per test: icon, title, location and the first line of its error. */
function testLines(tests: FailedTest[], icon: string): string[] {
  return tests.flatMap((test) => [
    `    ${icon} ${test.title} ${style.dim(`${test.location} · ${test.project}`)}`,
    ...(test.error ? [`      ${style.dim(test.error)}`] : []),
  ]);
}

/** The last run per project × stage as text: counts, failed and flaky tests, and what to do next. */
export function formatResults(runs: RunRecord[], now = Date.now()): string {
  return runs
    .map((run) => {
      const { summary } = run;
      const outcome =
        summary.failed > 0
          ? style.red(`${symbols.fail} ${summary.failed} failed`)
          : style.green(`${symbols.ok} all passed`);
      const counts = [
        `${summary.passed} passed`,
        ...(summary.flaky ? [`${summary.flaky} flaky`] : []),
        ...(summary.skipped ? [`${summary.skipped} skipped`] : []),
        formatDuration(summary.duration),
        ago(run.finished, now),
      ].join(' · ');
      const where = `-p ${run.project.name} -s ${run.stage}`;
      const next = [
        ...(summary.failed ? [`cova run ${where} --last-failed`] : []),
        ...(run.reports.serenity ? [`cova report ${where}`] : []),
        ...(run.reports.playwright ? [`cova report ${where} --playwright`] : []),
      ];
      return [
        `${heading(`${run.project.name} · ${run.stage}`)} ${outcome} ${style.dim(counts)}`,
        ...testLines(summary.failures, style.red(symbols.fail)),
        ...testLines(summary.flakes, style.yellow(symbols.flaky)),
        ...(next.length ? [style.dim(`    ${symbols.arrow} ${next.join('   ')}`)] : []),
      ].join('\n');
    })
    .join('\n\n');
}

/** `cova results`: the last runs of the projects as text or JSON. */
export function printResults(projects: ProjectInfo[], { json = false }: { json?: boolean } = {}): number {
  const runs = collectRuns(projects);
  if (json) {
    console.log(
      JSON.stringify(
        runs.map((run) => ({
          project: run.project.name,
          root: path.relative(process.cwd(), run.project.root) || '.',
          stage: run.stage,
          finished: new Date(run.finished).toISOString(),
          reports: run.reports,
          summary: run.summary,
        })),
        null,
        2,
      ),
    );
    return 0;
  }
  if (runs.length === 0) {
    console.log(`No results yet – run tests first (${style.secondary('cova run')}).`);
    return 0;
  }
  console.log(formatResults(runs));
  console.log(
    style.dim(
      `\nTraces, debugging and the whole history: COVA Studio (${style.secondary('cova app')}) → Results.`,
    ),
  );
  return 0;
}
