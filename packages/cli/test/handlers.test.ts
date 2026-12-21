import { afterEach, describe, expect, it, vi } from 'vitest';

import { main } from '../src/cli.js';
import { commandSpec, commandSpecs } from '@comdirect-qa/cova-engine/commandSpec.js';
import {
  type CommandContext,
  commands,
  createContext,
  dispatch,
  resolveSubcommand,
} from '../src/handlers/index.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const spec = (name: string) => commandSpec(name)!;

describe('command registry', () => {
  it('has a handler for every command of the help, and none for others', () => {
    expect(Object.keys(commands).sort()).toEqual(commandSpecs.map((command) => command.name).sort());
  });

  it('only defines subcommand behaviour for commands with subcommands', () => {
    for (const [name, definition] of Object.entries(commands)) {
      if (definition.renamedSubcommands || definition.wizardWithoutSubcommand) {
        expect(spec(name).subcommands, name).toBeDefined();
      }
    }
  });
});

describe('dispatch', () => {
  it('passes arguments, options and the arguments after "--" to the handler and returns its exit code', async () => {
    const handler = vi.spyOn(commands.run!, 'handler').mockResolvedValue(3);

    expect(await main(['run', '-s', 'int', '-t', '@smoke', '--no-interactive', '--', '--headed'])).toBe(3);

    const context = handler.mock.calls[0]![0];
    expect(context.spec.name).toBe('run');
    expect(context.values).toMatchObject({ stage: 'int', tag: ['@smoke'], interactive: false });
    expect(context.extraArgs).toEqual(['--headed']);
    expect(context.interactive).toBe(false);
    expect(context.firstStage).toBe('int');
  });

  it('passes the positional arguments after the command', async () => {
    const handler = vi.spyOn(commands.docs!, 'handler').mockResolvedValue(0);

    expect(await main(['docs', 'secrets', '--no-interactive'])).toBe(0);

    expect(handler.mock.calls[0]![0]).toMatchObject({ args: ['secrets'], subcommand: undefined });
  });

  it('validates the subcommand before the handler runs', async () => {
    const handler = vi.spyOn(commands.confluence!, 'handler').mockResolvedValue(0);

    expect(await main(['confluence', 'page', '123', '--no-interactive'])).toBe(0);
    expect(handler.mock.calls[0]![0]).toMatchObject({ args: ['page', '123'], subcommand: 'page' });

    await expect(main(['confluence', 'pag', '123', '--no-interactive'])).rejects.toThrow(
      /Unknown: "cova confluence pag"\. Did you mean "page"\?/,
    );
    await expect(main(['new', '--no-interactive'])).rejects.toThrow(
      /"cova new" needs one of: project, stage, spec\./,
    );
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('fails for a command without a handler', async () => {
    const context = createContext({ spec: { ...spec('docs'), name: 'deploy' }, interactive: false });
    await expect(dispatch(context)).rejects.toThrow(/"cova deploy" is not implemented/);
  });
});

describe('resolveSubcommand', () => {
  it('leaves the subcommand out for wizards at a terminal only', () => {
    expect(resolveSubcommand(spec('new'), [], true)).toBeUndefined();
    expect(resolveSubcommand(spec('ai'), [], true)).toBeUndefined();
    expect(() => resolveSubcommand(spec('confluence'), [], true)).toThrow(/needs one of: test, page/);
    expect(() => resolveSubcommand(spec('ai'), [], false)).toThrow(/needs one of: plan, write/);
  });

  it('names the replacement of renamed subcommands', () => {
    expect(() => resolveSubcommand(spec('new'), ['environment'], true)).toThrow(
      /"cova new environment" is now "cova new stage"/,
    );
  });

  it('is undefined for commands without subcommands', () => {
    expect(resolveSubcommand(spec('docs'), ['start'], false)).toBeUndefined();
  });
});

describe('createContext', () => {
  it('lets callers like the interactive menu run a handler without a command line', async () => {
    const handler = vi.spyOn(commands.doctor!, 'handler').mockResolvedValue(0);
    const context: CommandContext = createContext({
      spec: spec('doctor'),
      values: { stage: ' , abn,int', setup: true },
      interactive: false,
    });

    expect(context.args).toEqual([]);
    expect(context.extraArgs).toEqual([]);
    expect(context.firstStage).toBe('abn');
    expect(await dispatch(context)).toBe(0);
    expect(handler).toHaveBeenCalledWith(context);
  });
});
