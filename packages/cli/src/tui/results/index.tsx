import { render } from 'ink';

import type { ResultAction, RunRecord } from './model.js';
import { Results } from './Results.js';

export { collectRuns, type ResultAction, type RunRecord } from './model.js';
export { runLine } from './Results.js';

/** Shows the results view; resolves with the chosen action, or `undefined` when it was left with Esc / Ctrl+C. */
export async function showResults(runs: RunRecord[]): Promise<ResultAction | undefined> {
  let chosen: ResultAction | undefined;
  const instance = render(
    <Results
      runs={runs}
      onDone={(result) => {
        chosen = result?.value;
      }}
    />,
    { exitOnCtrlC: false, patchConsole: false },
  );
  await instance.waitUntilExit();
  return chosen;
}
