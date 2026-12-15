import { render } from 'ink';

import { MenuApp, type MenuStatus } from './MenuApp.js';
import type { MenuAction, MenuSection } from './model.js';

export { type MenuAction, type MenuContext, menuSections } from './model.js';
export type { MenuStatus } from './MenuApp.js';

/** Shows the main menu; resolves with the chosen action, or `undefined` when it was left with q, Esc or Ctrl+C. */
export async function chooseMenuAction(
  sections: MenuSection[],
  status: MenuStatus,
): Promise<MenuAction | undefined> {
  let chosen: MenuAction | undefined;
  const instance = render(
    <MenuApp
      sections={sections}
      status={status}
      onDone={(result) => {
        chosen = result?.value;
      }}
    />,
    { exitOnCtrlC: false, patchConsole: false },
  );
  await instance.waitUntilExit();
  return chosen;
}
