import type { Fetch, HttpClient } from '@comdirect-qa/cova-integrations';

import {
  type Comment,
  type ConfluenceClient,
  type ConfluenceSettings,
  confluenceHttp,
  isCovaComment,
  notFound,
  type Page,
  type PostedComment,
} from './client.js';
import type { PageRef } from './pageRef.js';

interface Content {
  id: string;
  type: string;
  title: string;
  space?: { key: string };
  version?: { number: number };
  body?: { storage?: { value: string } };
  history?: { createdBy?: { displayName?: string; username?: string }; createdDate?: string };
  ancestors?: { id: string; type: string }[];
  _links?: { webui?: string; base?: string };
}

interface Results<T> {
  results: T[];
  _links?: { next?: string };
}

const PAGE_EXPAND = 'body.storage,version,space';

/** Confluence Server / Data Center: REST API v1 with a personal access token (Bearer). */
export class ServerClient implements ConfluenceClient {
  readonly flavor = 'server' as const;
  private readonly http: HttpClient;

  constructor(
    private readonly settings: ConfluenceSettings,
    fetchImpl?: Fetch,
  ) {
    this.http = confluenceHttp(settings, fetchImpl);
  }

  async getPage(ref: PageRef): Promise<Page> {
    let content: Content | undefined;
    if ('id' in ref) {
      content = await this.http.json<Content>(
        'GET',
        `/rest/api/content/${encodeURIComponent(ref.id)}?expand=${PAGE_EXPAND}`,
        { what: `Confluence page ${ref.id}` },
      );
    } else {
      const query = new URLSearchParams({ spaceKey: ref.spaceKey, title: ref.title, expand: PAGE_EXPAND });
      const found = await this.http.json<Results<Content>>('GET', `/rest/api/content?${query.toString()}`);
      content = found.results[0];
    }
    if (!content) {
      throw notFound(ref);
    }
    return {
      id: content.id,
      title: content.title,
      spaceKey: content.space?.key,
      version: content.version?.number ?? 0,
      url: `${this.settings.baseUrl}/pages/viewpage.action?pageId=${content.id}`,
      storage: content.body?.storage?.value ?? '',
    };
  }

  async listComments(pageId: string): Promise<Comment[]> {
    const comments: Comment[] = [];
    let next: string | undefined =
      `/rest/api/content/${encodeURIComponent(pageId)}/child/comment` +
      '?expand=body.storage,history,ancestors&depth=all&limit=100';
    while (next) {
      const page: Results<Content> = await this.http.json('GET', next, { what: 'Confluence comments' });
      for (const content of page.results) {
        const storage = content.body?.storage?.value ?? '';
        const parent = content.ancestors?.filter((ancestor) => ancestor.type === 'comment').pop();
        comments.push({
          id: content.id,
          parentId: parent?.id,
          author: content.history?.createdBy?.displayName ?? content.history?.createdBy?.username ?? '?',
          created: content.history?.createdDate ?? '',
          storage,
          isCova: isCovaComment(storage),
        });
      }
      next = page._links?.next;
    }
    return comments.sort((a, b) => a.created.localeCompare(b.created));
  }

  async addComment(pageId: string, storage: string): Promise<PostedComment> {
    const created = await this.http.json<Content>('POST', '/rest/api/content', {
      what: 'Posting the comment',
      body: {
        type: 'comment',
        container: { id: pageId, type: 'page' },
        body: { storage: { value: storage, representation: 'storage' } },
      },
    });
    return {
      id: created.id,
      url: `${this.settings.baseUrl}/pages/viewpage.action?pageId=${pageId}&focusedCommentId=${created.id}#comment-${created.id}`,
    };
  }

  async currentUser(): Promise<string> {
    const user = await this.http.json<{ displayName?: string; username?: string }>(
      'GET',
      '/rest/api/user/current',
    );
    return user.displayName ?? user.username ?? '?';
  }
}
