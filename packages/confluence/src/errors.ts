/**
 * A problem the user can fix – missing settings, a wrong page reference, a page that does not exist, a rejected
 * request. Its message is meant to be shown as it is, without a stack trace.
 */
export class ConfluenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfluenceError';
  }
}
