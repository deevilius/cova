import fs from 'node:fs';
import path from 'node:path';

import { type EnvironmentDefinition, findEnvironment } from '@comdirect-qa/cova-core';

import { specKinds } from '@comdirect-qa/cova-engine/templates.js';
import { HttpError, optionalString, requiredString, stringList } from './http.js';

/** A test run as the run screen asks for it. */
export interface RunRequest {
  project: string;
  stage: string;
  browsers: string[];
  tags: string[];
  excludeTags: string[];
  /** Only the specs of these domains; not together with `target` or `targets`. */
  domains: string[];
  lastFailed: boolean;
  /** One spec file or `file:line`, relative to the project (`spec/web/shop/cart/cart.spec.ts:12`). */
  target?: string;
  /** Several spec files (the specs an agent wrote) – instead of `target`. */
  targets?: string[];
}

const BROWSER = /^[a-z][a-z0-9-]*$/;
const DOMAIN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TAG = /^@?[\w-]+$/;
const TARGET = /^spec\/[\w\-./]+\.spec\.ts(:\d+)?$/;

/** Tags as Playwright sees them: with a leading `@`. */
export function normalizeTag(tag: string): string {
  return tag.startsWith('@') ? tag : `@${tag}`;
}

/**
 * Validates a run (or debug) request against the stages of the project. A production stage must be confirmed by
 * typing its name (`confirm`) – the same rule as at the terminal, enforced here on the server, so no page and no
 * script can skip it.
 */
export function parseRunRequest(
  body: Record<string, unknown>,
  project: string,
  environments: EnvironmentDefinition[],
): RunRequest {
  const stage = requiredString(body, 'stage');
  const environment = findEnvironment(environments, stage);
  if (!environment) {
    throw new HttpError(404, `Project "${project}" has no stage "${stage}".`);
  }
  if (environment.production && optionalString(body, 'confirm') !== stage) {
    throw new HttpError(409, `${stage} is a production stage. Type its name to confirm.`, {
      production: stage,
    });
  }
  const browsers = stringList(body, 'browsers');
  const bad = browsers.find((browser) => !BROWSER.test(browser));
  if (bad) {
    throw new HttpError(400, `"${bad}" is not a browser name.`);
  }
  const tags = stringList(body, 'tags');
  const excludeTags = stringList(body, 'excludeTags');
  const badTag = [...tags, ...excludeTags].find((tag) => !TAG.test(tag));
  if (badTag) {
    throw new HttpError(400, `"${badTag}" is not a tag.`);
  }
  const domains = stringList(body, 'domains');
  const badDomain = domains.find((domain) => !DOMAIN.test(domain));
  if (badDomain) {
    throw new HttpError(400, `"${badDomain}" is not a domain.`);
  }
  const checkTarget = (value: string) => {
    const target = value.replaceAll('\\', '/');
    if (!TARGET.test(target) || target.split('/').includes('..')) {
      throw new HttpError(400, `"${target}" is not a spec of the project (spec/…/name.spec.ts[:line]).`);
    }
    return target;
  };
  const single = optionalString(body, 'target');
  const target = single ? checkTarget(single) : undefined;
  const targets = stringList(body, 'targets').map(checkTarget);
  if (targets.length > 50) {
    throw new HttpError(400, 'At most 50 specs at once.');
  }
  if (domains.length && (target || targets.length)) {
    throw new HttpError(400, 'Choose either domains or specs, not both.');
  }
  return {
    project,
    stage,
    browsers,
    tags: tags.map(normalizeTag),
    excludeTags: excludeTags.map(normalizeTag),
    domains,
    lastFailed: body.lastFailed === true,
    ...(target ? { target } : {}),
    ...(targets.length ? { targets } : {}),
  };
}

/** Whether `file` is inside `root` (after resolving `..` and symbolic path parts). */
export function isInside(root: string, file: string): boolean {
  const base = path.resolve(root);
  const resolved = path.resolve(base, file);
  return resolved === base || resolved.startsWith(base + path.sep);
}

/** A trace of a project's last run: an existing `.zip` below the project's `target/` folder – never any file. */
export function parseTracePath(root: string, trace: unknown): string {
  if (typeof trace !== 'string' || !trace.endsWith('.zip')) {
    throw new HttpError(400, 'Not a trace file.');
  }
  const target = path.join(root, 'target');
  if (!isInside(target, trace) || !fs.existsSync(path.resolve(target, trace))) {
    throw new HttpError(404, 'The trace does not exist (any more). Run the test again.');
  }
  return path.resolve(target, trace);
}

/** What the create screen can make. */
export type CreateRequest =
  | { kind: 'spec'; project: string; specKind: string; name: string }
  | { kind: 'stage'; project: string; name: string; baseUrl: string; apiUrl?: string; withDatabase: boolean }
  | { kind: 'project'; name: string; baseUrl?: string; apiUrl?: string };

/** Validates a create request (the commands check names and URLs once more). Never overwrites files. */
export function parseCreateRequest(body: Record<string, unknown>): CreateRequest {
  const kind = requiredString(body, 'kind');
  if (kind === 'spec') {
    const specKind = requiredString(body, 'specKind');
    if (!(specKinds as readonly string[]).includes(specKind)) {
      throw new HttpError(400, `Spec kinds: ${specKinds.join(', ')}.`);
    }
    return { kind, project: requiredString(body, 'project'), specKind, name: requiredString(body, 'name') };
  }
  if (kind === 'stage') {
    return {
      kind,
      project: requiredString(body, 'project'),
      name: requiredString(body, 'name'),
      baseUrl: requiredString(body, 'baseUrl'),
      apiUrl: optionalString(body, 'apiUrl'),
      withDatabase: body.withDatabase === true,
    };
  }
  if (kind === 'project') {
    const name = requiredString(body, 'name');
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
      throw new HttpError(400, `Project names use lowercase letters, digits and dashes. Got "${name}".`);
    }
    return { kind, name, baseUrl: optionalString(body, 'baseUrl'), apiUrl: optionalString(body, 'apiUrl') };
  }
  throw new HttpError(400, `Can't create "${kind}". Choose spec, stage or project.`);
}
