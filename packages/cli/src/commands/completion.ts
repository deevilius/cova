import fs from 'node:fs';
import path from 'node:path';

import { CliError } from '../output';
import { loadEnvironments } from '../project';
import { specKinds } from '../templates';
import { findWorkspace, selectProjects } from '../workspace';
import { agentByName, agentNames, agentShortcuts } from './agent';
import { docTopics } from './docs';

export const commands = [
  'run',
  'list',
  'env',
  'debug',
  'ui',
  'codegen',
  'report',
  'docs',
  'doctor',
  'agent',
  ...agentShortcuts,
  'confluence',
  'new',
  'init',
  'completion',
  'help',
];

const commandOptions: Record<string, string[]> = {
  run: ['--project', '--env', '--browsers', '--tag', '--exclude-tag', '--last-failed', '--no-interactive'],
  test: ['--project', '--env', '--browsers', '--tag', '--exclude-tag', '--last-failed', '--no-interactive'],
  list: ['--project', '--tests', '--json'],
  env: ['--project', '--env', '--json'],
  debug: ['--project', '--env', '--browsers', '--tag'],
  ui: ['--project', '--env', '--browsers'],
  codegen: ['--project', '--env', '--browsers'],
  report: ['--project', '--env', '--playwright', '--collect'],
  doctor: ['--project', '--env', '--setup'],
  new: ['--project', '--base-url', '--api-url', '--with-db', '--force'],
  init: ['--name', '--base-url', '--api-url', '--force'],
  agent: ['--project', '--print'],
  ...Object.fromEntries(agentShortcuts.map((shortcut) => [shortcut, ['--project', '--print']])),
  check: ['--print', '--yes', '--no-interactive'],
  confluence: ['--json', '--file', '--yes'],
};

export const browserNames = [
  'chromium',
  'firefox',
  'webkit',
  'msedge',
  'chrome',
  'mobile-chrome',
  'mobile-safari',
];

/** Sources of dynamic candidates, loaded lazily (environments need jiti). */
export interface CompletionContext {
  projects(): string[];
  environments(): Promise<string[]>;
  tags(): string[];
  specs(): string[];
}

/**
 * Completion candidates for the words typed after `cova`; the last word is the one being completed (may be empty).
 * Comma-separated lists (`--env int,a`) complete their last item.
 */
export async function complete(words: string[], context: CompletionContext): Promise<string[]> {
  const current = words.at(-1) ?? '';
  const previous = words.at(-2);
  const command = words.length > 1 ? words[0] : undefined;

  const listOf = async (values: string[] | Promise<string[]>) => {
    const comma = current.lastIndexOf(',');
    const prefix = comma === -1 ? '' : current.slice(0, comma + 1);
    const partial = current.slice(comma + 1);
    return (await values).filter((value) => value.startsWith(partial)).map((value) => prefix + value);
  };
  const startingWith = (values: string[]) => values.filter((value) => value.startsWith(current));

  switch (previous) {
    case '--project':
    case '-p':
      return listOf(context.projects());
    case '--env':
    case '-e':
      return listOf(context.environments());
    case '--browsers':
    case '-b':
      return listOf(browserNames);
    case '--tag':
    case '-t':
    case '--exclude-tag': {
      // without a leading @ (PowerShell reserves @ for splatting; --tag smoke works the same as --tag @smoke)
      const partial = current.slice(current.lastIndexOf(',') + 1);
      const tags = context.tags();
      return listOf(partial.startsWith('@') ? tags : tags.map((tag) => tag.replace(/^@/, '')));
    }
    case '--base-url':
    case '--api-url':
    case '--name':
    case '--dir':
    case '--collect':
      return [];
  }

  if (!command) {
    return startingWith(commands);
  }
  if (current.startsWith('-')) {
    return startingWith(commandOptions[command] ?? []);
  }

  const positional = words
    .slice(1, -1)
    .filter(
      (word, index, all) =>
        !word.startsWith('-') &&
        !all[index - 1]?.match(
          /^--?(project|p|env|e|browsers|b|tag|t|exclude-tag|base-url|api-url|name|dir|collect)$/,
        ),
    );
  if (command === 'new' && positional.length === 0) {
    return startingWith(['env', 'spec']);
  }
  if (command === 'new' && positional[0] === 'spec' && positional.length === 1) {
    return startingWith([...specKinds]);
  }
  if (command === 'completion' && positional.length === 0) {
    return startingWith(['powershell', 'bash']);
  }
  if (command === 'docs' && positional.length === 0) {
    return startingWith(Object.keys(docTopics));
  }
  if ((command === 'debug' || command === 'heal') && positional.length === 0) {
    return startingWith(context.specs());
  }
  if (command === 'confluence' && positional.length === 0) {
    return startingWith(['test', 'page', 'comments', 'comment']);
  }
  if (command === 'agent' && positional.length === 0) {
    return startingWith(agentNames);
  }
  if (command === 'agent' && agentByName(positional[0]) === 'healer' && positional.length === 1) {
    return startingWith(context.specs());
  }
  return [];
}

