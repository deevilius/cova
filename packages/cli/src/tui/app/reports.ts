import { type BackgroundReport, startReport } from '../../commands/report.js';
import type { ProjectInfo } from '../../workspace.js';
import type { AppApi } from './context.js';

type Kind = 'serenity' | 'playwright';

/** One server per kind: a new report replaces the last one (Playwright always uses the same port). */
const running = new Map<Kind, BackgroundReport>();
let cleanupRegistered = false;

/** Stops every report server – when cova ends. */
export function stopReports(): void {
  for (const server of running.values()) {
    server.child.kill();
  }
  running.clear();
}

/**
 * Opens the report of a project in the browser. The server runs in the background until cova ends, so nothing
 * waits for Ctrl+C; its output goes to Messages.
 */
export async function openReport(
  api: AppApi,
  project: ProjectInfo,
  stage: string | undefined,
  playwright: boolean,
): Promise<void> {
  const kind: Kind = playwright ? 'playwright' : 'serenity';
  const title = `${playwright ? 'Playwright' : 'Serenity/JS'} report of ${project.name}`;
  if (!cleanupRegistered) {
    cleanupRegistered = true;
    api.onExit(stopReports);
  }
  running.get(kind)?.child.kill();
  running.delete(kind);
  try {
    const server = await startReport(project.root, { env: stage, playwright }, (text) =>
      console.log(text.trimEnd()),
    );
    running.set(kind, server);
    server.child.on('exit', (code) => {
      if (running.get(kind) !== server) {
        return; // replaced or stopped by cova
      }
      running.delete(kind);
      if (code) {
        api.toast(`${title} ended with code ${code} – details under Messages (m).`, 'error');
      }
    });
    server.child.on('error', (error) => api.toast(`${title}: ${error.message}`, 'error'));
    api.toast(
      `${title} · ${server.stage} opens in your browser – the server runs until cova ends.`,
      'success',
    );
  } catch (error) {
    api.toast(error instanceof Error ? error.message : String(error), 'error');
  }
}
