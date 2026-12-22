import path from 'node:path';

/** Folder of all reports and artifacts of a project, relative to its root: `target`. */
export const OUTPUT_DIR = 'target';

/** When Playwright records a trace, unless a project's `use.trace` or `--trace` says otherwise. */
export const DEFAULT_TRACE = 'on-first-retry';

/**
 * Whether a stage records no traces and videos: production, and shared stages where AI agents have to ask. For one
 * diagnosis `cova run -- --trace on` still records one.
 */
export const isProtected = (environment: { ai: string; production?: boolean }): boolean =>
  environment.production === true || environment.ai !== 'auto';

/**
 * Name of the output folder of one run: the stage (`int`), or all stages of the run joined with `+`
 * (`int+abn`) when Playwright runs several stages at once. `cova run` always runs one stage at a time.
 */
export function stageFolder(stages: string[]): string {
  if (stages.length === 0) {
    throw new Error('stageFolder() needs at least one stage');
  }
  return stages.join('+');
}

/**
 * Where a run writes its reports and artifacts, one folder per stage so every stage keeps its own history:
 *
 * ```
 * target/<stage>/serenity-report/      Serenity/JS HTML report with history (test-runs/)
 * target/<stage>/playwright-report/    Playwright HTML report with traces
 * target/<stage>/junit/results.xml     JUnit XML for CI
 * target/<stage>/results.json          Playwright JSON results (summary of `cova run`)
 * target/<stage>/test-results/         screenshots, videos, traces of single tests
 * ```
 */
export function stageOutput(outputDir: string, stages: string[] | string) {
  const root = path.join(outputDir, stageFolder(Array.isArray(stages) ? stages : [stages]));
  return {
    root,
    serenityReport: path.join(root, 'serenity-report'),
    playwrightReport: path.join(root, 'playwright-report'),
    junit: path.join(root, 'junit', 'results.xml'),
    results: path.join(root, 'results.json'),
    testResults: path.join(root, 'test-results'),
  };
}

export type StageOutput = ReturnType<typeof stageOutput>;
