import path from 'node:path';

import type { EnvironmentDefinition } from '@comdirect-qa/cova-core';
import { Box, Text, useApp, useInput, useWindowSize } from 'ink';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { agentNames, agents } from '../../commands/agent.js';
import { docTopics } from '../../commands/docs.js';
import { projectOverview } from '../../commands/list.js';
import { isUserError } from '../../output.js';
import { loadEnvironments } from '../../project.js';
import { fitStages } from '../../runProjects.js';
import { productionStages } from '../../ui/guard.js';
import { Cancelled } from '../../ui/prompts.js';
import { style } from '../../ui/theme.js';
import { EmbeddedContext } from '../components/Embedded.js';
import { entriesOf, type MenuEntry, menuSections } from '../menu/model.js';
import { Header, screenOf, Sidebar, SIDEBAR_WIDTH, StatusBar } from './chrome.js';
import { type ConsoleControl, passThroughConsole } from './console.js';
import { type AppApi, AppContext } from './context.js';
import type { Choice } from './form/model.js';
import * as model from './model.js';
import { ConfirmDialog, HelpDialog, Palette, PickList } from './overlays.js';
import type { PaletteItem } from './palette.js';
import { rememberedRun } from './runs.js';
import { ScreenBoundary } from './ScreenBoundary.js';
import { Screen } from './screens/index.js';
import { openDocs } from './screens/Docs.js';
import type { AppStore } from './store.js';

/** Smallest terminal the layout fits in. */
export const MIN_COLUMNS = 80;
export const MIN_ROWS = 20;

/** Waits for one key on the real terminal (after a child process had it), so its last output can be read. */
function waitForKey(): Promise<void> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    stdin.setRawMode(true);
    stdin.resume();
    stdin.once('data', () => {
      stdin.setRawMode(false);
      stdin.pause();
      resolve();
    });
  });
}

