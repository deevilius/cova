import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Whole command lines on the demo project of the repository (read only) and in a workspace of their own.

const mocks = vi.hoisted(() => ({
  debug: vi.fn(async () => 0),
  ui: vi.fn(async () => 0),
  codegen: vi.fn(async () => 0),
  runBrowser: vi.fn(async () => 4),
  runProjects: vi.fn(async (projects: object[]) => projects.map((project) => ({ project, exitCode: 1 }))),
  runCheck: vi.fn(async () => 0),
  runJiraCheck: vi.fn(async () => 0),
  report: vi.fn(async () => 0),
  app: vi.fn(async () => 0),
  confluence: {
    postComment: vi.fn(async () => 0),
    printComments: vi.fn(async () => 0),
    printPage: vi.fn(async () => 0),
    testConnection: vi.fn(async () => 0),
  },
  answers: [] as unknown[],
}));
vi.mock('@comdirect-qa/cova-engine/commands/debug.js', () => ({
  debug: mocks.debug,
  ui: mocks.ui,
  codegen: mocks.codegen,
}));
vi.mock('@comdirect-qa/cova-engine/commands/browser.js', () => ({ runBrowser: mocks.runBrowser }));
vi.mock('@comdirect-qa/cova-engine/commands/confluence.js', () => mocks.confluence);
vi.mock('@comdirect-qa/cova-engine/commands/check.js', () => ({ runCheck: mocks.runCheck }));
vi.mock('@comdirect-qa/cova-engine/commands/jiraCheck.js', () => ({ runJiraCheck: mocks.runJiraCheck }));
vi.mock('@comdirect-qa/cova-server/app.js', () => ({ app: mocks.app }));
vi.mock('@comdirect-qa/cova-engine/commands/report.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  report: mocks.report,
}));
vi.mock('@comdirect-qa/cova-engine/runProjects.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runProjects: mocks.runProjects,
}));
vi.mock('@comdirect-qa/cova-engine/ui/prompts.js', async (importOriginal) => {
  const ask = async ({ message }: { message: string }) => {
    if (mocks.answers.length === 0) {
      throw new Error(`Unexpected question: ${message}`);
    }
    return mocks.answers.shift();
  };
  return {
    ...(await importOriginal<object>()),
    loadPrompts: async () => ({
      select: ask,
      multiselect: ask,
      text: ask,
      confirm: ask,
      note: () => {},
      log: { warn: () => {} },
    }),
  };
});

const { main, runCli } = await import('../src/cli.js');
const { actions, chooseProjects, chooseStageReport } = await import('../src/interactive.js');
const { confirmOverwrite } = await import('../src/handlers/new.js');

let dir: string;
let output: string[];
beforeEach(() => {
  vi.clearAllMocks();
  mocks.answers.length = 0;
  output = [];
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-commands-'));
  for (const method of ['log', 'error', 'warn'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void output.push(args.join(' ')));
  }
});
afterEach(() => {
  expect(mocks.answers).toEqual([]);
  vi.restoreAllMocks();
  process.exitCode = undefined;
  fs.rmSync(dir, { recursive: true, force: true });
});

const cova = (line: string) => main([...line.split(' '), '--no-interactive']);
const text = () => output.join('\n');
/** A workspace with one project; the command runs in it. */
async function workspace(): Promise<string> {
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ workspaces: ['projects/*'] }));
  vi.spyOn(process, 'cwd').mockReturnValue(dir);
  await cova('new project shop --base-url https://shop.example.test/');
  return path.join(dir, 'projects', 'shop');
}

