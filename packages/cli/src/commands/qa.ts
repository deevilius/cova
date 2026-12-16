import fs from 'node:fs';
import path from 'node:path';

/**
 * The test artefacts of a project in `qa/` (docs/decisions/0002-qa-artifact-layout.md):
 *
 * ```text
 * qa/README.md                              index, written by `cova qa index`
 * qa/features/<feature>/plan.md             test plan (front matter type: test-plan)
 * qa/sessions/<yyyy-mm-dd>-<area>/report.md exploration report (front matter type: exploration)
 * qa/<…>/assets/                            pictures the Markdown file links
 * qa/pages/<stage>/<page>.yml               ARIA snapshot kept with `cova browser snapshot --keep <page>`
 * ```
 *
 * `cova qa check` finds what breaks these rules, `cova qa index` writes the index. Pure file work, no browser.
 */

export const QA_DIR = 'qa';
export const INDEX_FILE = 'README.md';
export const PLAN_STATUSES = ['draft', 'reviewed', 'implemented', 'obsolete'] as const;
export const SESSION_STATUSES = ['open', 'triaged'] as const;
/** Pictures and other evidence larger than this do not belong in git. */
export const MAX_ASSET_BYTES = 500 * 1024;
/** Page snapshots older than this get a warning: take a fresh one. */
export const PAGE_WARN_DAYS = 90;
/** Page snapshots younger than this may be used for selectors without opening the page (rulebook MUST 6). */
export const PAGE_FRESH_DAYS = 30;

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SESSION = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type FrontMatterValue = string | string[];
export type FrontMatter = Record<string, FrontMatterValue>;

/**
 * The front matter of a Markdown file – the small part of YAML the artefacts use: `key: value`, quoted values,
 * lists as `[a, b]` or as `- a` lines below the key. Undefined when the file does not start with `---`.
 */
export function parseFrontMatter(text: string): { data: FrontMatter; body: string } | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) {
    return undefined;
  }
  const data: FrontMatter = {};
  let listKey: string | undefined;
  for (const raw of match[1]!.split(/\r?\n/)) {
    // a comment after whitespace – but not inside a quoted value
    const line = /^\s*(?:-\s+|[\w-]+:\s*)['"]/.test(raw)
      ? raw.trimEnd()
      : raw.replace(/\s+#.*$/, '').trimEnd();
    if (!line.trim() || line.trim().startsWith('#')) {
      continue;
    }
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && listKey) {
      (data[listKey] as string[]).push(unquote(item[1]!));
      continue;
    }
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!pair) {
      continue;
    }
    const [, key, value] = pair as unknown as [string, string, string];
    listKey = undefined;
    if (value === '') {
      data[key] = [];
      listKey = key;
    } else if (value.startsWith('[') && value.endsWith(']')) {
      data[key] = value
        .slice(1, -1)
        .split(',')
        .map((entry) => unquote(entry.trim()))
        .filter(Boolean);
    } else {
      data[key] = unquote(value);
    }
  }
  return { data, body: text.slice(match[0].length) };
}

