import fs from 'node:fs';
import path from 'node:path';

import { CliError } from '@comdirect-qa/cova-engine/output.js';
import type { StudioServices } from './api.js';
import { claimInstance } from './instance.js';
import { eventLogger, type Log, openLog } from './log.js';
import { type Display, practiceLauncher } from './practice/launch.js';
import { type Practice, practiceRoot, startPractice } from './practice/index.js';
import { workspaceServices } from './services.js';
import { startStudioServer, type StudioServer } from './server.js';
import { style } from '@comdirect-qa/cova-engine/ui/theme.js';
import { findWorkspace, type Workspace } from '@comdirect-qa/cova-engine/workspace.js';
import { openInBrowser } from '@comdirect-qa/cova-engine/commands/docs.js';
import {
  onStopSignals,
  openAppWindow,
  openDetachedWindow,
  practiceWindowProfile,
  serveUntilStopped,
} from './window.js';

/**
 * Where the built web app is: bundled with this package (`<package>/studio`), or – in the COVA repository –
 * `packages/studio/dist`.
 */
export function findStudio(cwd = process.cwd()): string | undefined {
  const candidates = [path.resolve(import.meta.dirname, '..', 'studio')];
  const workspace = findWorkspace(cwd);
  if (workspace) {
    candidates.push(path.join(workspace.root, 'packages', 'studio', 'dist'));
  }
  return candidates.find((candidate) => fs.existsSync(path.join(candidate, 'index.html')));
}

/** Starts COVA Studio for the workspace of `cwd` without blocking – for `cova app` and for tests. */
export async function startStudio(
  version: string,
  {
    cwd = process.cwd(),
    port,
    log = () => {},
    demo = false,
    display = { open: false, window: false },
    quit = () => {},
  }: {
    cwd?: string;
    port?: number;
    log?: Log;
    demo?: boolean;
    /** How a practice mode started from this Studio shows itself. */
    display?: Display;
    /** Ends this Studio – for "End practice". */
    quit?: () => void;
  } = {},
): Promise<StudioServer> {
  const workspace = findWorkspace(cwd);
  if (!workspace) {
    throw new CliError('No COVA workspace here. Run "cova app" inside the COVA repository.');
  }
  const root = findStudio(cwd);
  if (!root) {
    throw new CliError(
      'COVA Studio is not built. In the COVA repository run "npm run build -w @comdirect-qa/cova-studio".',
    );
  }
  const logEvent = eventLogger(log);
  const practice = demo ? await startPractice(workspace.root) : undefined;
  const server = startStudioServer({
    root,
    onError: (error, request) => log(`error in ${request}: ${error.stack ?? error.message}`),
    services: (hub) => {
      const publish = (type: string, data: unknown) => {
        logEvent(type, data);
        hub.publish(type, data);
      };
      return practice
        ? practiceServices(practice, version, publish, quit)
        : realServices(workspace, version, publish, display);
    },
    port,
  });
  // a port that is taken: nothing would close the simulated services
  server.catch(() => practice?.close());
  return server;
}

/** The services on the real workspace, which can start the practice mode next to it. */
function realServices(
  workspace: Workspace,
  version: string,
  publish: (type: string, data: unknown) => void,
  display: Display,
): StudioServices {
  const services = workspaceServices(workspace, version, publish, undefined, { sync: true });
  const launcher = practiceLauncher(workspace.root, display);
  return {
    ...services,
    practice: { start: () => launcher.start() },
    dispose: async () => {
      await Promise.all([services.dispose?.(), launcher.dispose()]);
    },
  };
}

/** How long the answer to "End practice" gets before the server closes its connections. */
const LAST_ANSWER_MS = 200;

/** The services of the practice mode: the same as always, on the practice workspace and without Git sync. */
function practiceServices(
  practice: Practice,
  version: string,
  publish: (type: string, data: unknown) => void,
  quit: () => void,
): StudioServices {
  const services = workspaceServices(practice.workspace, version, publish, practice.agents, {
    connections: practice.connections,
    practice: true,
  });
  return {
    ...services,
    practice: { end: () => void setTimeout(quit, LAST_ANSWER_MS) },
    dispose: async () => {
      await services.dispose?.();
      await practice.close();
    },
  };
}

/**
 * `cova app` (and `cova` without a command): serves COVA Studio on 127.0.0.1 and opens it in its own app window of
 * Edge or Chrome – no tabs, no address bar, like a desktop app. Closing the window stops the server; without such
 * a browser (or with `window: false`) the app opens in a normal tab and stops with Ctrl+C. When Studio already runs
 * for this workspace, that one is opened instead of a second one. With `demo`, it is the practice mode (decision 0012).
 */
export async function app(
  version: string,
  {
    open = !process.env.CI,
    port,
    window: asWindow = true,
    demo = false,
    onReady,
    onStop,
  }: {
    open?: boolean;
    port?: number;
    window?: boolean;
    demo?: boolean;
    /** Gets the sign-in link of the Studio that runs now. */
    onReady?: (loginUrl: string) => void;
    /** Gets the function that ends this Studio. */
    onStop?: (stop: () => void) => void;
  } = {},
): Promise<number> {
  const workspace = findWorkspace(process.cwd())?.root;
  // the practice mode has its own record and log, so it runs next to the real Studio
  const root = workspace && demo ? practiceRoot(workspace) : workspace;
  // a window that shares the profile of the real Studio would not be noticed when it closes
  const appWindow = demo ? { profile: practiceWindowProfile() } : {};
  const claim = root ? await claimInstance(root) : undefined;
  if (claim && 'running' in claim) {
    const { url, loginUrl } = claim.running;
    console.log(`${style.green('✔')} COVA Studio already runs: ${style.secondary(url)}`);
    if (!open) {
      console.log(style.dim(`Open this link to sign in (only on this machine): ${loginUrl}`));
    } else if (!asWindow || !openDetachedWindow(loginUrl, appWindow)) {
      openInBrowser(loginUrl);
    }
    onReady?.(loginUrl);
    return 0;
  }
  const lock = claim?.lock;
  const log = root ? openLog(root) : () => {};
  // also after a crash: the lock of a process that is gone would only cost the next start a check
  process.once('exit', () => lock?.release());

  let quit = () => {};
  let server: StudioServer;
  try {
    server = await startStudio(version, {
      port,
      log,
      demo,
      display: { open, window: asWindow },
      quit: () => quit(),
    });
  } catch (error) {
    lock?.release();
    throw error;
  }
  lock?.publish(server.port, server.token);
  log(`COVA Studio ${version} started on ${server.url} (Node.js ${process.version}, ${process.platform})`);
  const window = open && asWindow ? openAppWindow(server.loginUrl, appWindow) : undefined;
  console.log(
    `${style.green('✔')} COVA Studio: ${style.secondary(server.url)}  ${style.dim(
      window ? '(close the window or press Ctrl+C to stop)' : '(Ctrl+C to stop)',
    )}`,
  );
  if (demo) {
    console.log(
      style.dim('Practice mode: invented tickets, simulated Jira, Confluence, Octane and Jenkins.'),
    );
  }
  if (open && !window) {
    openInBrowser(server.loginUrl);
  } else if (!open) {
    console.log(style.dim(`Open this link to sign in (only on this machine): ${server.loginUrl}`));
  }

  const stopped = serveUntilStopped(
    server,
    window,
    (message) => console.log(style.dim(message)),
    (stop) => {
      quit = stop;
      onStopSignals(stop);
      onStop?.(stop);
    },
  );
  onReady?.(server.loginUrl);
  const code = await stopped;
  lock?.release();
  log('COVA Studio stopped');
  return code;
}