// starts Playwright to list the tests, which takes seconds on a busy computer
describe('the demo project', { timeout: 60_000 }, () => {
  it('is listed with its tests and stages', async () => {
    expect(await cova('list -p demo')).toBe(0);
    expect(text()).toContain('demo');
    output = [];
    expect(await cova('list -p demo --json')).toBe(0);
    expect(JSON.parse(text())).toHaveLength(1);
    output = [];
    expect(await cova('list -p demo --stages')).toBe(0);
    expect(text()).toContain('demo');
  });

  it('passes the check of its test artefacts, and shows its rules', async () => {
    expect(await cova('qa check -p demo')).toBe(0);
    expect(text()).toContain('demo: qa/ ok');
    output = [];
    expect(await cova('qa rules -p demo --json')).toBe(0);
    expect(JSON.parse(text())).toHaveLength(1);
    output = [];
    expect(await cova('qa rules -p demo')).toBe(0);
    expect(text()).toContain('demo');
  });

  it('is run, or only previewed', async () => {
    expect(await cova('run -p demo -s demo -t @smoke --dry-run')).toBe(0);
    expect(text()).toContain('nothing started');
    expect(mocks.runProjects).not.toHaveBeenCalled();
    expect(await cova('run -p demo -s demo -t @smoke')).toBe(1);
    expect(mocks.runProjects).toHaveBeenCalledWith(
      [expect.objectContaining({ name: 'demo' })],
      expect.objectContaining({ env: 'demo', tags: ['@smoke'] }),
    );
  });

  it('is not run with options that exclude each other, or without tests of the domain', async () => {
    await expect(cova('run -p demo --quarantined -t @smoke')).rejects.toThrow(/leave out --tag/);
    await expect(main(['run', '-p', 'demo', '--domain', 'cart', '--', 'a.spec.ts'])).rejects.toThrow(
      /Use either --domain or spec files/,
    );
    expect(mocks.runProjects).not.toHaveBeenCalled();
  });

  it('is debugged, recorded and opened in the UI mode', async () => {
    expect(await cova('debug spec/web/a.spec.ts -p demo -s demo')).toBe(0);
    expect(await cova('record /cart -p demo -s demo')).toBe(0);
    expect(await cova('ui -p demo -s demo')).toBe(0);
    const root = expect.stringMatching(/projects[\\/]demo$/);
    expect(mocks.debug).toHaveBeenCalledWith(
      root,
      expect.objectContaining({ env: 'demo', target: 'spec/web/a.spec.ts' }),
    );
    expect(mocks.codegen).toHaveBeenCalledWith(root, expect.objectContaining({ env: 'demo', path: '/cart' }));
    expect(mocks.ui).toHaveBeenCalledWith(root, expect.objectContaining({ env: 'demo' }));
  });

  it('opens its report, or collects the reports', async () => {
    expect(await cova('report -p demo -s demo --playwright')).toBe(0);
    expect(mocks.report).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ env: 'demo', playwright: true, chooseStage: undefined }),
    );
    expect(await main(['report', '-p', 'demo', '--collect', path.join(dir, 'all')])).toBe(0);
    expect(text()).toContain('collected');
  });

  it('must be named when there are several projects', async () => {
    await expect(cova('ui')).rejects.toThrow(/Several projects found – choose with -p/);
  });
});

describe('commands for other systems', () => {
  it('reads and comments Confluence pages', async () => {
    expect(await cova('confluence test')).toBe(0);
    expect(await cova('confluence page 123 --json')).toBe(0);
    expect(await cova('confluence comments 123')).toBe(0);
    expect(await cova('confluence comment 123 --file a.md --yes')).toBe(0);
    expect(mocks.confluence.printPage).toHaveBeenCalledWith('123', { json: true });
    expect(mocks.confluence.postComment).toHaveBeenCalledWith('123', 'a.md', {
      yes: true,
      interactive: false,
    });
    await expect(cova('confluence comment')).rejects.toThrow(/comment <page url\|id> --file <md>/);
  });

  it('checks a page or a Jira ticket', async () => {
    await cova('ai check SHOP-12');
    expect(mocks.runJiraCheck).toHaveBeenCalledWith('SHOP-12', expect.anything());
    await cova('ai check https://wiki.example.test/pages/viewpage.action?pageId=1');
    expect(mocks.runCheck).toHaveBeenCalledOnce();
  });

  it('passes the arguments of "cova browser" on as they are', async () => {
    expect(await main(['browser', 'snapshot', '--depth=4'])).toBe(4);
    expect(mocks.runBrowser).toHaveBeenCalledWith(['snapshot', '--depth=4']);
  });

  it('starts COVA Studio on a valid port only', async () => {
    expect(await cova('app --port 4711 --demo --no-open')).toBe(0);
    expect(mocks.app).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ port: 4711, demo: true, open: false, window: true }),
    );
    await expect(cova('app --port 99999')).rejects.toThrow(/between 1 and 65535/);
  });

  it('prints the completion script', async () => {
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(await cova('completion bash')).toBe(0);
    expect(String(write.mock.calls[0]![0])).toContain('cova');
    await expect(cova('completion')).rejects.toThrow(/powershell\|bash/);
    expect(await main(['__complete', 'compl'])).toBe(0);
    expect(output.at(-1)).toContain('completion');
  });
});

