import { type ChildProcess, spawn } from 'node:child_process';

/**
 * Stops a child process with everything it started. On Windows `child.kill()` ends only the process itself, so the
 * Playwright workers and their browsers would stay: `taskkill /T` ends the whole tree. Elsewhere the child gets a
 * SIGTERM and Playwright closes its own workers.
 */
export function killTree(
  child: Pick<ChildProcess, 'pid' | 'kill' | 'exitCode'>,
  platform: NodeJS.Platform = process.platform,
  run: typeof spawn = spawn,
): void {
  if (child.exitCode !== null) {
    return;
  }
  if (platform !== 'win32' || child.pid === undefined) {
    child.kill();
    return;
  }
  const killer = run('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  // taskkill is part of Windows; where a policy blocks it, at least the process itself ends
  killer.on('error', () => child.kill());
}
