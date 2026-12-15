import type { Validate } from '../../components/TextField.js';

/** An option of a choice or list field. */
export interface Choice {
  value: string;
  label?: string;
  hint?: string;
  /** Shown in red, e.g. a production stage. */
  danger?: boolean;
}

/**
 * A field of a form:
 * - `choice`: options in one line, ←→ move, Space toggles (`multiple`) or picks;
 * - `text`: one line of text;
 * - `list`: options one per line, ↑↓ move, typing filters – the option under the cursor is the value.
 */
export type Field =
  | {
      kind: 'choice';
      name: string;
      label: string;
      options: Choice[];
      multiple?: boolean;
      /** At least one option (multiple) must be chosen. */
      required?: boolean;
      hint?: string;
    }
  | { kind: 'text'; name: string; label: string; placeholder?: string; validate?: Validate; hint?: string }
  | { kind: 'list'; name: string; label: string; options: Choice[]; rows?: number; hint?: string };

export type Value = string | string[];
export type Values = Record<string, Value>;

export const labelOf = (choice: Choice): string => choice.label ?? choice.value;

/** Values of a multiple choice. */
export function listValue(value: Value | undefined): string[] {
  return Array.isArray(value) ? value : value ? [value] : [];
}

export function textValue(value: Value | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

/** Picks an option: toggles it in a multiple choice, replaces the value of a single one. */
export function pick(
  field: Extract<Field, { kind: 'choice' }>,
  value: Value | undefined,
  option: string,
): Value {
  if (!field.multiple) {
    return option;
  }
  const current = listValue(value);
  return current.includes(option)
    ? current.filter((candidate) => candidate !== option)
    : field.options
        .map((choice) => choice.value)
        .filter((candidate) => [...current, option].includes(candidate));
}

/** All options of a multiple choice, or none if all are chosen already. */
export function pickAll(field: Extract<Field, { kind: 'choice' }>, value: Value | undefined): Value {
  const current = listValue(value);
  return current.length === field.options.length ? [] : field.options.map((choice) => choice.value);
}

/** Options of a list field matching the filter: every word in the label, value or hint (case-insensitive). */
export function filterChoices(options: Choice[], filter: string): Choice[] {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length === 0
    ? options
    : options.filter((option) => {
        const text = `${labelOf(option)} ${option.value} ${option.hint ?? ''}`.toLowerCase();
        return words.every((word) => text.includes(word));
      });
}

/** Problems of the values, by field name; empty when the form can be submitted. */
export function validate(fields: Field[], values: Values): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const value = values[field.name];
    if (field.kind === 'choice' && field.required && listValue(value).length === 0) {
      errors[field.name] = field.multiple ? 'Choose at least one (Space)' : 'Choose one';
    }
    if (field.kind === 'list' && field.options.length > 0 && value === undefined) {
      errors[field.name] = 'Choose one';
    }
    if (field.kind === 'text' && field.validate) {
      const problem = field.validate(textValue(value));
      if (problem) {
        errors[field.name] = problem instanceof Error ? problem.message : problem;
      }
    }
  }
  return errors;
}

/** The values with every field filled: first option of single choices and lists, empty text. */
export function withDefaults(fields: Field[], values: Values): Values {
  const filled: Values = { ...values };
  for (const field of fields) {
    const value = filled[field.name];
    const known = (option: string) =>
      field.kind === 'text' ? true : field.options.some((choice) => choice.value === option);
    if (field.kind === 'choice' && field.multiple) {
      filled[field.name] = listValue(value).filter(known);
    } else if (field.kind !== 'text' && (value === undefined || !known(textValue(value)))) {
      const first = field.options[0]?.value;
      if (first === undefined) {
        delete filled[field.name];
      } else {
        filled[field.name] = first;
      }
    } else if (field.kind === 'text' && value === undefined) {
      filled[field.name] = '';
    }
  }
  return filled;
}
