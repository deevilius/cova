import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';

import type { TestCase } from '../src/commands/list.js';
import { TestBrowser } from '../src/tui/browser/TestBrowser.js';
import {
  buildRows,
  filterTests,
  locationArgs,
  selectionState,
  testId,
  toggle,
} from '../src/tui/browser/model.js';
import { commandLine } from '../src/runProjects.js';
import { stripAnsi } from '../src/ui/theme.js';

const test = (file: string, line: number, title: string, tags: string[] = []): TestCase => ({
  file,
  line,
  title,
  tags,
  projects: ['local-chromium'],
});

const tests = [
  test('web/cart.spec.ts', 8, 'Cart › lets a customer add a product', ['@smoke']),
  test('web/cart.spec.ts', 20, 'Cart › lets a customer remove a product'),
  test('web/login.spec.ts', 5, 'Login › rejects a locked out user', ['@smoke', '@security']),
  test('api/products.spec.ts', 3, 'Products API › lists products', ['@api']),
];

describe('test browser model', () => {
  it('filters by title, file and tag; all words must match', () => {
    expect(filterTests(tests, '').length).toBe(4);
    expect(filterTests(tests, 'REMOVE').map(testId)).toEqual(['web/cart.spec.ts:20']);
    expect(filterTests(tests, 'login').map(testId)).toEqual(['web/login.spec.ts:5']);
    expect(filterTests(tests, '@smo').map(testId)).toEqual(['web/cart.spec.ts:8', 'web/login.spec.ts:5']);
    expect(filterTests(tests, 'smoke,cart').map(testId)).toEqual(['web/cart.spec.ts:8']);
    expect(filterTests(tests, '@nope')).toEqual([]);
  });

  it('groups tests under their spec file', () => {
    expect(buildRows(tests).map((row) => (row.kind === 'file' ? row.file : `  ${row.test.line}`))).toEqual([
      'web/cart.spec.ts',
      '  8',
      '  20',
      'web/login.spec.ts',
      '  5',
      'api/products.spec.ts',
      '  3',
    ]);
  });

  it('toggles tests, a whole file at once, and reports the state of a file', () => {
    const cart = tests.slice(0, 2);
    let selected = toggle(new Set(), [tests[0]!]);
    expect(selectionState(selected, cart)).toBe('some');
    selected = toggle(selected, cart);
    expect(selectionState(selected, cart)).toBe('all');
    selected = toggle(selected, cart);
    expect(selectionState(selected, cart)).toBe('none');
  });

  it('turns the choice into Playwright arguments: whole files as paths, single tests as file:line', () => {
    expect(locationArgs(tests, tests)).toEqual([]);
    expect(locationArgs([tests[0]!, tests[1]!, tests[3]!], tests)).toEqual([
      'web/cart.spec.ts',
      'api/products.spec.ts',
    ]);
    expect(locationArgs([tests[1]!, tests[2]!], tests)).toEqual(['web/cart.spec.ts:20', 'web/login.spec.ts']);
  });

  it('shows the locations in the repeatable command line', () => {
    expect(commandLine(['saucedemo'], { env: 'int', extraArgs: ['web/cart.spec.ts:20'] })).toBe(
      'cova run -p saucedemo --stage int -- web/cart.spec.ts:20',
    );
  });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));
const lastFrame = (frames: string[]) => stripAnsi(frames.filter((frame) => frame.trim() !== '').at(-1) ?? '');

function browser() {
  const onDone = vi.fn();
  const view = render(
    <TestBrowser message="Which tests?" tests={tests} tags={[['@smoke', 2]]} onDone={onDone} />,
  );
  return { ...view, onDone };
}

describe('TestBrowser', () => {
  it('lists the files with their tests and the tags', async () => {
    const { frames } = browser();
    await settle();
    const frame = lastFrame(frames);
    expect(frame).toContain('4 tests of 4');
    expect(frame).toContain('Tags   @smoke 2');
    expect(frame).toMatch(/❯ ◻ web\/cart\.spec\.ts \(2\)/);
    expect(frame).toMatch(/◻ lets a customer add a product :8 @smoke/);
  });

  it('filters while typing, selects with Space and runs the selection with Enter', async () => {
    const { frames, stdin, onDone } = browser();
    await settle();
    for (const char of '@smoke') {
      stdin.write(char);
      await settle();
    }
    let frame = lastFrame(frames);
    expect(frame).toContain('Filter @smoke');
    expect(frame).toContain('2 tests of 4');
    expect(frame).not.toContain('remove a product');

    stdin.write('\u001B[B'); // down: first test of cart
    await settle();
    stdin.write(' ');
    await settle();
    expect(lastFrame(frames)).toContain('1 selected');

    stdin.write('\r');
    await settle();
    expect(onDone).toHaveBeenCalledWith({ value: [tests[0]] });
    frame = lastFrame(frames);
    expect(frame).toContain('Which tests? · 1 test');
  });

  it('selects all shown tests with Tab; Esc clears the filter, then cancels', async () => {
    const { frames, stdin, onDone } = browser();
    await settle();
    stdin.write('cart');
    await settle();
    stdin.write('\t');
    await settle();
    expect(lastFrame(frames)).toContain('2 selected');
    stdin.write('\u001B');
    await settle();
    expect(lastFrame(frames)).toContain('4 tests of 4');
    stdin.write('\u001B');
    await settle();
    expect(onDone).toHaveBeenCalledWith(undefined);
    expect(lastFrame(frames)).toContain('cancelled');
  });

  it('runs the file under the cursor when nothing is selected', async () => {
    const { stdin, onDone } = browser();
    await settle();
    stdin.write('\r');
    await settle();
    expect(onDone).toHaveBeenCalledWith({ value: tests.slice(0, 2) });
  });
});
