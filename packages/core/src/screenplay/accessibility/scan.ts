import { AxeBuilder } from '@axe-core/playwright';
import type { UsesAbilities } from '@serenity-js/core';
import { BrowseTheWebWithPlaywright, type PlaywrightPage } from '@serenity-js/playwright';

import { UseEnvironment } from '../abilities/UseEnvironment';
import {
  accessibilityStandards,
  type AccessibilityOptions,
  type AccessibilityScanResult,
  type AccessibilityViolation,
  type Impact,
  isAtLeast,
  mergeAccessibilityOptions,
} from './model';

/** Runs axe-core on the actor's current page, using the environment's defaults merged with `options`. */
export async function scanAccessibility(
  actor: UsesAbilities,
  options: AccessibilityOptions = {},
): Promise<AccessibilityScanResult> {
  const resolved = mergeAccessibilityOptions(environmentDefaults(actor), options);
  const page = (await BrowseTheWebWithPlaywright.as(actor).currentPage()) as PlaywrightPage;
  const nativePage = await page.nativePage();

  let builder = new AxeBuilder({ page: nativePage }).withTags([...accessibilityStandards[resolved.standard]]);
  for (const selector of resolved.include) {
    builder = builder.include(selector);
  }
  for (const selector of resolved.exclude) {
    builder = builder.exclude(selector);
  }
  if (resolved.disableRules.length > 0) {
    builder = builder.disableRules(resolved.disableRules);
  }

  const results = await builder.analyze();

  const violations: AccessibilityViolation[] = results.violations.map((violation) => ({
    id: violation.id,
    impact: (violation.impact ?? 'minor') as Impact,
    description: violation.description,
    help: violation.help,
    helpUrl: violation.helpUrl,
    tags: violation.tags,
    nodes: violation.nodes.map((node) => ({
      target: node.target.map(String).join(' '),
      html: node.html,
      failureSummary: node.failureSummary,
    })),
  }));

  const relevant = violations.filter((violation) => isAtLeast(violation.impact, resolved.minImpact));

  return {
    url: results.url,
    options: resolved,
    violations: relevant,
    belowThreshold: violations.length - relevant.length,
    passes: results.passes.length,
    incomplete: results.incomplete.length,
  };
}

function environmentDefaults(actor: UsesAbilities): AccessibilityOptions | undefined {
  try {
    return UseEnvironment.as(actor).environment.accessibility;
  } catch {
    return undefined; // actor without UseEnvironment, e.g. outside of Voight fixtures
  }
}
