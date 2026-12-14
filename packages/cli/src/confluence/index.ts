import { type ConfluenceClient, type ConfluenceSettings, confluenceSettings, type Fetch } from './client';
import { CloudClient } from './cloud';
import { ServerClient } from './server';

export * from './client';
export { markdownToStorage, storageToMarkdown, storageToText } from './convert';
export { describeRef, type PageRef, parsePageRef } from './pageRef';
export { CloudClient } from './cloud';
export { ServerClient } from './server';

/** The client for the configured Confluence (Server / Data Center or Cloud). */
export function createClient(
  settings: ConfluenceSettings = confluenceSettings(),
  fetchImpl?: Fetch,
): ConfluenceClient {
  return settings.flavor === 'cloud'
    ? new CloudClient(settings, fetchImpl)
    : new ServerClient(settings, fetchImpl);
}
