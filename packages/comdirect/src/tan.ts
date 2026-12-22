import { localSettings, type ResolvedEnvironment, UseEnvironment } from '@comdirect-qa/cova-core';
import { Masked, Question, type QuestionAdapter } from '@serenity-js/core';

/** The pattern of the mocked TANs, e.g. `12####`: `#` stands for any digit. Never in the repository. */
export const TAN_PATTERN_VARIABLE = 'COVA_TAN_PATTERN';

/**
 * A TAN the test environments accept, made from the pattern in {@link TAN_PATTERN_VARIABLE}.
 * Refuses in production, where TANs are real.
 */
export function mockedTan(
  environment: Pick<ResolvedEnvironment, 'name' | 'production'>,
  setting: (variable: string) => string | undefined = localSettings(),
): string {
  if (environment.production) {
    throw new Error(`There are no mocked TANs in production (environment "${environment.name}")`);
  }
  const pattern = setting(TAN_PATTERN_VARIABLE);
  if (!pattern) {
    throw new Error(
      `The pattern of the mocked TANs is missing: set ${TAN_PATTERN_VARIABLE} in COVA Studio → Connections → ` +
        'Test environments, or in .env',
    );
  }
  return pattern.replace(/#/g, () => String(Math.floor(Math.random() * 10)));
}

/**
 * The TAN of the actor, the same for all comdirect applications.
 *
 * @example
 * Enter.theValue(Tan.mocked()).into(TransferForm.tan())
 */
export const Tan = {
  /** Masked: reports show "[a masked value]", never the TAN. */
  mocked: (): QuestionAdapter<string> =>
    Masked.valueOf(
      Question.about('the mocked TAN', (actor) => mockedTan(UseEnvironment.as(actor).environment)),
    ),
};
