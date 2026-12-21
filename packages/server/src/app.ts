import fs from 'node:fs';
import path from 'node:path';

import { CliError } from '@comdirect-qa/cova-engine/output.js';
import { workspaceServices } from './services.js';
import { startStudioServer, type StudioServer } from './server.js';
import { style } from '@comdirect-qa/cova-engine/ui/theme.js';
import { findWorkspace } from '@comdirect-qa/cova-engine/workspace.js';
import { openInBrowser } from '@comdirect-qa/cova-engine/commands/docs.js';
import { openAppWindow, serveUntilStopped } from './window.js';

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
  { cwd = process.cwd(), port }: { cwd?: string; port?: number } = {},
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
  return startStudioServer({
    root,
    services: (hub) =>
      workspaceServices(workspace, version, (type, data) => hub.publish(type, data), undefined, {
        sync: true,
      }),
    port,
  });
}

/**
 * `cova app` (and `cova` without a command): serves COVA Studio on 127.0.0.1 and opens it in its own app window of
 * Edge or Chrome – no tabs, no address bar, like a desktop app. Closing the window stops the server; without such
 * a browser (or with `window: false`) the app opens in a normal tab and stops with Ctrl+C.
 */
export async function app(
  version: string,
  {
    open = !process.env.CI,
    port,
    window: asWindow = true,
  }: { open?: boolean; port?: number; window?: boolean } = {},
): Promise<number> {
  const server = await startStudio(version, { port });
  const window = open && asWindow ? openAppWindow(server.loginUrl) : undefined;
  console.log(
    `${style.green('✔')} COVA Studio: ${style.secondary(server.url)}  ${style.dim(
      window ? '(close the window or press Ctrl+C to stop)' : '(Ctrl+C to stop)',
    )}`,
  );
  if (open && !window) {
    openInBrowser(server.loginUrl);
  } else if (!open) {
    console.log(style.dim(`Open this link to sign in (only on this machine): ${server.loginUrl}`));
  }

  return serveUntilStopped(server, window, (message) => console.log(style.dim(message)));
}