describe('cova new', () => {
  it('creates a project, a stage and a spec from the command line', async () => {
    const root = await workspace();
    expect(await cova('new stage test --base-url https://test.example.test/')).toBe(0);
    expect(await cova('new spec web cart')).toBe(0);
    expect(fs.existsSync(path.join(root, 'environments', 'test.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'spec', 'web', 'cart.spec.ts'))).toBe(true);
  });

  it('says what is missing or not allowed', async () => {
    await workspace();
    await expect(cova('new project')).rejects.toThrow(/Usage: cova new project/);
    await expect(cova('new project My_Shop')).rejects.toThrow(/lowercase letters/);
    await expect(cova('new stage test')).rejects.toThrow(/Usage: cova new stage/);
    await expect(cova('new spec web')).rejects.toThrow(/Usage: cova new spec/);
  });

  it('asks before it overwrites files at a terminal', async () => {
    const file = path.join(dir, 'a.ts');
    fs.writeFileSync(file, '');
    mocks.answers.push(false);
    expect(await confirmOverwrite([file], { force: true, interactive: true })).toBe(false);
    expect(await confirmOverwrite([file], { force: true, interactive: false })).toBe(true);
  });

  it('asks for everything in the wizard', async () => {
    const root = await workspace();
    const shop = { name: 'shop', root };
    const selection = { projects: [shop], candidates: [] };
    mocks.answers.push('spec', 'api', 'orders');
    expect(await actions.new(selection)).toBe(0);
    mocks.answers.push('stage', 'int', 'https://int.example.test/', '', false, true);
    expect(await actions.new(selection)).toBe(0);
    mocks.answers.push('stage', 'abn', 'https://abn.example.test/', '', false, false);
    expect(await actions.new(selection)).toBe(0);
    mocks.answers.push('project', 'bank', 'https://bank.example.test/', '', true);
    expect(await actions.new(selection)).toBe(0);
    expect(fs.existsSync(path.join(root, 'spec', 'api', 'orders.spec.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'environments', 'int.ts'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'environments', 'abn.ts'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'projects', 'bank', 'package.json'))).toBe(true);
  });
});

describe('questions', () => {
  it('asks which projects and which report', async () => {
    const candidates = ['a', 'b'].map((name) => ({ name, root: `/${name}` }));
    mocks.answers.push(['b'], 'a', 'int');
    const selection = { projects: [], candidates };
    expect(await chooseProjects(selection, { multiple: true, message: '' })).toEqual([candidates[1]]);
    expect(await chooseProjects(selection, { multiple: false, message: '' })).toEqual([candidates[0]]);
    const reports = ['int', 'test'].map((stage) => ({ stage, modified: 0 }));
    expect(await chooseStageReport(reports as never)).toBe(reports[0]);
  });

  it('asks the analyst for the page', async () => {
    mocks.answers.push('analyst', 'https://wiki.example.test/1');
    expect(await actions.agent({ projects: [], candidates: [] })).toBe(0);
    expect(mocks.runCheck).toHaveBeenCalledWith('https://wiki.example.test/1', expect.anything());
  });
});

describe('the exit code', () => {
  it('is the one of the command, 2 for a wrong command line and 1 for a crash', async () => {
    await runCli(['--version']);
    expect(process.exitCode).toBe(0);
    await runCli(['lits']);
    expect(process.exitCode).toBe(2);
    expect(text()).toContain('Did you mean "list"?');
    await runCli(['run', '--stage']);
    expect(process.exitCode).toBe(2);
    mocks.ui.mockRejectedValueOnce(new Error('crash'));
    await runCli(['ui', '-p', 'demo', '-s', 'demo']);
    expect(process.exitCode).toBe(1);
  });
});
