import { describeDefinition, type RuleLevel, type RuleOptions } from '@comdirect-qa/cova-core/rules';

import { loadRules, RULES_FILE } from '../rules.js';
import { style, symbols } from '../ui/theme.js';
import type { ProjectInfo } from '../workspace.js';

/** One rule as `cova qa rules` shows it. */
export interface RuleInfo {
  id: string;
  level: RuleLevel;
  /** The rule as a sentence, with its options. */
  text: string;
  options: RuleOptions;
  /** The `cova.rules.ts` that changed or added it; missing: the standard of COVA. */
  source?: string;
  /** It can't be changed. */
  fixed?: true;
}

export interface RulesInfo {
  project: string;
  /** The rule files that apply, the shared one first. */
  sources: string[];
  /** What differs from the standard test case. */
  testCase: string[];
  tags: string[];
  rules: RuleInfo[];
}

/** The rules that apply to a project. */
export function rulesInfo(project: Pick<ProjectInfo, 'name' | 'root'>): RulesInfo {
  const resolved = loadRules(project.root);
  return {
    project: project.name,
    sources: resolved.sources,
    testCase: describeDefinition(resolved.testCase),
    tags: resolved.tags,
    rules: [...resolved.rules.values()].map(({ rule, level, options, source }) => ({
      id: rule.id,
      level,
      text: rule.describe(options),
      options,
      ...(source ? { source } : {}),
      ...(rule.fixed ? { fixed: true as const } : {}),
    })),
  };
}

const LEVEL: Record<RuleLevel, string> = {
  error: style.red('error  '),
  warning: style.yellow('warning'),
  off: style.dim('off    '),
};

/** The rules of a project for the terminal, grouped as in their ids. */
export function renderRules({ project, sources, testCase, tags, rules }: RulesInfo): string {
  const width = Math.max(...rules.map(({ id }) => id.length));
  const lines = [
    `${style.accent(symbols.section)} ${style.bold(`Rules of ${project}`)} ` +
      style.dim(sources.length > 0 ? `– ${sources.join(', ')}` : `– the standard, no ${RULES_FILE}`),
  ];
  let group = '';
  for (const { id, level, text, source, fixed } of rules) {
    const own = id.split('/')[0]!;
    if (own !== group) {
      group = own;
      lines.push('');
    }
    const note = source ? ` (${source})` : fixed ? ' (fixed)' : '';
    lines.push(`  ${LEVEL[level]} ${id.padEnd(width)}  ${text}${style.dim(note)}`);
  }
  lines.push('', `  Tags: ${tags.join(' ')}`);
  if (testCase.length > 0) {
    lines.push('  Test case:', ...testCase.map((line) => `    ${line}`));
  }
  return lines.join('\n');
}
