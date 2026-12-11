import { Ability, type Discardable, Interaction } from '@serenity-js/core';

type CleanupStep = { description: string; run: () => Promise<unknown> | unknown };

/**
 * Collects clean-up steps (e.g. deleting test data created via the API) and runs them in reverse order
 * when the actor is dismissed at the end of the test – also when the test fails.
 */
export class ManageCleanup extends Ability implements Discardable {
  private steps: CleanupStep[] = [];

  static withNoSteps(): ManageCleanup {
    return new ManageCleanup();
  }

  register(description: string, run: () => Promise<unknown> | unknown): void {
    this.steps.push({ description, run });
  }

  async discard(): Promise<void> {
    const steps = this.steps.reverse();
    this.steps = [];
    const failures: string[] = [];
    for (const step of steps) {
      try {
        await step.run();
      } catch (error) {
        failures.push(`${step.description}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (failures.length > 0) {
      console.warn(`[voight] ${failures.length} clean-up step(s) failed:\n  ${failures.join('\n  ')}`);
    }
  }
}

/** Registers a clean-up step, e.g. `CleanUp.afterwards('delete booking', () => api.delete(id))`. */
export class CleanUp {
  static afterwards(description: string, run: () => Promise<unknown> | unknown): Interaction {
    return Interaction.where(`#actor registers clean-up: ${description}`, (actor) => {
      ManageCleanup.as(actor).register(description, run);
    });
  }
}
