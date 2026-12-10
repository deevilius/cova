import {
  type Answerable,
  AssertionError,
  type CollectsArtifacts,
  Interaction,
  Question,
  type QuestionAdapter,
  type UsesAbilities,
} from '@serenity-js/core';
import { JSONData, Name } from '@serenity-js/core/model';

import {
  type AccessibilityOptions,
  type AccessibilityScanResult,
  type AccessibilityViolation,
  describeViolations,
} from './model';
import { scanAccessibility } from './scan';

/**
 * Questions about the accessibility of the current page, powered by axe-core.
 *
 * @example
 * Ensure.that(Accessibility.violations({ minImpact: 'critical' }), equals([]))
 */
export class Accessibility {
  /** Violations on the current page (or within `options.include`). */
  static violations(options: AccessibilityOptions = {}): QuestionAdapter<AccessibilityViolation[]> {
    return Question.about(`accessibility violations ${describeScope(options)}`, async (actor) => {
      const result = await scanAccessibility(actor, options);
      return result.violations;
    });
  }

  /** Ids of the violated rules, e.g. `['color-contrast', 'label']` – handy for baselines of known issues. */
  static violatedRules(options: AccessibilityOptions = {}): QuestionAdapter<string[]> {
    return Question.about(`violated accessibility rules ${describeScope(options)}`, async (actor) => {
      const result = await scanAccessibility(actor, options);
      return result.violations.map((violation) => violation.id).sort();
    });
  }

  /** The full scan result, including passes and incomplete checks. */
  static scan(options: AccessibilityOptions = {}): QuestionAdapter<AccessibilityScanResult> {
    return Question.about(`accessibility scan ${describeScope(options)}`, (actor) =>
      scanAccessibility(actor, options),
    );
  }
}

/**
 * Fails when the current page violates accessibility rules. Every scan is attached to the report,
 * including element selectors, HTML snippets and links to the rule documentation.
 *
 * @example
 * EnsureAccessible.page()
 * EnsureAccessible.page({ standard: 'wcag22aa', minImpact: 'serious' })
 * EnsureAccessible.within('main form', { disableRules: ['color-contrast'] })
 */
export class EnsureAccessible {
  static page(options: AccessibilityOptions = {}): Interaction {
    return EnsureAccessible.check(options);
  }

  /** Scans only the part of the page matching the CSS selector(s). */
  static within(selector: Answerable<string> | string[], options: AccessibilityOptions = {}): Interaction {
    return Interaction.where(`#actor ensures that ${String(selector)} is accessible`, async (actor) => {
      const answered = Array.isArray(selector) ? selector : [await actor.answer(selector)];
      await EnsureAccessible.performCheck(actor, { ...options, include: answered });
    });
  }

  private static check(options: AccessibilityOptions): Interaction {
    return Interaction.where(
      `#actor ensures that the page is accessible ${describeScope(options)}`,
      (actor) => EnsureAccessible.performCheck(actor, options),
    );
  }

  private static async performCheck(
    actor: UsesAbilities & CollectsArtifacts,
    options: AccessibilityOptions,
  ): Promise<void> {
    const result = await scanAccessibility(actor, options);
    reportScan(actor, result);

    if (result.violations.length > 0) {
      throw new AssertionError(describeViolations(result));
    }
  }
}

function reportScan(actor: CollectsArtifacts, result: AccessibilityScanResult): void {
  actor.collect(
    JSONData.fromJSON(JSON.parse(JSON.stringify(result))),
    new Name(`Accessibility scan (${result.violations.length} violation(s))`),
  );
}

function describeScope(options: AccessibilityOptions): string {
  const parts = [
    options.standard && `according to ${options.standard}`,
    options.minImpact && `with impact ≥ ${options.minImpact}`,
    options.include?.length && `within ${options.include.join(', ')}`,
  ].filter(Boolean);
  return parts.join(' ');
}
