import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { playwrightInvocation } from '../src/commands/run.js';
import { domainNames, domainOfSpec, domainPattern, fitDomains } from '../src/domains.js';
import { commandLine } from '../src/runProjects.js';

let root: string;
const write = (file: string, content = '') => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
};
const project = (name: string) => ({ name, root: path.join(root, 'projects', name) });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-domains-'));
  write(
    'requirements/domains.yml',
    'domains:\n  banking:\n    capabilities:\n      cards:\n        title: Cards\n  trading:\n    capabilities:\n      orders:\n        title: Orders\n',
  );
  for (const name of ['web', 'api']) {
    write(`projects/${name}/qa/library/capabilities.yml`, 'catalog: requirements/domains.yml\n');
  }
  write('projects/web/spec/web/trading/orders/limit.spec.ts');
  write('projects/api/spec/api/health.spec.ts');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('domains of a run', () => {
  it('reads the names of --domain', () => {
    expect(domainNames(['trading, banking', 'trading'])).toEqual(['trading', 'banking']);
    expect(domainNames(undefined)).toEqual([]);
  });

  it('knows the domain of a spec by its folder', () => {
    expect(domainOfSpec('spec/web/trading/orders/limit.spec.ts')).toBe('trading');
    expect(domainOfSpec('web/trading/limit.spec.ts')).toBe('trading');
    expect(domainOfSpec('spec/web/home.spec.ts')).toBeUndefined();
  });

  it('filters the spec files of Playwright', () => {
    const { args } = playwrightInvocation({ domains: ['trading', 'banking'] });
    expect(args).toEqual(['test', domainPattern(['trading', 'banking'])]);
    const pattern = new RegExp(args[1]!);
    expect(pattern.test('/r/projects/web/spec/web/trading/orders/limit.spec.ts')).toBe(true);
    expect(pattern.test('/r/projects/web/spec/web/market-trading/x.spec.ts')).toBe(false);
    expect(pattern.test('/r/projects/web/spec/web/investing/trading/x.spec.ts')).toBe(false);
    expect(commandLine(['web'], { domains: ['trading'] })).toBe('cova run -p web --domain trading');
  });

  it('skips projects without tests of the domain and refuses an unknown one', () => {
    const all = [project('web'), project('api')];
    const names = (result: ReturnType<typeof fitDomains>) => [
      result.projects.map(({ name }) => name),
      result.skipped.map(({ name }) => name),
    ];
    expect(names(fitDomains(all, []))).toEqual([['web', 'api'], []]);
    expect(names(fitDomains(all, ['trading']))).toEqual([['web'], ['api']]);
    expect(names(fitDomains(all, ['banking']))).toEqual([[], ['web', 'api']]);
    expect(() => fitDomains(all, ['tradng'])).toThrow(/Unknown domain "tradng"\. Did you mean "trading"\?/);
  });
});
