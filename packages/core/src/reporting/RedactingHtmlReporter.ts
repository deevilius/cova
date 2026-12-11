import { HtmlReporter, type HtmlReporterConfig } from '@serenity-js/html-reporter';
import type {
  ListensToDomainEvents,
  Stage,
  StageCrewMember,
  StageCrewMemberBuilder,
  StageCrewMemberBuilderDependencies,
} from '@serenity-js/core';
import {
  ActivityRelatedArtifactGenerated,
  ArtifactGenerated,
  type DomainEvent,
} from '@serenity-js/core/events';
import type { Artifact } from '@serenity-js/core/model';

import { createRedactor, type RedactionOptions, type Redactor } from './redact';

export interface RedactingHtmlReporterConfig {
  /** Options of the Serenity/JS HTML reporter. */
  htmlReporter?: HtmlReporterConfig;
  /** What to redact in addition to the defaults (passwords, PINs, TANs, tokens, auth headers, cookies). */
  redact?: RedactionOptions;
}

const BINARY_ARTIFACTS = new Set(['Photo']);

/**
 * Serenity/JS HTML reporter that redacts sensitive data – passwords, PINs, TANs, tokens,
 * authorization headers, session cookies and the secrets of the environment – from every artifact
 * (HTTP requests and responses, SQL statements, JSON and text attachments) before it is written to the report.
 *
 * Used by {@link defineVoightConfig} instead of the plain HTML reporter.
 */
export class RedactingHtmlReporter implements StageCrewMember {
  static fromJSON(config: RedactingHtmlReporterConfig = {}): StageCrewMemberBuilder<RedactingHtmlReporter> {
    return {
      build: (dependencies: StageCrewMemberBuilderDependencies) =>
        new RedactingHtmlReporter(
          HtmlReporter.fromJSON(config.htmlReporter).build(dependencies),
          createRedactor(config.redact),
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
