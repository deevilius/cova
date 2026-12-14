import { HtmlReporter, type HtmlReporterConfig } from '@serenity-js/html-reporter';
import type {
  ListensToDomainEvents,
  Stage,
  StageCrewMember,
  StageCrewMemberBuilder,
  StageCrewMemberBuilderDependencies,
  Timestamp,
} from '@serenity-js/core';
import {
  ActivityFinished,
  ActivityRelatedArtifactGenerated,
  ActivityStarts,
  ArtifactGenerated,
  type DomainEvent,
  SceneFinished,
} from '@serenity-js/core/events';
import {
  ActivityDetails,
  type Artifact,
  type CorrelationId,
  Name,
  type Outcome,
  ProblemIndication,
} from '@serenity-js/core/model';

import { createRedactor, type RedactionOptions, type Redactor } from './redact';

export interface RedactingHtmlReporterConfig {
  /** Options of the Serenity/JS HTML reporter. */
  htmlReporter?: HtmlReporterConfig;
  /** What to redact in addition to the defaults (passwords, PINs, TANs, tokens, auth headers, cookies). */
  redact?: RedactionOptions & {
    /**
     * Names of environment variables whose values are redacted, e.g. the secrets of the environment. The values are
     * read when the reporter is built – never put them into `values`: reporter options are written to files such as
     * Playwright's `results.json`.
     */
    variables?: string[];
  };
}

/** Redaction options with the values of `variables` looked up in `env`. */
export function resolveRedaction(
  redact: RedactingHtmlReporterConfig['redact'] = {},
  env: NodeJS.ProcessEnv = process.env,
): RedactionOptions {
  const { variables = [], ...options } = redact;
  const secrets = variables.map((name) => env[name]).filter((value): value is string => Boolean(value));
  return { ...options, values: [...(options.values ?? []), ...secrets] };
}

const BINARY_ARTIFACTS = new Set(['Photo']);

/**
 * Serenity/JS HTML reporter that redacts sensitive data – passwords, PINs, TANs, tokens,
 * authorization headers, session cookies and the secrets of the environment – from every artifact
 * (HTTP requests and responses, SQL statements, JSON and text attachments) before it is written to the report.
 *
 * Used by {@link defineCovaConfig} instead of the plain HTML reporter.
 */
export class RedactingHtmlReporter implements StageCrewMember {
  static fromJSON(config: RedactingHtmlReporterConfig = {}): StageCrewMemberBuilder<RedactingHtmlReporter> {
    return {
      build: (dependencies: StageCrewMemberBuilderDependencies) =>
        new RedactingHtmlReporter(
          HtmlReporter.fromJSON(config.htmlReporter).build(dependencies),
          createRedactor(resolveRedaction(config.redact)),
        ),
    };
  }

  constructor(
    private readonly reporter: ListensToDomainEvents & Partial<StageCrewMember>,
    private readonly redact: Redactor,
  ) {}

  assignedTo(stage: Stage): StageCrewMember {
    this.reporter.assignedTo?.(stage);
    return this;
  }

  notifyOf(event: DomainEvent): void {
    this.reporter.notifyOf(redactEvent(event, this.redact));
  }
}

export function redactEvent(event: DomainEvent, redact: Redactor): DomainEvent {
  if (event instanceof ActivityStarts) {
    return redactActivityStarts(event, redact);
  }
  if (event instanceof ActivityFinished) {
    return redactActivityFinished(event, redact);
  }
  if (event instanceof SceneFinished) {
    const outcome = redactOutcome(event.outcome, redact);
    return outcome === event.outcome
      ? event
      : new SceneFinished(event.sceneId, event.details, outcome, event.timestamp);
  }
  if (!(event instanceof ArtifactGenerated) || BINARY_ARTIFACTS.has(event.artifact.constructor.name)) {
    return event;
  }

  const artifact = redactArtifact(event.artifact, redact);
  if (artifact === event.artifact) {
    return event;
  }

  return event instanceof ActivityRelatedArtifactGenerated
    ? new ActivityRelatedArtifactGenerated(
        event.sceneId,
        event.activityId,
        event.name,
        artifact,
        event.timestamp,
      )
    : new ArtifactGenerated(event.sceneId, event.name, artifact, event.timestamp);
}

type ActivityStartsType = new (
  sceneId: CorrelationId,
  activityId: CorrelationId,
  details: ActivityDetails,
  timestamp?: Timestamp,
) => ActivityStarts;

type ActivityFinishedType = new (
  sceneId: CorrelationId,
  activityId: CorrelationId,
  details: ActivityDetails,
  outcome: Outcome,
  timestamp?: Timestamp,
) => ActivityFinished;

// Activity descriptions may contain answered values, e.g. `#actor adds cookie { value: … }`
function redactActivityStarts(event: ActivityStarts, redact: Redactor): DomainEvent {
  const details = redactDetails(event.details, redact);
  if (details === event.details) {
    return event;
  }
  const EventType = event.constructor as ActivityStartsType;
  return new EventType(event.sceneId, event.activityId, details, event.timestamp);
}

function redactActivityFinished(event: ActivityFinished, redact: Redactor): DomainEvent {
  const details = redactDetails(event.details, redact);
  const outcome = redactOutcome(event.outcome, redact);
  if (details === event.details && outcome === event.outcome) {
    return event;
  }
  const EventType = event.constructor as ActivityFinishedType;
  return new EventType(event.sceneId, event.activityId, details, outcome, event.timestamp);
}

function redactDetails(details: ActivityDetails, redact: Redactor): ActivityDetails {
  const name = redact(details.name.value) as string;
  return name === details.name.value ? details : new ActivityDetails(new Name(name), details.location);
}

// Error messages and stack traces may contain request configs, SQL or secrets
function redactOutcome(outcome: Outcome, redact: Redactor): Outcome {
  if (!(outcome instanceof ProblemIndication) || !(outcome.error instanceof Error)) {
    return outcome;
  }
  const error = redactError(outcome.error, redact);
  if (error === outcome.error) {
    return outcome;
  }
  const OutcomeType = outcome.constructor as new (error: Error) => Outcome;
  return new OutcomeType(error);
}

function redactError(error: Error, redact: Redactor): Error {
  const message = redact(error.message) as string;
  const stack = error.stack === undefined ? undefined : (redact(error.stack) as string);
  if (message === error.message && stack === error.stack) {
    return error;
  }
  const copy = Object.create(Object.getPrototypeOf(error) as object) as Error;
  for (const key of Object.keys(error)) {
    (copy as unknown as Record<string, unknown>)[key] = redact(
      (error as unknown as Record<string, unknown>)[key],
    );
  }
  Object.defineProperty(copy, 'message', { value: message, writable: true, configurable: true });
  Object.defineProperty(copy, 'stack', { value: stack, writable: true, configurable: true });
  return copy;
}

function redactArtifact(artifact: Artifact, redact: Redactor): Artifact {
  let decoded: unknown;
  try {
    decoded = artifact.map((value: unknown) => value);
  } catch {
    return artifact;
  }

  const redacted = redact(decoded);
  if (JSON.stringify(redacted) === JSON.stringify(decoded)) {
    return artifact;
  }

  const ArtifactType = artifact.constructor as new (base64EncodedValue: string) => Artifact;
  const serialised = JSON.stringify(redacted); // JSON-based artifacts (JSONData, HTTPRequestResponse, TextData) store JSON
  return new ArtifactType(Buffer.from(serialised, 'utf8').toString('base64'));
}
