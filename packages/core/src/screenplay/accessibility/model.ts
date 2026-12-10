/** Accessibility standards, mapped to axe-core rule tags. Each level includes the levels below it. */
export const accessibilityStandards = {
  wcag2a: ['wcag2a'],
  wcag2aa: ['wcag2a', 'wcag2aa'],
  wcag21a: ['wcag2a', 'wcag21a'],
  wcag21aa: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
  wcag22aa: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
  'best-practice': ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
} as const;

export type AccessibilityStandard = keyof typeof accessibilityStandards;

export const impactLevels = ['minor', 'moderate', 'serious', 'critical'] as const;
export type Impact = (typeof impactLevels)[number];

export interface AccessibilityOptions {
  /** Standard to check against. Default: `wcag21aa` (or the environment's setting). */
  standard?: AccessibilityStandard;
  /** Only report violations with at least this impact. Default: `minor`, i.e. everything. */
  minImpact?: Impact;
  /** Restrict the scan to these CSS selectors. Default: the whole page. */
  include?: string[];
  /** Leave these CSS selectors out, e.g. third-party widgets. */
  exclude?: string[];
  /** axe rule ids to skip, e.g. known issues tracked elsewhere: `['color-contrast']`. */
  disableRules?: string[];
}

export interface ResolvedAccessibilityOptions {
  standard: AccessibilityStandard;
  minImpact: Impact;
  include: string[];
  exclude: string[];
  disableRules: string[];
}

export interface AccessibilityViolation {
  id: string;
  impact: Impact;
  description: string;
  help: string;
  helpUrl: string;
  tags: string[];
  nodes: Array<{ target: string; html: string; failureSummary?: string }>;
}

export interface AccessibilityScanResult {
  url: string;
  options: ResolvedAccessibilityOptions;
  violations: AccessibilityViolation[];
  /** Number of violations hidden because their impact is below `minImpact`. */
  belowThreshold: number;
  passes: number;
  incomplete: number;
}

/**
 * Merges environment defaults with the options of a single check:
 * `exclude` and `disableRules` are combined, everything else is overridden.
 */
export function mergeAccessibilityOptions(
  defaults: AccessibilityOptions = {},
  overrides: AccessibilityOptions = {},
): ResolvedAccessibilityOptions {
  return {
    standard: overrides.standard ?? defaults.standard ?? 'wcag21aa',
    minImpact: overrides.minImpact ?? defaults.minImpact ?? 'minor',
    include: overrides.include ?? defaults.include ?? [],
    exclude: unique([...(defaults.exclude ?? []), ...(overrides.exclude ?? [])]),
    disableRules: unique([...(defaults.disableRules ?? []), ...(overrides.disableRules ?? [])]),
  };
}

export function isAtLeast(impact: Impact | null | undefined, minimum: Impact): boolean {
  return impactLevels.indexOf(impact ?? 'minor') >= impactLevels.indexOf(minimum);
}

/** Human-readable summary used in assertion errors. */
export function describeViolations(result: AccessibilityScanResult, maxNodesPerRule = 3): string {
  const { violations, options } = result;
  const scope = `${options.standard}, impact ≥ ${options.minImpact}`;

  if (violations.length === 0) {
    return `No accessibility violations on ${result.url} (${scope})`;
  }

  const elements = violations.reduce((sum, violation) => sum + violation.nodes.length, 0);
  const lines = [
    `Found ${violations.length} accessibility rule violation(s) affecting ${elements} element(s) on ${result.url} (${scope}):`,
  ];

  const sorted = [...violations].sort(
    (a, b) => impactLevels.indexOf(b.impact) - impactLevels.indexOf(a.impact),
  );
  for (const violation of sorted) {
    lines.push(
      `  [${violation.impact}] ${violation.id}: ${violation.help} (${violation.nodes.length} element(s))`,
    );
    lines.push(`      ${violation.helpUrl}`);
    for (const node of violation.nodes.slice(0, maxNodesPerRule)) {
      lines.push(`      - ${node.target}`);
    }
    if (violation.nodes.length > maxNodesPerRule) {
      lines.push(`      - … and ${violation.nodes.length - maxNodesPerRule} more`);
    }
  }

  return lines.join('\n');
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
