import { Ability, type Answerable, d, Question, type QuestionAdapter } from '@serenity-js/core';

import type { CredentialsDefinition } from '../../config/schema';
import type { Resolved } from '../../config/secrets';
import type { ResolvedEnvironment } from '../../config/resolveEnvironment';

/**
 * Gives an actor knowledge of the environment under test (URLs, credentials, feature flags, vars).
 */
export class UseEnvironment extends Ability {
  static of(environment: ResolvedEnvironment): UseEnvironment {
    return new UseEnvironment(environment);
  }

  constructor(public readonly environment: ResolvedEnvironment) {
    super();
  }

  credentials(role: string): Resolved<CredentialsDefinition> {
    const credentials = this.environment.credentials[role];
    if (!credentials) {
      const available = Object.keys(this.environment.credentials);
      throw new Error(
        `No credentials for role "${role}" in environment "${this.environment.name}". ` +
          `Available: ${available.length > 0 ? available.join(', ') : '(none)'}`,
      );
    }
    return credentials;
  }

  url(path = '/'): string {
    return resolveRelativeTo(this.environment.baseUrl, path);
  }

  apiUrl(path = '/'): string {
    return resolveRelativeTo(this.environment.apiBaseUrl, path);
  }
}

/** Questions about the environment the actor is testing. */
export class Environment {
  static name(): QuestionAdapter<string> {
    return Question.about(
      'the name of the environment under test',
      (actor) => UseEnvironment.as(actor).environment.name,
    );
  }

  /** Absolute URL of a page of the web application, e.g. `Environment.url('/login')`. */
  static url(path: Answerable<string> = '/'): QuestionAdapter<string> {
    return Question.about(d`the URL of ${path}`, async (actor) =>
      UseEnvironment.as(actor).url(await actor.answer(path)),
    );
  }

  /** Absolute URL of an API endpoint, e.g. `Environment.apiUrl('/booking')`. */
  static apiUrl(path: Answerable<string> = '/'): QuestionAdapter<string> {
    return Question.about(d`the API URL of ${path}`, async (actor) =>
      UseEnvironment.as(actor).apiUrl(await actor.answer(path)),
    );
  }

  static username(role: string): QuestionAdapter<string> {
    return Question.about(
      `the username of ${role}`,
      (actor) => UseEnvironment.as(actor).credentials(role).username,
    );
  }

  static password(role: string): QuestionAdapter<string> {
    // the description never contains the secret itself
    return Question.about(
      `the password of ${role}`,
      (actor) => UseEnvironment.as(actor).credentials(role).password,
    );
  }

  static feature(flag: string): QuestionAdapter<boolean> {
    return Question.about(
      `feature flag ${flag}`,
      (actor) => UseEnvironment.as(actor).environment.features[flag] ?? false,
    );
  }

  static variable<T = unknown>(name: string): QuestionAdapter<T> {
    return Question.about(`environment variable ${name}`, (actor) => {
      const vars = UseEnvironment.as(actor).environment.vars;
      if (!(name in vars)) {
        throw new Error(
          `Variable "${name}" is not defined in environment "${UseEnvironment.as(actor).environment.name}"`,
        );
      }
      return vars[name] as T;
    }) as QuestionAdapter<T>;
  }
}

function ensureTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

/**
 * Paths are always relative to the base URL, also with a leading slash:
 * `/login` on `https://example.com/app/` → `https://example.com/app/login`. Absolute URLs are kept.
 */
export function resolveRelativeTo(baseUrl: string, path: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(path)) {
    return path;
  }
  return new URL(path.replace(/^\/+/, ''), ensureTrailingSlash(baseUrl)).toString();
}
