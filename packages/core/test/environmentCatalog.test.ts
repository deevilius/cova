import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  addressPatternProblem,
  defineEnvironment,
  describeEnvironments,
  environmentNames,
  everyEnvironment,
  expandAddress,
  findEnvironment,
  localSettings,
  parseAddressExceptions,
  selectEnvironments,
  withEnvironmentPattern,
} from '../src/config';

const create = (name: string) =>
  defineEnvironment({ name, ai: 'auto', baseUrl: `https://${name}.shop.example/` });

const environments = withEnvironmentPattern([create('test00'), create('test19')], {
  names: ['test00', 'test19', 'test21', 'test22'],
  label: 'testxx',
  create,
});

const names = (selector?: string) => selectEnvironments(environments, selector).map(({ name }) => name);

describe('withEnvironmentPattern', () => {
  it('lists some environments and creates the others by name', () => {
    expect(environments).toHaveLength(2);
    expect(findEnvironment(environments, 'test19')).toBe(environments[1]);
    expect(findEnvironment(environments, 'test21')?.baseUrl).toBe('https://test21.shop.example/');
    expect(findEnvironment(environments, 'test99')).toBeUndefined();
    expect(environmentNames(environments)).toEqual(['test00', 'test19', 'test21', 'test22']);
    expect(everyEnvironment(environments).map(({ name }) => name)).toEqual(environmentNames(environments));
  });

  it('selects environments of the pattern; all stands for the listed ones', () => {
    expect(names()).toEqual(['test00']);
    expect(names('all')).toEqual(['test00', 'test19']);
    expect(names('test21')).toEqual(['test21']);
    expect(names('test22, test21,test19,test21')).toEqual(['test19', 'test22', 'test21']);
    expect(() => names('test99')).toThrow(
      'Unknown environment(s): test99. Available: test00, test19, testxx, all',
    );
  });

  it('works for a plain list too', () => {
    const plain = [create('local')];
    expect(findEnvironment(plain, 'test21')).toBeUndefined();
    expect(environmentNames(plain)).toEqual(['local']);
    expect(describeEnvironments(plain)).toBe('local, all');
  });
});

describe('address patterns', () => {
  it('fills in the environment', () => {
    expect(expandAddress('https://web.{env}.example.com/{env}/', 'dev07')).toBe(
      'https://web.dev07.example.com/dev07/',
    );
  });

  it('says what is wrong with a pattern', () => {
    expect(addressPatternProblem('https://web.{env}.example.com/')).toBeUndefined();
    expect(addressPatternProblem('https://web.example.com/')).toMatch(/must contain \{env\}/);
    expect(addressPatternProblem('web.{env}.example.com')).toMatch(/http\(s\) address/);
  });

  it('reads exceptions', () => {
    expect(parseAddressExceptions(' web:test19=https://old.example.com/?a=1, ')).toEqual([
      { system: 'web', environment: 'test19', address: 'https://old.example.com/?a=1' },
    ]);
    expect(parseAddressExceptions('')).toEqual([]);
    expect(() => parseAddressExceptions('web:test19=https://a.example/,web=secret-host')).toThrow(
      /^entry 2 must look like/,
    );
    expect(() => parseAddressExceptions('web:test19=secret-host')).toThrow(/^(?!.*secret-host)entry 1/);
  });
});

describe('localSettings', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-settings-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('takes the environment, then .env up to the repository root, then the settings file', () => {
    const project = path.join(dir, 'repo/projects/shop');
    fs.mkdirSync(project, { recursive: true });
    fs.mkdirSync(path.join(dir, 'repo/.git'));
    fs.writeFileSync(path.join(dir, '.env'), 'OUTSIDE=no\n');
    fs.writeFileSync(path.join(dir, 'repo/.env'), 'A=root\nB=root\nC=root\n');
    fs.writeFileSync(path.join(project, '.env'), 'B=project\nC=project\n');
    const settingsFile = path.join(dir, 'settings.json');
    fs.writeFileSync(settingsFile, JSON.stringify({ variables: { A: 'user', D: ' user ', E: 1 } }));

    const setting = localSettings({ cwd: project, env: { C: 'shell', D: ' ' }, settingsFile });
    expect(['A', 'B', 'C', 'D', 'E', 'OUTSIDE'].map(setting)).toEqual([
      'root',
      'project',
      'shell',
      'user',
      undefined,
      undefined,
    ]);
    expect(localSettings({ cwd: dir, env: {}, settingsFile: path.join(dir, 'none') })('D')).toBeUndefined();
  });
});
