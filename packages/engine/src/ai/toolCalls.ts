import path from 'node:path';

import type { ElicitationRequest, PermissionOption, ToolCall } from './session.js';

/**
 * What a step of an agent is about: its files, its command and the answers a tester gets offered. The guard rails
 * decide on these, so they live next to them (a guard-rail path) and not with the terminal chat that shows them.
 */

/** The files of one edit (Copilot reports them as `diff` content, other agents as `locations`), from the root. */
export function editedFiles(call: ToolCall, root: string): string[] {
  const paths = [
    ...(call.content ?? []).filter((item) => item.type === 'diff' && item.path).map((item) => item.path!),
    ...(call.locations ?? []).map((location) => location.path),
  ];
  return [
    ...new Set(
      paths.map((file) =>
        (path.isAbsolute(file) ? path.relative(root, file) : file).split(path.sep).join('/'),
      ),
    ),
  ];
}

/** Files the agent changed, as paths from the repository root. */
export function changedFiles(calls: Iterable<ToolCall>, root: string): string[] {
  const files = new Set<string>();
  for (const call of calls) {
    if (call.kind === 'edit' && call.status === 'completed') {
      editedFiles(call, root).forEach((file) => files.add(file));
    }
  }
  return [...files].sort();
}

/** The shell command of a tool call, if it is one. */
export function shellCommand(call: ToolCall): string | undefined {
  if (call.kind !== 'execute') {
    return undefined;
  }
  const raw = call.rawInput as { command?: unknown } | undefined;
  return typeof raw?.command === 'string' ? raw.command : call.title;
}

/** The choices cova offers for a permission request: allow once or deny – never "always", which Copilot stores. */
export function permissionChoices(options: PermissionOption[]): { value: string; label: string }[] {
  const allow = options.find((option) => option.kind === 'allow_once');
  const deny = options.find((option) => option.kind === 'reject_once');
  const choices = [
    ...(allow ? [{ value: allow.optionId, label: 'Allow once' }] : []),
    ...(deny ? [{ value: deny.optionId, label: 'Deny' }] : []),
  ];
  return choices.length > 0
    ? choices
    : options
        .filter((option) => !option.kind.endsWith('_always'))
        .map((option) => ({ value: option.optionId, label: option.name }));
}

/** The option that means "no" – used for Esc. */
export function denyOption(options: PermissionOption[]): string | undefined {
  return options.find((option) => option.kind.startsWith('reject'))?.optionId;
}

export interface FormField {
  name: string;
  kind: 'select' | 'confirm' | 'text' | 'number';
  message: string;
  hint?: string;
  options?: string[];
  initial?: unknown;
  required: boolean;
}

/** One prompt per property of the requested schema; a single field carries the agent's question itself. */
export function formFields(request: ElicitationRequest): FormField[] {
  const properties = Object.entries(request.requestedSchema?.properties ?? {});
  const required = new Set(request.requestedSchema?.required ?? []);
  return properties.map(([name, property]) => {
    const label = property.title ?? name;
    const kind: FormField['kind'] = property.enum
      ? 'select'
      : property.type === 'boolean'
        ? 'confirm'
        : property.type === 'number' || property.type === 'integer'
          ? 'number'
          : 'text';
    return {
      name,
      kind,
      message: properties.length === 1 && request.message ? request.message : label,
      hint:
        properties.length === 1 && request.message ? (property.description ?? label) : property.description,
      options: property.enum,
      initial: property.default,
      required: required.has(name),
    };
  });
}
