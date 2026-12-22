import type { CommandSpec } from '@comdirect-qa/cova-engine/commandSpec.js';
import { chooseProjects } from '../interactive.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';
import { confirmProduction, productionStages } from '@comdirect-qa/cova-engine/ui/guard.js';
import {
  type ProjectInfo,
  type ProjectSelection,
  selectProjects,
} from '@comdirect-qa/cova-engine/workspace.js';

/** The parsed options of a command line, by their long name (see `commandSpec.ts`). */
export interface CliValues {
  help?: boolean;
  version?: boolean;
  dir?: string;
  project?: string;
  interactive?: boolean;
  stage?: string;
  browsers?: string;
  tag?: string[];
  'exclude-tag'?: string[];
  domain?: string[];
  'last-failed'?: boolean;
  quarantined?: boolean;
  'dry-run'?: boolean;
  'allow-production'?: boolean;
  playwright?: boolean;
  collect?: string;
  tests?: boolean;
  stages?: boolean;
  json?: boolean;
  setup?: boolean;
  work?: boolean;
  'base-url'?: string;
  'api-url'?: string;
  'with-db'?: boolean;
  name?: string;
  force?: boolean;
  print?: boolean;
  strict?: boolean;
  handover?: boolean;
  maintain?: boolean;
  yes?: boolean;
  file?: string;
  open?: boolean;
  window?: boolean;
  port?: string;
  demo?: boolean;
  release?: string;
}

/** Everything a command handler needs: its arguments plus helpers to find projects and guard production. */
export interface CommandContext {
  spec: CommandSpec;
  /** Positional arguments after the command name, e.g. `['project', 'shop']` for `cova new project shop`. */
  args: string[];
  /** The validated subcommand (`args[0]`) of `new`, `ai` and `confluence`; missing: open the wizard. */
  subcommand?: string;
  values: CliValues;
  /** Arguments after `--` (passed on to Playwright by `cova run`). */
  extraArgs: string[];
  /** Whether questions may be asked (a terminal, and not `--no-interactive`). */
  interactive: boolean;
  /** The projects selected with `-p`/`--dir` or by the current directory. */
  selection(): ProjectSelection;
  /** The projects to work on: selected ones, else asked for, else an error listing them. */
  projects(multiple: boolean, options?: { all?: boolean }): Promise<ProjectInfo[]>;
  /** The one project to work on. */
  project(): Promise<ProjectInfo>;
  /** The first stage of `--stage`, for commands that work on one stage. */
  firstStage: string | undefined;
  /** Asks before production; false: the person backed out. */
  productionOk(roots: string[], selector: string | undefined): Promise<boolean>;
}

/** Runs one command and returns its exit code; failures are thrown as `CliError`. */
export type CommandHandler = (context: CommandContext) => Promise<number>;

/** Builds the context of a command, e.g. for the interactive menu, which calls handlers without a command line. */
export function createContext({
  spec,
  args = [],
  subcommand,
  values = {},
  extraArgs = [],
  interactive,
}: {
  spec: CommandSpec;
  args?: string[];
  subcommand?: string;
  values?: CliValues;
  extraArgs?: string[];
  interactive: boolean;
}): CommandContext {
  const selection = () => selectProjects(process.cwd(), { dir: values.dir, project: values.project });

  const projects = async (multiple: boolean, { all = false } = {}): Promise<ProjectInfo[]> => {
    const current = selection();
    if (current.projects.length > 0 || current.candidates.length === 1) {
      return chooseProjects(current, { multiple, message: '' });
    }
    if (all) {
      return current.candidates;
    }
    if (interactive) {
      return chooseProjects(current, { multiple, message: multiple ? 'Which projects?' : 'Which project?' });
    }
    throw new CliError(
      `Several projects found – choose with -p <name>${multiple ? ' (comma-separated or "all")' : ''}: ` +
        current.candidates.map((project) => project.name).join(', '),
    );
  };

  return {
    spec,
    args,
    subcommand,
    values,
    extraArgs,
    interactive,
    selection,
    projects,
    project: async () => (await projects(false))[0]!,
    firstStage: values.stage
      ?.split(',')
      .map((stage) => stage.trim())
      .find(Boolean),
    productionOk: async (roots, selector) =>
      confirmProduction(await productionStages(roots, selector), {
        allow: values['allow-production'],
        interactive,
      }),
  };
}
