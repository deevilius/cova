import type { Fetch } from '@comdirect-qa/cova-integrations';

import { type ConfluenceClient, type ConfluenceSettings, confluenceSettings } from './client.js';
import { CloudClient } from './cloud.js';
import { ServerClient } from './server.js';

export * from './client.js';
export { ConfluenceError } from './errors.js';
export { markdownToStorage, storageToMarkdown, storageToText } from './convert.js';
export { describeRef, type PageRef, parsePageRef } from './pageRef.js';
export { CloudClient } from './cloud.js';
export { ServerClient } from './server.js';

/** The client for the configured Confluence (Server / Data Center or Cloud). */
export function createClient(
  settings: ConfluenceSettings = confluenceSettings(),
  fetchImpl?: Fetch,
): ConfluenceClient {
  return settings.flavor === 'cloud'
    ? new CloudClient(settings, fetchImpl)
    : new ServerClient(settings, fetchImpl);
}
