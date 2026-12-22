# @comdirect-qa/cova-confluence

Confluence client of [COVA](../../README.md), used by `cova confluence` and `cova ai check`. HTTP goes through
the client of `cova-integrations`: time limit, proxy and certificate hints, tokens never in a message.

- `createClient()` – the client for the configured Confluence: Server / Data Center (`ServerClient`, REST v1,
  personal access token) or Cloud (`CloudClient`, REST v2, e-mail + API token).
- `confluenceSettings()` – reads `CONFLUENCE_URL`, `CONFLUENCE_TOKEN`, `CONFLUENCE_EMAIL` (Cloud) and optionally
  `CONFLUENCE_FLAVOR=server|cloud` from the environment; `*.atlassian.net` means Cloud.
- Client methods: `getPage`, `listComments` (with replies), `addComment`, `currentUser`.
- `parsePageRef()` – page id or URL (`…?pageId=…`, `/display/SPACE/Title`, `/wiki/spaces/KEY/pages/…`).
- `storageToMarkdown()`, `storageToText()`, `markdownToStorage()` – between the Confluence storage format and
  Markdown; `isCovaComment()` recognises comments COVA posted.
- `ConfluenceError` – a problem the user can fix (missing settings, wrong page); a rejected request is an
  `IntegrationError`, its base class. The message is meant to be shown as it is.

```ts
import { createClient, parsePageRef, storageToMarkdown } from '@comdirect-qa/cova-confluence';

const client = createClient();
const page = await client.getPage(
  parsePageRef('https://confluence.example.com/pages/viewpage.action?pageId=42'),
);
console.log(storageToMarkdown(page.storage));
```

Setup and the requirement check: [docs/guide/requirements-review.md](../../docs/guide/requirements-review.md).
