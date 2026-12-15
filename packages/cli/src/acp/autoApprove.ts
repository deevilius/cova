import fs from 'node:fs';
import path from 'node:path';

/** Commands that run without asking – compiled from `chat.tools.terminal.autoApprove`. */
export type AutoApproveRules = RegExp[];

const SETTINGS_FILE = path.join('.vscode', 'settings.json');
const SETTING = 'chat.tools.terminal.autoApprove';

/**
 * The commands GitHub Copilot in VS Code may run without asking, from the repository's `.vscode/settings.json`
 * – the read-only exploration commands of `playwright-cli` and `cova list`. cova uses the same list, so the
 * rules are the same in the IDE and in `cova ai`. Only `"/regex/": true` entries count; a missing or unreadable
 * file means: ask for everything.
 */
export function loadAutoApproveRules(workspaceRoot: string): AutoApproveRules {
  let settings: Record<string, unknown>;
  try {
    settings = parseJsonc(fs.readFileSync(path.join(workspaceRoot, SETTINGS_FILE), 'utf8'));
  } catch {
    return [];
  }
  const entries = settings[SETTING];
  if (!entries || typeof entries !== 'object') {
    return [];
  }
  return Object.entries(entries as Record<string, unknown>).flatMap(([key, value]) => {
    const match = /^\/(.+)\/([a-z]*)$/.exec(key);
    if (value !== true || !match) {
      return [];
    }
    try {
      return [new RegExp(match[1]!, match[2])];
    } catch {
      return [];
    }
  });
}

/** JSON with whole-line `//` comments and trailing commas, as VS Code writes its settings. */
function parseJsonc(text: string): Record<string, unknown> {
  const withoutComments = text
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');
  return JSON.parse(withoutComments.replace(/,(\s*[}\]])/g, '$1')) as Record<string, unknown>;
}

/** Anything that could do more than the matched command: redirection, command substitution, background jobs. */
const UNSAFE = /[<>`]|\$\(|&(?!&)/;

/**
 * True when every command of a command line matches a rule – like VS Code, which checks each sub-command of
 * `a; b && c` separately. Redirections and substitutions are never auto-approved. A separator inside quotes
 * splits the line too, so such a command is asked for (the safe side).
 */
export function isAutoApproved(commandLine: string, rules: AutoApproveRules): boolean {
  if (rules.length === 0 || UNSAFE.test(commandLine)) {
    return false;
  }
  const commands = commandLine
    .split(/&&|\|\||;|\||\r?\n/)
    .map((command) => command.trim())
    .filter(Boolean);
  return commands.length > 0 && commands.every((command) => rules.some((rule) => rule.test(command)));
}
