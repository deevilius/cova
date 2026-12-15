import { render } from 'ink';

import type { TestCase } from '../../commands/list.js';
import { TestBrowser } from './TestBrowser.js';

export { locationArgs } from './model.js';

/** Shows the test browser; resolves with the chosen tests, or `undefined` when it was left with Esc / Ctrl+C. */
export async function browseTests(options: {
  message: string;
  tests: TestCase[];
  tags: Array<[string, number]>;
}): Promise<TestCase[] | undefined> {
  let chosen: TestCase[] | undefined;
  const instance = render(
    <TestBrowser
      {...options}
      onDone={(result) => {
        chosen = result?.value;
      }}
    />,
    { exitOnCtrlC: false, patchConsole: false },
  );
  await instance.waitUntilExit();
  return chosen;
}
