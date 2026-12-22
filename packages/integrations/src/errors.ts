/**
 * A problem the user can fix – missing settings, a rejected token, an unknown id, an unreachable host. Its message is
 * meant to be shown as it is, without a stack trace, and never contains a token.
 */
export class IntegrationError extends Error {
  constructor(
    message: string,
    /** The service the problem belongs to: `Jira`, `Octane`, `Jenkins`, `Confluence`, `credentials`. */
    readonly service: string,
    /** HTTP status of a rejected request; undefined when the request did not get an answer. */
    readonly status?: number,
  ) {
    super(message);
    this.name = 'IntegrationError';
  }
}
