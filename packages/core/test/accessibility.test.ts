import { describe, expect, it } from 'vitest';

import {
  type AccessibilityScanResult,
  describeViolations,
  isAtLeast,
  mergeAccessibilityOptions,
} from '../src/screenplay/accessibility/model';
import { defineEnvironment } from '../src/config';

describe('accessibility options', () => {
  it('defaults to WCAG 2.1 AA and all impacts', () => {
    expect(mergeAccessibilityOptions()).toEqual({
      standard: 'wcag21aa',
      minImpact: 'minor',
      include: [],
      exclude: [],
      disableRules: [],
    });
  });

  it('combines exclusions and disabled rules of environment and check, overrides the rest', () => {
    const merged = mergeAccessibilityOptions(
      { standard: 'wcag2aa', minImpact: 'serious', exclude: ['#chat'], disableRules: ['region'] },
      {
        minImpact: 'critical',
        exclude: ['#ads', '#chat'],
        disableRules: ['color-contrast'],
        include: ['main'],
      },
    );
    expect(merged).toEqual({
      standard: 'wcag2aa',
      minImpact: 'critical',
      include: ['main'],
      exclude: ['#chat', '#ads'],
      disableRules: ['region', 'color-contrast'],
    });
  });

  it('is configurable per environment', () => {
    const env = defineEnvironment({
      ai: 'auto',
      name: 'staging',
      baseUrl: 'https://example.com',
      accessibility: { standard: 'wcag22aa', disableRules: ['color-contrast'] },
    });
    expect(env.accessibility).toEqual({
      standard: 'wcag22aa',
      minImpact: 'minor',
      exclude: [],
      disableRules: ['color-contrast'],
    });
  });

  it('compares impacts', () => {
    expect(isAtLeast('critical', 'serious')).toBe(true);
    expect(isAtLeast('moderate', 'serious')).toBe(false);
    expect(isAtLeast(undefined, 'minor')).toBe(true);
  });
});

describe('describeViolations', () => {
  const result = (violations: AccessibilityScanResult['violations']): AccessibilityScanResult => ({
    url: 'https://example.com/',
    options: mergeAccessibilityOptions(),
    violations,
    belowThreshold: 0,
    passes: 10,
    incomplete: 0,
  });

  it('lists the most severe violations first, with docs links and a few elements', () => {
    const message = describeViolations(
      result([
        {
          id: 'region',
          impact: 'moderate',
          description: '',
          help: 'All page content should be contained by landmarks',
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/region',
          tags: [],
          nodes: [{ target: 'footer', html: '<footer>' }],
        },
        {
          id: 'color-contrast',
          impact: 'serious',
          description: '',
          help: 'Elements must meet minimum color contrast ratio thresholds',
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/color-contrast',
          tags: [],
          nodes: ['a', 'b', 'c', 'd', 'e'].map((target) => ({ target, html: '' })),
        },
      ]),
    );

    expect(message).toContain('Found 2 accessibility rule violation(s) affecting 6 element(s)');
    expect(message.indexOf('color-contrast')).toBeLessThan(message.indexOf('region'));
    expect(message).toContain('… and 2 more');
  });

  it('confirms a clean page', () => {
    expect(describeViolations(result([]))).toBe(
      'No accessibility violations on https://example.com/ (wcag21aa, impact ≥ minor)',
    );
  });
});
