import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import { killTree } from '../src/killTree.js';

describe('killTree', () => {
  const child = () => ({ pid: 42, exitCode: null as number | null, kill: vi.fn(() => true) });

  it('ends the whole tree on Windows, and the process itself where taskkill is blocked', () => {
    const running = child();
    const killer = new EventEmitter();
    const run = vi.fn(() => killer);
    killTree(running, 'win32', run as never);
    expect(run).toHaveBeenCalledWith('taskkill', ['/PID', '42', '/T', '/F'], expect.anything());
    expect(running.kill).not.toHaveBeenCalled();
    killer.emit('error', new Error('blocked'));
    expect(running.kill).toHaveBeenCalledTimes(1);
  });

  it('sends a signal elsewhere and leaves a process alone that has ended', () => {
    const running = child();
    killTree(running, 'linux');
    expect(running.kill).toHaveBeenCalledTimes(1);
    const ended = { ...child(), exitCode: 0 };
    killTree(ended, 'linux');
    expect(ended.kill).not.toHaveBeenCalled();
  });
});
