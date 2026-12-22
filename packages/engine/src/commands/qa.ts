import fs from 'node:fs';
import path from 'node:path';

import { QUARANTINE_FILE } from '@comdirect-qa/cova-core/config';
import { type ResolvedRules, type RuleScope, runRules } from '@comdirect-qa/cova-core/rules';

import { quarantineProblems } from '../quality/quarantine.js';
import { loadRules } from '../rules.js';
import {
  type FrontMatter,
  frontMatterList as list,
  frontMatterText as text,
  parseFrontMatter,
  type QaProblem,
} from './frontMatter.js';
import { type LibraryScan, renderLibrarySection, ruled, scanLibrary } from './library.js';

export { type FrontMatter, type FrontMatterValue, parseFrontMatter, type QaProblem } from './frontMatter.js';

/**
 * The test artefacts of a project in `qa/` (docs/decisions/0002-qa-artifact-layout.md):
 *
 * ```text
 * qa/README.md                              index, written by `cova qa index`
 * qa/features/<feature>/plan.md             test plan (front matter type: test-plan)
 * qa/sessions/<yyyy-mm-dd>-<area>/report.md exploration report (front matter type: exploration)
 * qa/<…>/assets/                            pictures the Markdown file links
 * qa/pages/<stage>/<page>.yml               ARIA snapshot kept with `cova browser snapshot --keep <page>`
 * qa/library/<domain>/<capability>/<ID>.md  test case of the regression library (docs/decisions/0004, library.ts)
 * qa/quarantine.json                        unstable tests out of the runs until a date (docs/decisions/0013)
 * ```
 *
 * `cova qa check` finds what breaks these rules, `cova qa index` writes the index. Pure file work, no browser.
 */

export const QA_DIR = 'qa';
export const INDEX_FILE = 'README.md';
export const PLAN_STATUSES = ['draft', 'reviewed', 'implemented', 'obsolete'] as const;
export const SESSION_STATUSES = ['open', 'triaged'] as const;
/** Page snapshots younger than this may be used for selectors without opening the page (rulebook MUST 6). */
export const PAGE_FRESH_DAYS = 30;

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SESSION = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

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
  library: LibraryScan;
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
function checkBody(
  root: string,
  file: string,
  body: string,
  problems: QaProblem[],
  rules: ResolvedRules,
): void {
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
    const maxKb = rules.rules.get('artefact/evidence-size')!.options.maxKb as number;
    for (const asset of fs.readdirSync(assets)) {
      const size = fs.statSync(path.join(assets, asset)).size;
      if (size > maxKb * 1024) {
        const message = `${Math.round(size / 1024)} KB – evidence may be at most ${maxKb} KB (crop or compress it)`;
        problems.push(
          ...ruled(rules, 'artefact/evidence-size', message).map((problem) => ({
            ...problem,
            file: slash(path.relative(root, path.join(assets, asset))),
          })),
        );
      }
    }
  }
}

function checkFrontMatter(
  file: string,
  data: FrontMatter,
  expected: { type: string; id: string; statuses: readonly string[] },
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
}

/** The rules of the project for a plan or a report. */
function checkRules(
  rules: ResolvedRules,
  scope: RuleScope,
  file: string,
  subject: { folder: string; title: string; data: FrontMatter; body: string },
): QaProblem[] {
  const { folder, title, data, body } = subject;
  return runRules(rules, scope, { folder, title, fields: data, body }).map((problem) => ({
    ...problem,
    file,
  }));
}

function scanPlans(root: string, project: string, problems: QaProblem[], rules: ResolvedRules): TestPlan[] {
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
    const planTitle = title(body, folder).replace(/^Test plan:\s*/i, '');
    problems.push(...checkRules(rules, 'plan', file, { folder, title: planTitle, data, body }));
    checkBody(root, file, body, problems, rules);
    plans.push({
      folder,
      file,
      title: planTitle,
      status: text(data, 'status') ?? '?',
      source: text(data, 'source') ?? '',
      specs,
    });
  }
  return plans;
}

function scanSessions(root: string, project: string, problems: QaProblem[], rules: ResolvedRules): Session[] {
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
    const sessionTitle = title(body, folder).replace(/^Exploration:\s*/i, '');
    problems.push(...checkRules(rules, 'session', file, { folder, title: sessionTitle, data, body }));
    checkBody(root, file, body, problems, rules);
    sessions.push({
      folder,
      file,
      title: sessionTitle,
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
  rules: ResolvedRules,
): PageSnapshot[] {
  const dir = path.join(root, QA_DIR, 'pages');
  const pages: PageSnapshot[] = [];
  const maxDays = rules.rules.get('artefact/page-age')!.options.maxDays as number;
  for (const stage of directories(dir)) {
    if (stages && !stages.includes(stage)) {
      problems.push({
        level: 'error',
        file: `${QA_DIR}/pages/${stage}/`,
        message: `"${stage}" is no stage of this project${stages.length <= 10 ? ` (${stages.join(', ')})` : ''}`,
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
      } else if (ageInDays(captured, now) > maxDays) {
        const message = `captured ${ageInDays(captured, now)} days ago – take a fresh snapshot`;
        problems.push(...ruled(rules, 'artefact/page-age', message).map((problem) => ({ ...problem, file })));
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
        ? ['features', 'sessions', 'pages', 'library'].includes(entry.name)
        : [INDEX_FILE, path.basename(QUARANTINE_FILE)].includes(entry.name);
      if (!known) {
        problems.push({
          level: 'error',
          file: `${QA_DIR}/${entry.name}`,
          message:
            'does not belong here – qa/ holds features/, sessions/, pages/, library/, quarantine.json and README.md',
        });
      }
    }
  }
  const rules = loadRules(root);
  const plans = scanPlans(root, project, problems, rules);
  const sessions = scanSessions(root, project, problems, rules);
  const pages = scanPages(root, options.stages, options.now ?? new Date(), problems, rules);
  const library = scanLibrary(root, project);
  problems.push(...library.problems, ...quarantineProblems(root, options.now));
  return { plans, sessions, pages, library, problems };
}

const cell = (value: string) => value.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

/** `qa/README.md` of a project, written by `cova qa index`. */
export function renderIndex(
  project: string,
  scan: Pick<QaScan, 'plans' | 'sessions' | 'pages'> & { library?: Pick<LibraryScan, 'cases'> },
): string {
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
  lines.push('', ...renderLibrarySection(scan.library));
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
  const hasArtefacts =
    scan.plans.length + scan.sessions.length + scan.pages.length + scan.library.cases.length > 0;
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
