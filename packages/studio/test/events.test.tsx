import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOST_AFTER_MS, subscribe, useServerGone } from '../src/events';

class FakeEventSource {
  static all: FakeEventSource[] = [];
  closed = false;
  private readonly handlers = new Map<string, Array<(event: unknown) => void>>();
  constructor(readonly url: string) {
    FakeEventSource.all.push(this);
  }
  addEventListener(type: string, handler: (event: unknown) => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }
  emit(type: string, data: unknown = {}) {
    for (const handler of this.handlers.get(type) ?? []) {
      handler({ data: JSON.stringify(data) });
    }
  }
  close() {
    this.closed = true;
  }
}

beforeEach(() => {
  FakeEventSource.all = [];
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'locks');
});

describe('the event stream', () => {
  it('uses one stream for all listeners and closes it with the last one', () => {
    const task = vi.fn();
    const sync = vi.fn();
    const stopTask = subscribe('task', task);
    const stopSync = subscribe('sync', sync);
    expect(FakeEventSource.all).toHaveLength(1);
    FakeEventSource.all[0]!.emit('task', { a: 1 });
    expect(task).toHaveBeenCalledWith({ a: 1 });
    expect(sync).not.toHaveBeenCalled();
    stopTask();
    expect(FakeEventSource.all[0]!.closed).toBe(false);
    stopSync();
    expect(FakeEventSource.all[0]!.closed).toBe(true);
  });

  it('opens no stream while another tab holds it, and takes over when that tab is closed', () => {
    let grant: (() => unknown) | undefined;
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: (_name: string, _options: unknown, callback: () => unknown) => {
          grant = callback;
          return new Promise(() => {});
        },
      },
    });
    const channels: Array<{ onmessage?: (event: unknown) => void; postMessage: ReturnType<typeof vi.fn> }> =
      [];
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        onmessage?: (event: unknown) => void;
        postMessage = vi.fn();
        close() {}
        constructor() {
          channels.push(this);
        }
      },
    );
    const task = vi.fn();
    const stop = subscribe('task', task);
    expect(FakeEventSource.all).toHaveLength(0);
    channels[0]!.onmessage!({ data: { type: 'task', data: 'from the other tab' } });
    expect(task).toHaveBeenLastCalledWith('from the other tab');

    void grant!();
    expect(FakeEventSource.all).toHaveLength(1);
    FakeEventSource.all[0]!.emit('task', 'own');
    expect(task).toHaveBeenLastCalledWith('own');
    expect(channels[0]!.postMessage).toHaveBeenCalledWith({ type: 'task', data: 'own' });
    stop();
    expect(FakeEventSource.all[0]!.closed).toBe(true);
  });

  it('says that the server is gone after a while, and that it is back', () => {
    vi.useFakeTimers();
    function Gone() {
      return <p>{useServerGone() ? 'gone' : 'here'}</p>;
    }
    render(<Gone />);
    const source = FakeEventSource.all[0]!;
    act(() => source.emit('error'));
    screen.getByText('here');
    act(() => void vi.advanceTimersByTime(LOST_AFTER_MS));
    screen.getByText('gone');
    act(() => source.emit('open'));
    screen.getByText('here');
  });
});