/** Candidates from the projects of the workspace or the project in the current directory. */
export function fileContext(cwd: string, words: string[]): CompletionContext {
  const projectIndex = words.findIndex((word) => word === '--project' || word === '-p');
  const projectName = projectIndex === -1 ? undefined : words[projectIndex + 1]?.split(',')[0];
  const roots = () => {
    try {
      return selectProjects(cwd, { project: projectName || undefined }).projects.map(
        (project) => project.root,
      );
    } catch {
      return [];
    }
  };

  return {
    projects: () => findWorkspace(cwd)?.projects.map((project) => project.name) ?? [],
    environments: async () => {
      const names = await Promise.all(
        roots().map(async (root) => {
          try {
            return (await loadEnvironments(root)).map((environment) => environment.name);
          } catch {
            return [];
          }
        }),
      );
      return [...new Set(names.flat())];
    },
    tags: () => [...new Set(roots().flatMap((root) => scanTags(root)))].sort(),
    specs: () =>
      roots().flatMap((root) =>
        listSpecs(root).map((file) => path.relative(cwd, path.join(root, file)).replaceAll('\\', '/')),
      ),
  };
}

/** Tags used in a project: literal '@tag' strings in specs and sources, plus tags of the last `cova list`. */
export function scanTags(root: string): string[] {
  const files = [...listFiles(path.join(root, 'spec')), ...listFiles(path.join(root, 'src'))];
  const tags = new Set<string>();
  for (const file of files) {
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/['"`](@[a-z][\w-]*)['"`]/gi)) {
      tags.add(match[1] as string);
    }
  }
  try {
    const cached = JSON.parse(fs.readFileSync(path.join(root, TAGS_CACHE), 'utf8')) as string[];
    cached.forEach((tag) => tags.add(tag));
  } catch {
    // no cache yet
  }
  return [...tags];
}

/** Written by `cova list` and the interactive mode, read by completion (tags behind constants like `Tags.smoke`). */
export const TAGS_CACHE = path.join('target', '.cova', 'tags.json');

export function writeTagsCache(root: string, tags: string[]): void {
  try {
    const file = path.join(root, TAGS_CACHE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(tags));
  } catch {
    // best effort
  }
}

export function listSpecs(root: string): string[] {
  return listFiles(path.join(root, 'spec'))
    .filter((file) => /\.(spec|test)\.[cm]?[jt]s$/.test(file))
    .map((file) => path.relative(root, file).replaceAll('\\', '/'));
}

function listFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'node_modules' ? [] : listFiles(full);
    }
    return /\.[cm]?[jt]s$/.test(entry.name) ? [full] : [];
  });
}

/** Shell scripts registering the completion of `cova`; they call the hidden `cova __complete` command. */
export function completionScript(shell: string): string {
  switch (shell) {
    case 'powershell':
    case 'pwsh':
      return `# COVA completion for PowerShell – add to your profile:
#   npx cova completion powershell | Out-String | Invoke-Expression
if (-not (Get-Command cova -CommandType Application -ErrorAction SilentlyContinue)) {
  Set-Item -Path 'function:global:cova' -Value { npx --no-install cova @args }
}
Register-ArgumentCompleter -Native -CommandName cova -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  $words = @($commandAst.CommandElements | Select-Object -Skip 1 | Where-Object { $_.Extent.StartOffset -lt $cursorPosition } | ForEach-Object { $_.ToString() })
  # Windows PowerShell drops empty arguments to programs, so an empty current word is passed as a variable
  $env:COVA_COMPLETE_EMPTY = if ($wordToComplete -eq '') { '1' } else { '' }
  $env:COVA_NO_INTERACTIVE = '1'
  npx --no-install cova __complete @words 2>$null | Where-Object { $_ } | ForEach-Object {
    [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
  }
  Remove-Item Env:COVA_NO_INTERACTIVE, Env:COVA_COMPLETE_EMPTY -ErrorAction SilentlyContinue
}
`;
    case 'bash':
      return `# COVA completion for bash – add to ~/.bashrc:  source <(npx cova completion bash)
command -v cova >/dev/null 2>&1 || cova() { npx --no-install cova "$@"; }
_cova_complete() {
  local IFS=$'\\n'
  COMPREPLY=($(COVA_NO_INTERACTIVE=1 npx --no-install cova __complete "\${COMP_WORDS[@]:1:COMP_CWORD}" 2>/dev/null))
}
complete -o default -F _cova_complete cova
`;
    default:
      throw new CliError(`Unknown shell "${shell}". Use: cova completion powershell | bash`);
  }
}
