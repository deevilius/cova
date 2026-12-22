import { IntegrationError } from '@comdirect-qa/cova-integrations';

/**
 * A problem with Confluence the user can fix – missing settings, a wrong page reference, a page that does not exist.
 * Its message is meant to be shown as it is, without a stack trace.
 */
export class ConfluenceError extends IntegrationError {
  constructor(message: string) {
    super(message, 'Confluence');
    this.name = 'ConfluenceError';
  }
}
