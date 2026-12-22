import fs from 'node:fs';
import path from 'node:path';

import type {
  FullConfig,
  Reporter,
  TestCase,
  TestError,
  TestResult,
  TestStep,
} from '@playwright/test/reporter';

import { createRedactor, type Redactor } from './redact';
import { type RedactingHtmlReporterConfig, resolveRedaction } from './RedactingHtmlReporter';

export interface ResultRedactorOptions {
  /** What to redact – the same settings as the Serenity/JS report. */
  redact?: RedactingHtmlReporterConfig['redact'];
  /** Playwright's `results.json`; its copy of the configuration, with every environment in it, is shortened. */
  resultsFile?: string;
}

/**
 * Playwright reporter that takes passwords, PINs, TANs, tokens and the secrets of the environment out of the results
 * themselves: messages, steps, console output, annotations and text attachments. Playwright writes `results.json`, the
 * JUnit XML and its HTML report from these results at the end of the run, so none of the files ever holds them.
 *
 * Added by {@link defineCovaConfig} as the last reporter: the Serenity/JS reporter reads the attachments before, with a
 * redaction of its own. Traces, videos and screenshots are files of the browser and stay as they are.
 */
export default class ResultRedactor implements Reporter {
  private readonly redact: Redactor;
  private readonly resultsFile?: string;
  private outputDirs: string[] = [];

  constructor(options: ResultRedactorOptions = {}) {
    this.redact = createRedactor(resolveRedaction(options.redact));
    this.resultsFile = options.resultsFile;
  }

  onBegin(config: FullConfig): void {
    this.outputDirs = [...new Set(config.projects.map(({ outputDir }) => outputDir))];
  }

  printsToStdio(): boolean {
    return false;
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    for (const error of result.errors) {
      this.cleanError(error);
    }
    if (result.error) {
      this.cleanError(result.error);
    }
    result.steps.forEach((step) => this.cleanStep(step));
    result.stdout = result.stdout.map((chunk) => this.cleanChunk(chunk));
    result.stderr = result.stderr.map((chunk) => this.cleanChunk(chunk));
    for (const annotation of [...test.annotations, ...(result.annotations ?? [])]) {
      if (annotation.description) {
        annotation.description = this.text(annotation.description);
      }
    }
    for (const attachment of result.attachments) {
      if (!/^text\/|json|xml/.test(attachment.contentType)) {
        continue;
      }
      if (attachment.body) {
        attachment.body = Buffer.from(this.text(attachment.body.toString('utf8')), 'utf8');
      }
      if (attachment.path) {
        this.cleanFile(attachment.path); // e.g. error-context.md with the content of the page
      }
    }
  }

  /** Playwright has written `results.json` by now: the reporters end one after another, this one last. */
  onEnd(): void {
    this.outputDirs.forEach((dir) => this.cleanEvents(path.join(dir, 'serenity')));
    if (!this.resultsFile || !fs.existsSync(this.resultsFile)) {
      return;
    }
    const report = JSON.parse(fs.readFileSync(this.resultsFile, 'utf8')) as {
      config?: Record<string, unknown>;
    };
    for (const projects of [report.config?.projects, report.config?.filteredProjects]) {
      if (Array.isArray(projects)) {
        projects.forEach((project: { use?: unknown }) => delete project.use);
      }
    }
    fs.writeFileSync(this.resultsFile, JSON.stringify(report, null, 2));
  }

  onError(error: TestError): void {
    this.cleanError(error);
  }

  private text(value: string): string {
    return String(this.redact(value));
  }

  /** What the workers told the Serenity/JS reporter; its report is written by now, and nothing reads them again. */
  private cleanEvents(dir: string): void {
    if (!fs.existsSync(dir)) {
      return;
    }
    for (const test of fs.readdirSync(dir)) {
      this.cleanFile(path.join(dir, test, 'events.ndjson'));
    }
  }

  private cleanFile(file: string): void {
    if (!fs.existsSync(file)) {
      return;
    }
    const content = fs.readFileSync(file, 'utf8');
    const clean = this.text(content);
    if (clean !== content) {
      fs.writeFileSync(file, clean);
    }
  }

  private cleanChunk(chunk: string | Buffer): string | Buffer {
    return typeof chunk === 'string'
      ? this.text(chunk)
      : Buffer.from(this.text(chunk.toString('utf8')), 'utf8');
  }

  private cleanStep(step: TestStep): void {
    (step as { title: string }).title = this.text(step.title);
    if (step.error) {
      this.cleanError(step.error);
    }
    step.steps.forEach((child) => this.cleanStep(child));
  }

  private cleanError(error: TestError): void {
    for (const key of ['message', 'stack', 'value', 'snippet'] as const) {
      const value = error[key];
      if (typeof value === 'string') {
        error[key] = this.text(value);
      }
    }
    if (error.cause) {
      this.cleanError(error.cause);
    }
  }
}
