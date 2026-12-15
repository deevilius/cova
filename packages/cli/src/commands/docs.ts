import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { CliError } from '../output.js';
import { style } from '../ui/theme.js';
import { findWorkspace } from '../workspace.js';

/** Short names for `cova docs <topic>` and the page they open. */
export const docTopics: Record<string, { page: string; title: string }> = {
  start: { page: 'guide/quick-start', title: 'Quick start – first green test in 5 minutes' },
  'getting-started': { page: 'guide/getting-started', title: 'Getting started' },
  environments: { page: 'guide/environments', title: 'Stages / environments' },
  secrets: { page: 'guide/environments#secrets', title: 'Secrets and .env files' },
  'writing-tests': { page: 'guide/writing-tests', title: 'Writing tests' },
  web: { page: 'guide/web', title: 'Web tests' },
  api: { page: 'guide/api', title: 'API tests' },
  hybrid: { page: 'guide/hybrid', title: 'Hybrid tests' },
  database: { page: 'guide/database', title: 'Oracle database' },
  accessibility: { page: 'guide/accessibility', title: 'Accessibility' },
  'test-data': { page: 'guide/test-data', title: 'Test data' },
  comdirect: { page: 'guide/comdirect', title: 'comdirect stages, tags, test customers' },
  reports: { page: 'guide/reports', title: 'Reports and history' },
  ci: { page: 'guide/ci', title: 'Jenkins' },
  ai: { page: 'guide/ai-assistant', title: 'AI assistant (Copilot)' },
  requirements: { page: 'guide/requirements-review', title: 'Checking requirements in Confluence' },
  agents: { page: 'guide/ai-assistant#from-the-terminal-cova-agent', title: 'COVA agents in the terminal' },
  cli: { page: 'cli', title: 'All CLI commands' },
  reference: { page: 'api/', title: 'API reference' },
  changelog: { page: 'changelog', title: 'Changelog' },
};

/**
 * Where the built documentation is: bundled with the CLI package (`<package>/docs`), or – in the COVA
 * repository – `docs/.vitepress/dist`.
 */
export function findDocs(cwd = process.cwd()): string | undefined {
  const candidates = [path.resolve(import.meta.dirname, '..', '..', 'docs')];
  const workspace = findWorkspace(cwd);
  if (workspace) {
    candidates.push(path.join(workspace.root, 'docs', '.vitepress', 'dist'));
  }
  return candidates.find((candidate) => fs.existsSync(path.join(candidate, 'index.html')));
}

/** The page of a topic: a known short name, else any page with that file name (`database`, `ci`, …). */
export function topicPage(root: string, topic: string | undefined): string | undefined {
  if (!topic) {
    return '';
  }
  const known = docTopics[topic.toLowerCase()];
  if (known) {
    return known.page;
  }
  const name = topic.toLowerCase().replace(/\.(md|html)$/, '');
  const match = listPages(root).find((page) => path.posix.basename(page) === name);
  return match;
}

function listPages(root: string, dir = ''): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      return entry.name === 'assets' ? [] : listPages(root, relative);
    }
    return entry.name.endsWith('.html') ? [relative.slice(0, -'.html'.length)] : [];
  });
}

export function formatTopics(): string {
  const width = Math.max(...Object.keys(docTopics).map((topic) => topic.length));
  return Object.entries(docTopics)
    .map(([topic, { title }]) => `  ${style.secondary(topic.padEnd(width))}  ${style.dim(title)}`)
    .join('\n');
}

/**
 * `cova docs [topic]` – serves the documentation on 127.0.0.1 and opens it in the browser. Nothing is hosted;
 * the docs come with the CLI. In CI (or with `open: false`) only prints where the docs are.
 */
export async function docs(topic: string | undefined, { open = !process.env.CI } = {}): Promise<number> {
  const root = findDocs();
  if (!root) {
    throw new CliError(
      'The documentation is not built. In the COVA repository run "npm run docs:build" (or "npm run docs" for a live preview).',
    );
  }
  const page = topicPage(root, topic);
  if (page === undefined) {
    console.log(`${style.yellow(`No page "${topic}".`)} Topics:\n${formatTopics()}`);
    return 1;
  }

  if (!open) {
    console.log(path.join(root, `${page.split('#')[0] || 'index'}.html`));
    return 0;
  }

  const server = await serveStatic(root);
  const url = `${serverUrl(server)}/${page}`;
  console.log(`${style.green('✔')} COVA docs: ${style.secondary(url)}  ${style.dim('(Ctrl+C to stop)')}`);
  openInBrowser(url);

  return new Promise((resolve) => {
    process.once('SIGINT', () => {
      server.close();
      resolve(0);
    });
  });
}

function serverUrl(server: http.Server): string {
  const { port } = server.address() as { port: number };
  return `http://127.0.0.1:${port}`;
}

/** A docs server that keeps running until it is closed – for the cova app, which opens many topics. */
export interface DocsServer {
  /** The URL of a topic (see {@link docTopics}); `undefined` for an unknown topic. */
  urlOf(topic: string | undefined): string | undefined;
  close(): void;
}

/** Serves the built documentation on 127.0.0.1 without blocking. */
export async function startDocsServer(): Promise<DocsServer> {
  const root = findDocs();
  if (!root) {
    throw new CliError(
      'The documentation is not built. In the COVA repository run "npm run docs:build" (or "npm run docs" for a live preview).',
    );
  }
  const server = await serveStatic(root);
  return {
    urlOf: (topic) => {
      const page = topicPage(root, topic);
      return page === undefined ? undefined : `${serverUrl(server)}/${page}`;
    },
    close: () => server.close(),
  };
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** File for a URL path in a VitePress build with clean URLs: `/a/b` → `a/b.html`, `/a/` → `a/index.html`. */
export function resolveDocFile(root: string, urlPath: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0]!.split('#')[0]!);
  } catch {
    return undefined;
  }
  const base = path.resolve(root);
  const requested = path.resolve(base, `.${decoded}`);
  if (requested !== base && !requested.startsWith(base + path.sep)) {
    return undefined;
  }
  const candidates = [requested, `${requested}.html`, path.join(requested, 'index.html')];
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
}

function serveStatic(root: string): Promise<http.Server> {
  const server = http.createServer((request, response) => {
    const file = resolveDocFile(root, request.url ?? '/') ?? path.join(root, '404.html');
    const status = file.endsWith('404.html') && !request.url?.includes('404') ? 404 : 200;
    response.writeHead(status, {
      'Content-Type': contentTypes[path.extname(file)] ?? 'application/octet-stream',
    });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

/** Opens a URL in the default browser, without a shell. */
export function openInBrowser(url: string): void {
  const [command, args] =
    process.platform === 'win32'
      ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  const child = spawn(command, args, { stdio: 'ignore', detached: true });
  child.on('error', () => console.log(style.dim(`Open ${url} in your browser.`)));
  child.unref();
}
