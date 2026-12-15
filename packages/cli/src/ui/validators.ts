/** Validators of text answers (prompts and forms): an error message, or `undefined` when the value is fine. */
export type Validator = (value: string | undefined) => string | undefined;

/** Required, and matching the pattern (e.g. lowercase names). */
export const required =
  (pattern: RegExp, hint: string): Validator =>
  (value) =>
    !value ? 'Required' : pattern.test(value) ? undefined : `Use ${hint}`;

/** An absolute http(s) URL. */
export const url: Validator = (value) => {
  try {
    const parsed = new URL(value ?? '');
    return ['http:', 'https:'].includes(parsed.protocol) ? undefined : 'Must start with http:// or https://';
  } catch {
    return 'Enter an absolute URL, e.g. https://app.example.com/';
  }
};

/** Empty is fine; otherwise the value must pass `validate`. */
export const optional =
  (validate: Validator): Validator =>
  (value) =>
    value ? validate(value) : undefined;

/** Lowercase letters, digits and dashes – project and stage names. */
export const NAME = /^[a-z0-9][a-z0-9-]*$/;
/** Letters, digits, dashes and underscores – spec names. */
export const SPEC_NAME = /^[a-z0-9][a-z0-9-_]*$/i;
