import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { defineConfig, type DefaultTheme } from 'vitepress';

const apiSidebar = JSON.parse(
  readFileSync(fileURLToPath(new URL('../api/typedoc-sidebar.json', import.meta.url)), 'utf8'),
) as DefaultTheme.SidebarItem[];

const { version } = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../packages/core/package.json', import.meta.url)), 'utf8'),
) as { version: string };

const guide: DefaultTheme.SidebarItem[] = [
  {
    text: 'Introduction',
    items: [
      { text: 'Quick start', link: '/guide/quick-start' },
      { text: 'Getting started', link: '/guide/getting-started' },
      { text: 'Environments', link: '/guide/environments' },
      { text: 'Writing tests', link: '/guide/writing-tests' },
      { text: 'AI assistant (Copilot)', link: '/guide/ai-assistant' },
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
    text: 'Contributing',
    items: [
      { text: 'Releasing', link: '/contributing/releasing' },
      { text: 'Workstation & Jenkins setup', link: '/contributing/workstation-setup' },
      { text: 'Changelog', link: '/changelog' },
    ],
  },
];

export default defineConfig({
  title: 'Voight',
  description: 'Test automation for any web application and its API – Serenity/JS + Playwright Test',
  // Served from a sub path (e.g. a Nexus raw repository or web server)? Build with DOCS_BASE=/<path>/.
  base: process.env.DOCS_BASE ?? '/',
  cleanUrls: true,
  lastUpdated: true,
  ignoreDeadLinks: false,
  themeConfig: {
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
      '/changelog': guide,
      '/api/': [{ text: 'API reference', link: '/api/', items: apiSidebar }],
    },
    search: { provider: 'local' },
    outline: { level: [2, 3] },
    footer: { message: 'Built with Serenity/JS, Playwright Test and VitePress.' },
  },
});
