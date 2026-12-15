import {
  type Comment,
  type ConfluenceClient,
  type ConfluenceSettings,
  type Fetch,
  Http,
  isCovaComment,
  notFound,
  type Page,
  type PostedComment,
} from './client.js';
import type { PageRef } from './pageRef.js';

interface V2Page {
  id: string;
  title: string;
  spaceId?: string;
  version?: { number: number };
  body?: { storage?: { value: string } };
  _links?: { webui?: string };
}

interface V2Comment {
  id: string;
  version?: { authorId?: string; createdAt?: string };
  body?: { storage?: { value: string } };
  _links?: { webui?: string };
}

interface V2Results<T> {
  results: T[];
  _links?: { next?: string };
}

/** Confluence Cloud: REST API v2 with e-mail + API token (Basic). */
export class CloudClient implements ConfluenceClient {
  readonly flavor = 'cloud' as const;
  private readonly http: Http;
  private readonly names = new Map<string, string>();

  constructor(
    private readonly settings: ConfluenceSettings,
    fetchImpl?: Fetch,
  ) {
    this.http = new Http(settings, fetchImpl);
  }

  private get wiki(): string {
    return `${this.settings.baseUrl}/wiki`;
  }

  async getPage(ref: PageRef): Promise<Page> {
    let page: V2Page | undefined;
    if ('id' in ref) {
      page = await this.http.request<V2Page>(
        'GET',
        `${this.wiki}/api/v2/pages/${encodeURIComponent(ref.id)}?body-format=storage`,
        undefined,
        `Confluence page ${ref.id}`,
      );
    } else {
      const spaces = await this.http.request<V2Results<{ id: string }>>(
        'GET',
        `${this.wiki}/api/v2/spaces?keys=${encodeURIComponent(ref.spaceKey)}`,
      );
      const spaceId = spaces.results[0]?.id;
      if (spaceId) {
        const found = await this.http.request<V2Results<V2Page>>(
          'GET',
          `${this.wiki}/api/v2/spaces/${spaceId}/pages?title=${encodeURIComponent(ref.title)}&body-format=storage`,
        );
        page = found.results[0];
      }
    }
    if (!page) {
      throw notFound(ref);
    }
    return {
      id: page.id,
      title: page.title,
      spaceKey: page.spaceId ? await this.spaceKey(page.spaceId) : undefined,
      version: page.version?.number ?? 0,
      url: page._links?.webui ? `${this.wiki}${page._links.webui}` : `${this.wiki}/pages/${page.id}`,
      storage: page.body?.storage?.value ?? '',
    };
  }

  private async spaceKey(spaceId: string): Promise<string | undefined> {
    try {
      const space = await this.http.request<{ key?: string }>('GET', `${this.wiki}/api/v2/spaces/${spaceId}`);
      return space.key;
    } catch {
      return undefined;
    }
  }

  async listComments(pageId: string): Promise<Comment[]> {
    const topLevel = await this.collect(
      `${this.wiki}/api/v2/pages/${encodeURIComponent(pageId)}/footer-comments?body-format=storage&limit=100`,
    );
    const comments: Comment[] = [];
    const visit = async (comment: V2Comment, parentId?: string) => {
      comments.push(await this.toComment(comment, parentId));
      const replies = await this.collect(
        `${this.wiki}/api/v2/footer-comments/${comment.id}/children?body-format=storage&limit=100`,
      );
      for (const reply of replies) {
        await visit(reply, comment.id);
      }
    };
    for (const comment of topLevel) {
      await visit(comment);
    }
    return comments.sort((a, b) => a.created.localeCompare(b.created));
  }

  private async collect(first: string): Promise<V2Comment[]> {
    const all: V2Comment[] = [];
    let next: string | undefined = first;
    while (next) {
      const page: V2Results<V2Comment> = await this.http.request(
        'GET',
        next,
        undefined,
        'Confluence comments',
      );
      all.push(...page.results);
      // v2 returns the next link relative to the site, e.g. /wiki/api/v2/…?cursor=…
      next = page._links?.next ? `${this.settings.baseUrl}${page._links.next}` : undefined;
    }
    return all;
  }

  private async toComment(comment: V2Comment, parentId?: string): Promise<Comment> {
    const storage = comment.body?.storage?.value ?? '';
    return {
      id: comment.id,
      parentId,
      author: await this.displayName(comment.version?.authorId),
      created: comment.version?.createdAt ?? '',
      storage,
      isCova: isCovaComment(storage),
    };
  }

  private async displayName(accountId: string | undefined): Promise<string> {
    if (!accountId) {
      return '?';
    }
    if (!this.names.has(accountId)) {
      try {
        const user = await this.http.request<{ displayName?: string }>(
          'GET',
          `${this.wiki}/rest/api/user?accountId=${encodeURIComponent(accountId)}`,
        );
        this.names.set(accountId, user.displayName ?? accountId);
      } catch {
        this.names.set(accountId, accountId);
      }
    }
    return this.names.get(accountId)!;
  }

  async addComment(pageId: string, storage: string): Promise<PostedComment> {
    const created = await this.http.request<V2Comment>(
      'POST',
      `${this.wiki}/api/v2/footer-comments`,
      { pageId, body: { representation: 'storage', value: storage } },
      'Posting the comment',
    );
    return {
      id: created.id,
      url: created._links?.webui
        ? `${this.wiki}${created._links.webui}`
        : `${this.wiki}/pages/viewpage.action?pageId=${pageId}&focusedCommentId=${created.id}`,
    };
  }

  async currentUser(): Promise<string> {
    const user = await this.http.request<{ displayName?: string }>(
      'GET',
      `${this.wiki}/rest/api/user/current`,
    );
    return user.displayName ?? '?';
  }
}
