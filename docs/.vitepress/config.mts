import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { defineConfig, type DefaultTheme } from 'vitepress';

const apiSidebar = JSON.parse(
  readFileSync(fileURLToPath(new URL('../api/typedoc-sidebar.json', import.meta.url)), 'utf8'),
) as DefaultTheme.SidebarItem[];

const { version } = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../packages/core/package.json', import.meta.url)), 'utf8'),
) as { version: string };

/** Numbers for the status readout on the home page, counted at build time. */
const projectsDir = fileURLToPath(new URL('../../projects/', import.meta.url));
const projects = readdirSync(projectsDir).filter((name) =>
  existsSync(`${projectsDir}/${name}/playwright.config.ts`),
);
const stages = projects.flatMap((name) =>
  existsSync(`${projectsDir}/${name}/environments`)
    ? readdirSync(`${projectsDir}/${name}/environments`).filter(
        (file) => file.endsWith('.ts') && file !== 'index.ts',
      )
    : [],
);

const guide: DefaultTheme.SidebarItem[] = [
  {
    text: 'Introduction',
    items: [
      { text: 'Quick start', link: '/guide/quick-start' },
      { text: 'Your first week', link: '/guide/learning-path' },
      { text: 'Exercises', link: '/guide/exercises' },
      { text: 'Glossary', link: '/guide/glossary' },
      { text: 'Getting started', link: '/guide/getting-started' },
      { text: 'COVA Studio (web app)', link: '/guide/studio' },
      { text: 'Practice mode', link: '/guide/practice' },
      { text: 'Insights and quarantine', link: '/guide/insights' },
      { text: 'Environments', link: '/guide/environments' },
      { text: 'Writing tests', link: '/guide/writing-tests' },
      { text: 'AI assistant (Copilot)', link: '/guide/ai-assistant' },
      { text: 'Checking requirements', link: '/guide/requirements-review' },
      { text: 'Test artefacts', link: '/guide/test-artifacts' },
      { text: 'Domains and use cases', link: '/guide/domains' },
      { text: 'Test library', link: '/guide/test-library' },
      { text: 'Rules', link: '/guide/rules' },
      { text: 'Releases and Octane', link: '/guide/releases' },
    ],
  },
  {
    text: 'Testing',
    items: [
      { text: 'Web', link: '/guide/web' },
      { text: 'API', link: '/guide/api' },
      { text: 'Hybrid', link: '/guide/hybrid' },
      { text: 'Oracle database', link: '/guide/database' },
      { text: 'Accessibility', link: '/guide/accessibility' },
      { text: 'Test data', link: '/guide/test-data' },
      { text: 'comdirect', link: '/guide/comdirect' },
    ],
  },
  {
    text: 'Operations',
    items: [
      { text: 'Reports', link: '/guide/reports' },
      { text: 'Continuous integration', link: '/guide/ci' },
      { text: 'CLI', link: '/cli' },
    ],
  },
  {
    text: 'Security',
    items: [{ text: 'AI harness', link: '/security/ai-harness' }],
  },
  {
    text: 'Contributing',
    items: [
      { text: 'Decisions (ADRs)', link: '/decisions/' },
      {
        text: 'Feature specs',
        link: '/specs/',
        items: [
          { text: '0001 – Vision', link: '/specs/0001-quality-engineering-platform/spec' },
          { text: '0001 – Plan', link: '/specs/0001-quality-engineering-platform/plan' },
        ],
      },
      { text: 'Branching', link: '/contributing/branching' },
      { text: 'Releasing', link: '/contributing/releasing' },
      { text: 'Workstation & Jenkins setup', link: '/contributing/workstation-setup' },
      { text: 'Changelog', link: '/changelog' },
    ],
  },
];

export default defineConfig({
  title: 'COVA',
  description: 'Test automation for any web application and its API – Serenity/JS + Playwright Test',
  // Served from a sub path (e.g. a Nexus raw repository or web server)? Build with DOCS_BASE=/<path>/.
  base: process.env.DOCS_BASE ?? '/',
  cleanUrls: true,
  lastUpdated: true,
  appearance: 'dark',
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${process.env.DOCS_BASE ?? '/'}cova.svg` }],
    ['meta', { name: 'theme-color', content: '#0b0d12' }],
  ],
  vite: {
    define: {
      __COVA_STATUS__: JSON.stringify({ version, projects: projects.length, stages: stages.length }),
    },
  },
  ignoreDeadLinks: false,
  themeConfig: {
    logo: '/cova.svg',
    siteTitle: 'COVA',
    nav: [
      { text: 'Guide', link: '/guide/quick-start', activeMatch: '/guide/' },
      { text: 'CLI', link: '/cli' },
      { text: 'API', link: '/api/', activeMatch: '/api/' },
      {
        text: `v${version}`,
        items: [
          { text: 'Changelog', link: '/changelog' },
          { text: 'Releasing', link: '/contributing/releasing' },
        ],
      },
    ],
    sidebar: {
      '/guide/': guide,
      '/cli': guide,
      '/contributing/': guide,
      '/security/': guide,
      '/decisions/': guide,
      '/specs/': guide,
      '/changelog': guide,
      '/api/': [{ text: 'API reference', link: '/api/', items: apiSidebar }],
    },
    search: { provider: 'local' },
    outline: { level: [2, 3] },
    footer: {
      message: '◆ COVA online. All systems nominal.',
      copyright: 'Built with Serenity/JS, Playwright Test and VitePress.',
    },
    notFound: {
      code: '404',
      title: 'SIGNAL LOST',
      quote: 'COVA scanned every stage – this page is not on any of them.',
      linkLabel: 'Back to mission control',
      linkText: 'Back to mission control',
    },
    docFooter: { prev: '‹ Previous', next: 'Next ›' },
  },
});