function useAppApi(
  store: AppStore,
  version: string,
  consoleControl: ConsoleControl,
  cleanups: Array<() => void>,
): AppApi {
  const { exit, suspendTerminal } = useApp();
  const abort = useRef<AbortController | undefined>(undefined);

  return useMemo(() => {
    const toast: AppApi['toast'] = (text, tone = 'info') =>
      store.set((state) => model.setToast(state, { text, tone }));

    const fail = (error: unknown) => {
      if (error instanceof Cancelled) {
        return;
      }
      if (isUserError(error)) {
        toast(error.message.split('\n')[0]!, 'error');
        store.set((state) => model.appendLog(state, style.red(error.message)));
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      toast(`Unexpected error: ${message} (details in Messages, m)`, 'error');
      store.set((state) =>
        model.appendLog(state, style.red(error instanceof Error ? (error.stack ?? message) : message)),
      );
    };

    const api: AppApi = {
      store,
      version,
      navigate: (route) => store.set((state) => model.navigate(state, route)),
      startRun: (projects, options) => store.set((state) => model.startRun(state, projects, options)),
      focusMenu: () => store.set(model.focusMenu),
      toast,
      confirm: (request) =>
        new Promise((resolve) =>
          store.set((state) =>
            model.openOverlay(state, {
              kind: 'confirm',
              request: {
                ...request,
                resolve: (answer) => {
                  store.set(model.closeOverlay);
                  resolve(answer);
                },
              },
            }),
          ),
        ),
      async task(label, work) {
        if (store.get().busy) {
          toast(`${store.get().busy} – one task at a time.`, 'warn');
          return undefined;
        }
        const controller = new AbortController();
        abort.current = controller;
        store.set((state) => model.setToast(model.setBusy(state, label), undefined));
        try {
          return await work(controller.signal);
        } catch (error) {
          fail(error);
          return undefined;
        } finally {
          abort.current = undefined;
          store.set((state) => model.setBusy(state, undefined));
        }
      },
      interrupt() {
        if (abort.current && !abort.current.signal.aborted) {
          abort.current.abort();
          toast('Stopping …', 'warn');
        }
      },
      async terminal(label, work) {
        let result: Awaited<ReturnType<typeof work>> | undefined;
        let problem: unknown;
        const keepAlive = () => {}; // Ctrl+C in the child must not end cova
        store.set((state) => model.setBusy(state, label));
        try {
          await suspendTerminal(async () => {
            consoleControl.pause();
            process.on('SIGINT', keepAlive);
            try {
              console.log(
                `\n${style.accent('◆')} ${style.bold(label)} ${style.dim('– cova waits until it is done')}\n`,
              );
              result = await work();
            } catch (error) {
              problem = error;
              if (!(error instanceof Cancelled)) {
                console.log(style.red(`\n${error instanceof Error ? error.message : String(error)}`));
              }
            } finally {
              if (process.stdin.isTTY) {
                console.log(style.dim('\nPress any key to return to cova …'));
              }
              await waitForKey();
              process.off('SIGINT', keepAlive);
              consoleControl.resume();
            }
          });
        } finally {
          store.set((state) => model.setBusy(state, undefined));
        }
        if (problem) {
          fail(problem);
          return undefined;
        }
        return result;
      },
      async capture(work) {
        const { value, lines, error } = await consoleControl.collect(work);
        if (error && !(error instanceof Cancelled)) {
          return {
            lines,
            error: error instanceof Error ? error.message : String(error),
          };
        }
        return { value, lines };
      },
      async guardProduction(projects, stage) {
        let stages: string[];
        try {
          // each project with its own stages – the run leaves out the stages a project does not have
          const fitted = await fitStages(projects, stage);
          const found = await Promise.all(
            fitted.projects.map((project) =>
              productionStages([project.root], fitted.stages ? fitted.stages[project.name] : stage),
            ),
          );
          stages = [...new Set(found.flat())];
        } catch (error) {
          fail(error);
          return false;
        }
        if (stages.length === 0) {
          return true;
        }
        const list = stages.join(',');
        return api.confirm({
          title: 'Production',
          danger: true,
          message: `${style.bold(list)} ${stages.length > 1 ? 'are production stages' : 'is a production stage'}: real customers, real data. Only tests allowed there will run.`,
          expect: list,
        });
      },
      async overview(project, { refresh = false } = {}) {
        const known = store.get().overviews[project.name];
        if (known && !refresh) {
          return known;
        }
        const overview = await projectOverview(project);
        store.set((state) => model.addOverview(state, overview));
        return overview;
      },
      onExit: (cleanup) => void cleanups.push(cleanup),
      exit(code = 0) {
        store.set((state) => ({ ...state, exit: { code } }));
        exit();
      },
    };
    return api;
  }, [store, version, consoleControl, cleanups, exit, suspendTerminal]);
}

/** Stages of the projects, for the stage picker. */
async function stagesOf(projects: Array<{ root: string }>): Promise<EnvironmentDefinition[]> {
  const all = (
    await Promise.all(projects.map((project) => loadEnvironments(project.root).catch(() => [])))
  ).flat();
  return [...new Map(all.map((environment) => [environment.name, environment])).values()];
}

/**
 * The cova app: header, menu, the open screen and a status bar – one screen at a time, one task at a time.
 */
export function App({
  store,
  version,
  consoleControl = passThroughConsole,
  cleanups = [],
}: {
  store: AppStore;
  version: string;
  consoleControl?: ConsoleControl;
  cleanups?: Array<() => void>;
}) {
  const api = useAppApi(store, version, consoleControl, cleanups);
  const { columns, rows } = useWindowSize();
  const state = useSyncExternalStore(store.subscribe, store.get);
  const projects = useMemo(() => model.allProjects(state), [state.selection]);
  const remembered = useMemo(() => rememberedRun(projects), [projects, state.runs, state.lastRun]);
  const sections = useMemo(() => menuSections({ lastCommand: remembered?.command }), [remembered]);
  const entries = entriesOf(sections);
  const [stageOptions, setStageOptions] = useState<Choice[]>();

  const tooSmall = columns < MIN_COLUMNS || rows < MIN_ROWS;
  const contentWidth = Math.max(20, columns - SIDEBAR_WIDTH - 5);
  const contentHeight = Math.max(5, rows - 4);

  // the toast goes away after a while
  useEffect(() => {
    if (!state.toast) {
      return;
    }
    const toast = state.toast;
    const timer = setTimeout(
      () => store.set((current) => (current.toast === toast ? model.setToast(current, undefined) : current)),
      6000,
    );
    return () => clearTimeout(timer);
  }, [state.toast, store]);

  // the stage picker needs the stages of the project(s)
  useEffect(() => {
    if (state.overlay?.kind !== 'stage') {
      return;
    }
    let cancelled = false;
    const scoped = model.scopedProject(state);
    stagesOf(scoped ? [scoped] : projects).then((environments) => {
      if (!cancelled) {
        setStageOptions([
          { value: '', label: 'default stage', hint: 'the first stage of each project' },
          ...environments.map((environment) => ({
            value: environment.name,
            label: environment.production ? `${environment.name} (production)` : environment.name,
            hint: environment.description,
            danger: environment.production,
          })),
        ]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [state.overlay?.kind]);

  const choose = (entry: MenuEntry) => {
    store.set((current) => ({ ...current, menuCursor: entries.indexOf(entry) }));
    if (entry.action === 'exit') {
      api.exit(0);
    } else if (entry.action === 'repeat') {
      if (remembered) {
        api.startRun(remembered.projects, remembered.options);
      }
    } else {
      const id = screenOf[entry.action];
      if (id && id !== 'live') {
        api.navigate({ id });
      }
    }
  };

  const paletteItems = useMemo((): PaletteItem[] => {
    const items: PaletteItem[] = entries
      .filter((entry) => entry.action !== 'exit')
      .map((entry) => ({
        id: `menu:${entry.action}`,
        label: entry.label,
        command: entry.command,
        group: 'Open',
      }));
    items.push(
      { id: 'scope:project', label: 'Choose project', group: 'Session' },
      { id: 'scope:stage', label: 'Choose stage', group: 'Session' },
      ...Object.entries(docTopics).map(([topic, { title }]) => ({
        id: `docs:${topic}`,
        label: title,
        command: `cova docs ${topic}`,
        group: 'Docs',
      })),
      ...agentNames.map((name) => ({
        id: `agent:${name}`,
        label: agents[name].title,
        command: `cova ai ${agents[name].shortcut}`,
        group: 'AI',
      })),
      { id: 'help', label: 'Keys and help', group: 'App' },
      { id: 'exit', label: 'Exit cova', group: 'App' },
    );
    return items;
  }, [entries]);

  const runPaletteItem = (id: string) => {
    store.set(model.closeOverlay);
    const [kind, name] = id.split(':') as [string, string | undefined];
    if (kind === 'menu') {
      const entry = entries.find((candidate) => candidate.action === name);
      if (entry) {
        choose(entry);
      }
    } else if (id === 'scope:project') {
      store.set((current) => model.openOverlay(current, { kind: 'project' }));
    } else if (id === 'scope:stage') {
      store.set((current) => model.openOverlay(current, { kind: 'stage' }));
    } else if (kind === 'docs') {
      void openDocs(api, name);
    } else if (kind === 'agent') {
      store.set((current) => model.setScreenState(current, 'agent.values', { agent: name }));
      api.navigate({ id: 'agent' });
    } else if (id === 'help') {
      store.set((current) => model.openOverlay(current, { kind: 'help' }));
    } else if (id === 'exit') {
      api.exit(0);
    }
  };

  useInput(
    (input, key) => {
      if (key.ctrl && input === 'c') {
        if (store.get().busy) {
          api.interrupt();
        } else {
          api.exit(0);
        }
        return;
      }
      if (tooSmall) {
        if (input === 'q') {
          api.exit(0);
        }
        return;
      }
      if (key.ctrl && input === 'p') {
        store.set((current) => model.openOverlay(current, { kind: 'palette' }));
        return;
      }
      if (state.focus !== 'menu' || state.busy) {
        return;
      }
      if (key.upArrow) {
        store.set((current) => model.moveMenu(current, -1, entries.length));
      } else if (key.downArrow) {
        store.set((current) => model.moveMenu(current, 1, entries.length));
      } else if (key.return) {
        const entry = entries[state.menuCursor];
        if (entry) {
          choose(entry);
        }
      } else if (key.tab || key.rightArrow) {
        store.set(model.focusContent);
      } else if (input === '?') {
        store.set((current) => model.openOverlay(current, { kind: 'help' }));
      } else if (input === ':') {
        store.set((current) => model.openOverlay(current, { kind: 'palette' }));
      } else if (input === 'P') {
        store.set((current) => model.openOverlay(current, { kind: 'project' }));
      } else if (input === 'S') {
        store.set((current) => model.openOverlay(current, { kind: 'stage' }));
      } else if (input) {
        const entry = entries.find((candidate) => candidate.key === input);
        if (entry) {
          choose(entry);
        }
      }
    },
    { isActive: !state.overlay },
  );

  const context = useMemo(
    () => ({ api, size: { width: contentWidth, height: contentHeight } }),
    [api, contentWidth, contentHeight],
  );

  if (tooSmall) {
    return (
      <Box flexDirection="column" width={columns} height={rows} justifyContent="center" alignItems="center">
        <Text>{style.accent(style.bold('COVA'))}</Text>
        <Text>
          The window is too small ({columns}×{rows}) – cova needs at least {MIN_COLUMNS}×{MIN_ROWS}.
        </Text>
        <Text>{style.dim('Enlarge it, or press q to quit.')}</Text>
      </Box>
    );
  }

  const overlay = state.overlay;
  const closeOverlay = () => store.set(model.closeOverlay);
  const overlayRows = Math.max(3, contentHeight - 8);

  return (
    <AppContext.Provider value={context}>
      <Box flexDirection="column" width={columns} height={rows}>
        <Header version={version} width={columns} />
        <Box
          flexDirection="row"
          borderStyle="round"
          borderColor={state.focus === 'menu' ? 'gray' : 'cyan'}
          height={rows - 2}
          width={columns}
        >
          <Box
            borderStyle="single"
            borderTop={false}
            borderBottom={false}
            borderLeft={false}
            borderColor="gray"
          >
            <Sidebar sections={sections} height={contentHeight} />
          </Box>
          <Box
            flexDirection="column"
            paddingX={1}
            width={contentWidth + 2}
            height={contentHeight}
            overflow="hidden"
          >
            {overlay?.kind === 'help' ? <HelpDialog onClose={closeOverlay} /> : null}
            {overlay?.kind === 'palette' ? (
              <Palette
                items={paletteItems}
                rows={overlayRows}
                onRun={runPaletteItem}
                onClose={closeOverlay}
              />
            ) : null}
            {overlay?.kind === 'project' ? (
              <PickList
                title="Project of this session"
                rows={overlayRows}
                initial={state.scope.project ?? ''}
                options={[
                  { value: '', label: 'all projects', hint: 'screens ask when they need one' },
                  ...projects.map((project) => ({
                    value: project.name,
                    label: project.name,
                    hint: project.description ?? path.relative(process.cwd(), project.root),
                  })),
                ]}
                onPick={(value) =>
                  store.set((current) => model.closeOverlay(model.setProject(current, value || undefined)))
                }
                onClose={closeOverlay}
              />
            ) : null}
            {overlay?.kind === 'stage' ? (
              stageOptions ? (
                <PickList
                  title="Stage of this session"
                  rows={overlayRows}
                  initial={state.scope.stage ?? ''}
                  options={stageOptions}
                  onPick={(value) =>
                    store.set((current) => model.closeOverlay(model.setStage(current, value || undefined)))
                  }
                  onClose={closeOverlay}
                />
              ) : (
                <Text>{style.dim('Reading stages …')}</Text>
              )
            ) : null}
            {overlay?.kind === 'confirm' ? (
              <ConfirmDialog request={overlay.request} onAnswer={overlay.request.resolve} />
            ) : null}
            <Box display={overlay ? 'none' : 'flex'} flexDirection="column" flexGrow={1}>
              <EmbeddedContext.Provider value={{ active: state.focus === 'content' && !overlay }}>
                <ScreenBoundary
                  screen={state.route.id === 'live' ? `live.${state.route.run.id}` : state.route.id}
                  onBack={api.focusMenu}
                  onError={(error) => {
                    store.set((current) => model.appendLog(current, error.stack ?? error.message));
                    api.toast(error.message, 'error');
                  }}
                >
                  <Screen route={state.route} />
                </ScreenBoundary>
              </EmbeddedContext.Provider>
            </Box>
          </Box>
        </Box>
        <StatusBar width={columns} />
      </Box>
    </AppContext.Provider>
  );
}