function unquote(value: string): string {
  return /^(['"]).*\1$/.test(value) ? value.slice(1, -1) : value;
}

function text(data: FrontMatter, key: string): string | undefined {
  const value = data[key];
  return typeof value === 'string' && value ? value : undefined;
}

function list(data: FrontMatter, key: string): string[] {
  const value = data[key];
  return Array.isArray(value) ? value : typeof value === 'string' && value ? [value] : [];
}

export interface QaProblem {
  level: 'error' | 'warning';
  /** Relative to the project, forward slashes. */
  file: string;
  message: string;
}

export interface TestPlan {
  folder: string;
  file: string;
  title: string;
  status: string;
  source: string;
  specs: string[];
}

export interface Session {
  folder: string;
  file: string;
  title: string;
  date: string;
  status: string;
  charter: string;
  findings: number;
}

export interface PageSnapshot {
  stage: string;
  page: string;
  file: string;
  url: string;
  captured: string;
}

export interface QaScan {
  plans: TestPlan[];
  sessions: Session[];
  pages: PageSnapshot[];
  problems: QaProblem[];
}

const slash = (file: string) => file.split(path.sep).join('/');

function directories(dir: string): string[] {
  return fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : [];
}

function title(body: string, fallback: string): string {
  return /^#\s+(.+)$/m.exec(body)?.[1]?.trim() ?? fallback;
}

/** Rows of the first Markdown table below `## Findings`, header and separator not counted. */
export function countFindings(body: string): number {
  const section = /^##\s+Findings\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(body)?.[1] ?? '';
  const rows = section.split(/\r?\n/).filter((line) => line.trim().startsWith('|'));
  return Math.max(0, rows.length - 2);
}

/** Problems in the body of an artefact: evidence left in `target/`, links to files that are not there, big assets. */
function checkBody(root: string, file: string, body: string, problems: QaProblem[]): void {
  const links = [...body.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((match) => match[1]!);
  if (/target\/playwright-cli\//.test(body) || links.some((link) => /(?:^|\/)target\//.test(link))) {
    problems.push({
      level: 'error',
      file,
      message:
        'refers to target/ (git-ignored) – copy the evidence to assets/ next to the file and link it there',
    });
  }
  const dir = path.dirname(path.join(root, file));
  for (const link of links) {
    if (/^(?:[a-z]+:|#|\/)/i.test(link) || /(?:^|\/)target\//.test(link)) {
      continue;
    }
    const target = path.resolve(dir, decodeURI(link.split('#')[0]!));
    if (!fs.existsSync(target)) {
      problems.push({ level: 'error', file, message: `links ${link}, which does not exist` });
    }
  }
  const assets = path.join(dir, 'assets');
  if (fs.existsSync(assets)) {
    for (const asset of fs.readdirSync(assets)) {
      const size = fs.statSync(path.join(assets, asset)).size;
      if (size > MAX_ASSET_BYTES) {
        problems.push({
          level: 'error',
          file: slash(path.relative(root, path.join(assets, asset))),
          message: `${Math.round(size / 1024)} KB – evidence may be at most ${MAX_ASSET_BYTES / 1024} KB (crop or compress it)`,
        });
      }
    }
  }
}

function checkFrontMatter(
  file: string,
  data: FrontMatter,
  expected: { type: string; id: string; statuses: readonly string[]; required: string[] },
  problems: QaProblem[],
): void {
  const error = (message: string) => problems.push({ level: 'error', file, message });
  if (text(data, 'type') !== expected.type) {
    error(`front matter: type must be "${expected.type}"`);
  }
  if (text(data, 'id') !== expected.id) {
    error(`front matter: id must be "${expected.id}" (<project>/<folder>)`);
  }
  const status = text(data, 'status');
  if (!status || !expected.statuses.includes(status)) {
    error(`front matter: status must be one of ${expected.statuses.join(', ')}`);
  }
  for (const key of expected.required) {
    if (!text(data, key)) {
      error(`front matter: ${key} is missing`);
    }
  }
}

function scanPlans(root: string, project: string, problems: QaProblem[]): TestPlan[] {
  const features = path.join(root, QA_DIR, 'features');
  const plans: TestPlan[] = [];
  for (const folder of directories(features)) {
    const file = `${QA_DIR}/features/${folder}/plan.md`;
    if (!KEBAB.test(folder)) {
      problems.push({
        level: 'error',
        file,
        message: `folder "${folder}" must be kebab-case (e.g. cart-checkout)`,
      });
    }
    if (!fs.existsSync(path.join(root, file))) {
      problems.push({ level: 'error', file, message: 'is missing – every feature folder has a plan.md' });
      continue;
    }
    const content = fs.readFileSync(path.join(root, file), 'utf8');
    const parsed = parseFrontMatter(content);
    if (!parsed) {
      problems.push({ level: 'error', file, message: 'has no front matter (--- type: test-plan … ---)' });
      continue;
    }
    const { data, body } = parsed;
    checkFrontMatter(
      file,
      data,
      {
        type: 'test-plan',
        id: `${project}/${folder}`,
        statuses: PLAN_STATUSES,
        required: ['source', 'created'],
      },
      problems,
    );
    if (text(data, 'created') && !DATE.test(text(data, 'created')!)) {
      problems.push({ level: 'error', file, message: 'front matter: created must be a date (yyyy-mm-dd)' });
    }
    const specs = list(data, 'specs');
    for (const spec of specs) {
      if (!fs.existsSync(path.join(root, spec))) {
        problems.push({ level: 'error', file, message: `front matter: spec ${spec} does not exist` });
      }
    }
    if (text(data, 'status') === 'implemented' && specs.length === 0) {
      problems.push({
        level: 'error',
        file,
        message: 'status implemented needs the spec files in specs: [...]',
      });
    }
    checkBody(root, file, body, problems);
    plans.push({
      folder,
      file,
      title: title(body, folder).replace(/^Test plan:\s*/i, ''),
      status: text(data, 'status') ?? '?',
      source: text(data, 'source') ?? '',
      specs,
    });
  }
  return plans;
}

function scanSessions(root: string, project: string, problems: QaProblem[]): Session[] {
  const dir = path.join(root, QA_DIR, 'sessions');
  const sessions: Session[] = [];
  for (const folder of directories(dir)) {
    const file = `${QA_DIR}/sessions/${folder}/report.md`;
    const name = SESSION.exec(folder);
    if (!name) {
      problems.push({
        level: 'error',
        file,
        message: `folder "${folder}" must be <yyyy-mm-dd>-<area-kebab>`,
      });
    }
    if (!fs.existsSync(path.join(root, file))) {
      problems.push({ level: 'error', file, message: 'is missing – every session folder has a report.md' });
      continue;
    }
    const parsed = parseFrontMatter(fs.readFileSync(path.join(root, file), 'utf8'));
    if (!parsed) {
      problems.push({ level: 'error', file, message: 'has no front matter (--- type: exploration … ---)' });
      continue;
    }
    const { data, body } = parsed;
    checkFrontMatter(
      file,
      data,
      {
        type: 'exploration',
        id: `${project}/${folder}`,
        statuses: SESSION_STATUSES,
        required: ['date', 'charter'],
      },
      problems,
    );
    if (name && text(data, 'date') && text(data, 'date') !== name[1]) {
      problems.push({
        level: 'error',
        file,
        message: `front matter: date must be ${name[1]}, as in the folder name`,
      });
    }
    checkBody(root, file, body, problems);
    sessions.push({
      folder,
      file,
      title: title(body, folder).replace(/^Exploration:\s*/i, ''),
      date: text(data, 'date') ?? name?.[1] ?? '?',
      status: text(data, 'status') ?? '?',
      charter: text(data, 'charter') ?? '',
      findings: countFindings(body),
    });
  }
  return sessions;
}

/** The comment lines `# key: value` at the top of a kept page snapshot. */
export function pageHeader(content: string): Record<string, string> {
  const header: Record<string, string> = {};
  for (const line of content.split(/\r?\n/)) {
    const match = /^#\s*([\w-]+):\s*(.*)$/.exec(line);
    if (!match) {
      if (line.startsWith('#')) {
        continue;
      }
      break;
    }
    header[match[1]!] = match[2]!.trim();
  }
  return header;
}

/** Whole days between a `yyyy-mm-dd` date and `now`. */
export function ageInDays(date: string, now: Date): number {
  return Math.floor((now.getTime() - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
}

function scanPages(
  root: string,
  stages: string[] | undefined,
  now: Date,
  problems: QaProblem[],
): PageSnapshot[] {
  const dir = path.join(root, QA_DIR, 'pages');
  const pages: PageSnapshot[] = [];
  for (const stage of directories(dir)) {
    if (stages && !stages.includes(stage)) {
      problems.push({
        level: 'error',
        file: `${QA_DIR}/pages/${stage}/`,
        message: `"${stage}" is no stage of this project (${stages.join(', ')})`,
      });
    }
    for (const name of fs.readdirSync(path.join(dir, stage)).sort()) {
      const file = `${QA_DIR}/pages/${stage}/${name}`;
      if (!name.endsWith('.yml') || !KEBAB.test(name.slice(0, -4))) {
        problems.push({
          level: 'error',
          file,
          message: 'must be <page-kebab>.yml (cova browser snapshot --keep <page>)',
        });
        continue;
      }
      const content = fs.readFileSync(path.join(root, file), 'utf8');
      const header = pageHeader(content);
      if (/\[ref=e\d+\]/.test(content) || /https?:\/\//i.test(content)) {
        problems.push({
          level: 'error',
          file,
          message: 'contains [ref=…] or a URL with host – keep it with cova browser snapshot --keep',
        });
      }
      const captured = header.captured ?? '';
      if (!DATE.test(captured)) {
        problems.push({ level: 'error', file, message: 'has no "# captured: yyyy-mm-dd" line' });
      } else if (ageInDays(captured, now) > PAGE_WARN_DAYS) {
        problems.push({
          level: 'warning',
          file,
          message: `captured ${ageInDays(captured, now)} days ago – take a fresh snapshot`,
        });
      }
      pages.push({ stage, page: name.slice(0, -4), file, url: header.url ?? '', captured });
    }
  }
  return pages;
}

/** Everything in `qa/` of a project, with what breaks the rules. `stages`: the stage names, to check `pages/`. */
export function scanQa(
  root: string,
  project: string,
  options: { stages?: string[]; now?: Date } = {},
): QaScan {
  const problems: QaProblem[] = [];
  const qa = path.join(root, QA_DIR);
  if (fs.existsSync(qa)) {
    for (const entry of fs.readdirSync(qa, { withFileTypes: true })) {
      const known = entry.isDirectory()
        ? ['features', 'sessions', 'pages'].includes(entry.name)
        : entry.name === INDEX_FILE;
      if (!known) {
        problems.push({
          level: 'error',
          file: `${QA_DIR}/${entry.name}`,
          message: 'does not belong here – qa/ holds features/, sessions/, pages/ and README.md',
        });
      }
    }
  }
  const plans = scanPlans(root, project, problems);
  const sessions = scanSessions(root, project, problems);
  const pages = scanPages(root, options.stages, options.now ?? new Date(), problems);
  return { plans, sessions, pages, problems };
}

const cell = (value: string) => value.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

/** `qa/README.md` of a project, written by `cova qa index`. */
export function renderIndex(project: string, scan: Pick<QaScan, 'plans' | 'sessions' | 'pages'>): string {
  const lines = [
    '<!-- Written by "cova qa index" – do not edit by hand. Layout: docs/decisions/0002-qa-artifact-layout.md -->',
    '',
    `# Test artefacts of ${project}`,
    '',
    '## Test plans',
    '',
  ];
  if (scan.plans.length === 0) {
    lines.push('None yet – `cova ai plan` writes one to `qa/features/<feature>/plan.md`.');
  } else {
    lines.push('| Feature | Status | Specs | Source |', '| --- | --- | --- | --- |');
    for (const plan of scan.plans) {
      const specs = plan.specs.map((spec) => `\`${spec}\``).join(', ') || '–';
      lines.push(
        `| [${cell(plan.title)}](features/${plan.folder}/plan.md) | ${plan.status} | ${specs} | ${cell(plan.source)} |`,
      );
    }
  }
  lines.push('', '## Exploration sessions', '');
  if (scan.sessions.length === 0) {
    lines.push('None yet – `cova ai explore` writes one to `qa/sessions/<yyyy-mm-dd>-<area>/report.md`.');
  } else {
    lines.push('| Date | Session | Findings | Status | Charter |', '| --- | --- | --- | --- | --- |');
    for (const session of [...scan.sessions].sort((a, b) => b.date.localeCompare(a.date))) {
      lines.push(
        `| ${session.date} | [${cell(session.title)}](sessions/${session.folder}/report.md) | ${session.findings} | ` +
          `${session.status} | ${cell(session.charter)} |`,
      );
    }
  }
  lines.push('', '## Page snapshots', '');
  if (scan.pages.length === 0) {
    lines.push(
      'None yet – `cova browser snapshot --keep <page>` keeps one in `qa/pages/<stage>/<page>.yml`.',
    );
  } else {
    lines.push('| Stage | Page | URL | Captured |', '| --- | --- | --- | --- |');
    for (const page of scan.pages) {
      lines.push(
        `| ${page.stage} | [${page.page}](pages/${page.stage}/${page.page}.yml) | \`${cell(page.url) || '/'}\` | ${page.captured} |`,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

/** The problems of `qa/`, including an index that is missing or out of date. */
export function checkQa(
  root: string,
  project: string,
  options: { stages?: string[]; now?: Date } = {},
): QaProblem[] {
  const scan = scanQa(root, project, options);
  const problems = [...scan.problems];
  const index = path.join(root, QA_DIR, INDEX_FILE);
  const hasArtefacts = scan.plans.length + scan.sessions.length + scan.pages.length > 0;
  if (fs.existsSync(index) || hasArtefacts) {
    const current = fs.existsSync(index) ? fs.readFileSync(index, 'utf8').replace(/\r\n/g, '\n') : '';
    if (current !== renderIndex(project, scan)) {
      problems.push({
        level: 'error',
        file: `${QA_DIR}/${INDEX_FILE}`,
        message: fs.existsSync(index)
          ? 'is out of date – run cova qa index'
          : 'is missing – run cova qa index',
      });
    }
  }
  return problems;
}

/** Writes `qa/README.md`; returns whether it changed. */
export function writeIndex(root: string, project: string, options: { stages?: string[] } = {}): boolean {
  const scan = scanQa(root, project, options);
  const file = path.join(root, QA_DIR, INDEX_FILE);
  const content = renderIndex(project, scan);
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === content) {
    return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return true;
}
