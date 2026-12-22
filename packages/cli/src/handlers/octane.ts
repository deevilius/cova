import type { OctaneTest } from '@comdirect-qa/cova-integrations';

import { scanLibrary } from '@comdirect-qa/cova-engine/commands/library.js';
import { bold, CliError, dim, fail, info, ok, warn } from '@comdirect-qa/cova-engine/output.js';
import { loadEnvironments } from '@comdirect-qa/cova-engine/project.js';
import { Connections } from '@comdirect-qa/cova-engine/quality/connections.js';
import { pushPlan, pushResults } from '@comdirect-qa/cova-engine/quality/octane.js';
import { readReport, reportTests } from '@comdirect-qa/cova-engine/quality/results.js';
import { findWorkspace, usesOctane } from '@comdirect-qa/cova-engine/workspace.js';
import type { CommandHandler } from './context.js';

/**
 * `cova octane push`: the results of the last run of a stage (`target/<stage>/results.json`) to Octane – one run per
 * library case, on the automated Octane test of the case. Only on Jenkins (`CI` set): results reach Octane from the
 * pipeline, never from a workstation. `--dry-run` shows what would be sent.
 */
export const octaneCommand: CommandHandler = async ({ values, project: chooseProject, firstStage }) => {
  const project = await chooseProject();
  if (!usesOctane(project)) {
    info(`${project.name} is not connected to Octane – nothing to send.`);
    return 0;
  }
  const stage = firstStage ?? (await loadEnvironments(project.root))[0]?.name;
  if (!stage) {
    throw new CliError(`${project.name} has no stage.`);
  }
  const read = readReport(project.root, stage);
  if (!read) {
    throw new CliError(
      `No results of ${project.name} on ${stage}: target/${stage}/results.json is missing – run "cova run -s ${stage}" first.`,
    );
  }
  const library = scanLibrary(project.root, project.name);
  const cases = new Map(library.cases.map((testCase) => [testCase.id, testCase]));
  const tests = reportTests(read.report);
  const named = tests.filter((test) => test.caseIds.length > 0);
  info(`${project.name} · ${stage}: ${tests.length} test results, ${named.length} name a library case`);
  if (named.length === 0) {
    warn('Nothing to send: no test names its case with testCase(…).');
    return 0;
  }
  if (!values['dry-run'] && !process.env.CI) {
    throw new CliError(
      'Results are written to Octane only from Jenkins (CI is not set). Use --dry-run to see what would be sent.',
    );
  }

  const root = findWorkspace(project.root)?.root ?? project.root;
  const octane = await new Connections({ root }).octane();
  try {
    const octaneTests = new Map<string, OctaneTest>();
    const ids = new Set(
      named.flatMap((test) =>
        test.caseIds.map((id) => cases.get(id)?.octane).filter((id): id is string => Boolean(id)),
      ),
    );
    for (const id of ids) {
      try {
        octaneTests.set(id, await octane.getTest(id));
      } catch (error) {
        warn(`Octane test ${id}: ${(error as Error).message}`);
      }
    }
    const plan = pushPlan(tests, cases, octaneTests, {
      ...(process.env.BUILD_URL ? { reportUrl: process.env.BUILD_URL } : {}),
    });
    for (const entry of plan.cases) {
      (entry.status === 'Failed' ? fail : ok)(`${entry.id} → Octane ${entry.octane}: ${entry.status}`, 2);
    }
    for (const reason of plan.skipped) {
      warn(reason, 2);
    }
    if (plan.runs.length === 0) {
      warn('Nothing to send to Octane.');
      return 0;
    }
    if (values['dry-run']) {
      info(dim(`--dry-run: ${plan.runs.length} run(s) not sent.`));
      return 0;
    }
    const sent = await octane.pushTestResults(
      pushResults(plan, {
        stage,
        project: project.name,
        ...(values.release ? { release: values.release } : {}),
      }),
    );
    const done = await octane.waitForTestResults(sent.id);
    if (done.status === 'failed') {
      fail(`Octane rejected the results ${done.id}: ${done.errorDetails ?? 'no details'}`);
      return 1;
    }
    (done.status === 'success' ? ok : warn)(
      `${bold(String(plan.runs.length))} run(s) in Octane (${done.status}${done.errorDetails ? `: ${done.errorDetails}` : ''})`,
    );
    return 0;
  } finally {
    await octane.signOut().catch(() => undefined);
  }
};
