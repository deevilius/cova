import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  createCredentialStore,
  defaultCredentialsFile,
  FileCredentialStore,
  IntegrationError,
  type KeyringEntry,
  KeyringCredentialStore,
  loadKeyring,
  MemoryCredentialStore,
} from '../src/index.js';

/** A keyring in memory with the behaviour of `@napi-rs/keyring`'s `Entry`. */
function fakeKeyring() {
  const vault = new Map<string, string>();
  const factory = vi.fn((service: string, account: string): KeyringEntry => {
    const key = `${service}/${account}`;
    return {
      getPassword: () => vault.get(key) ?? null,
      setPassword: (password) => void vault.set(key, password),
      deletePassword: () => vault.delete(key),
    };
  });
  return { factory, vault };
}

function temporaryFile(): string {
  return path.join(mkdtempSync(path.join(os.tmpdir(), 'cova-credentials-')), '.cova', 'credentials.json');
}

describe('KeyringCredentialStore', () => {
  it('keeps secrets per service and account under the cova: prefix', async () => {
    const { factory, vault } = fakeKeyring();
    const store = new KeyringCredentialStore(factory);
    expect(store.kind).toBe('keyring');
    await store.set('jira', 'jira-token');
    await store.set('octane', 'octane-secret', 'client-1');
    expect(vault.get('cova:jira/default')).toBe('jira-token');
    expect(await store.get('jira')).toBe('jira-token');
    expect(await store.get('octane', 'client-1')).toBe('octane-secret');
    expect(await store.get('jenkins')).toBeUndefined();
    expect(await store.delete('jira')).toBe(true);
    expect(await store.delete('jira')).toBe(false);
  });

  it('reports a failing keyring without the secret', async () => {
    const broken: KeyringEntry = {
      getPassword: () => {
        throw new Error('store locked');
      },
      setPassword: () => {
        throw new Error('access denied');
      },
      deletePassword: () => {
        throw new Error('ambiguous');
      },
    };
    const store = new KeyringCredentialStore(() => broken);
    await expect(store.get('jira')).rejects.toThrow(/Cannot read the credential in the .*: store locked/);
    const error = await store.set('jira', 'very-secret').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(IntegrationError);
    expect(String(error)).not.toContain('very-secret');
    await expect(store.delete('jira')).rejects.toThrow(/Cannot delete .*ambiguous/);
  });

  it('needs a service and an account', async () => {
    const store = new KeyringCredentialStore(fakeKeyring().factory);
    await expect(store.get(' ')).rejects.toThrow(/service and an account/);
    await expect(store.set('jira', 'x', '')).rejects.toThrow(/service and an account/);
  });
});

describe('FileCredentialStore', () => {
  it('writes, reads and deletes secrets in a JSON file it creates', async () => {
    const file = temporaryFile();
    const store = new FileCredentialStore(file);
    expect(store.kind).toBe('file');
    expect(store.location).toBe(file);
    expect(await store.get('jira')).toBeUndefined();
    await store.set('jira', 'jira-token');
    await store.set('jira', 'second', 'other');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      version: 1,
      secrets: { jira: { default: 'jira-token', other: 'second' } },
    });
    expect(await new FileCredentialStore(file).get('jira', 'other')).toBe('second');
    expect(await store.delete('jira', 'other')).toBe(true);
    expect(await store.delete('jira')).toBe(true);
    expect(await store.delete('jira')).toBe(false);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, secrets: {} });
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });

  it('says how to fix a broken file and tolerates one without secrets', async () => {
    const file = temporaryFile();
    const store = new FileCredentialStore(file);
    await store.set('jira', 'x');
    writeFileSync(file, '{ broken');
    await expect(store.get('jira')).rejects.toThrow(/not valid JSON – fix or delete it/);
    writeFileSync(file, '{"version":1}');
    expect(await store.get('jira')).toBeUndefined();
  });

  it('defaults to .cova/credentials.json in the home folder', () => {
    expect(defaultCredentialsFile('C:/Users/someone')).toBe(
      path.join('C:/Users/someone', '.cova', 'credentials.json'),
    );
    expect(new FileCredentialStore().location).toBe(defaultCredentialsFile());
  });
});

describe('MemoryCredentialStore', () => {
  it('keeps secrets for the lifetime of the object', async () => {
    const store = new MemoryCredentialStore();
    await store.set('jenkins', 'j', 'me');
    expect(await store.get('jenkins', 'me')).toBe('j');
    expect(await store.get('jenkins')).toBeUndefined();
    expect(await store.delete('jenkins', 'me')).toBe(true);
    expect(store.kind).toBe('memory');
  });
});

describe('createCredentialStore', () => {
  it('uses the keyring when it is available', () => {
    const warn = vi.fn();
    const store = createCredentialStore({ keyring: fakeKeyring().factory, warn });
    expect(store.kind).toBe('keyring');
    expect(warn).not.toHaveBeenCalled();
  });

  it('falls back to the plaintext file and warns about it', async () => {
    const file = temporaryFile();
    const warn = vi.fn();
    const store = createCredentialStore({ keyring: null, file, warn });
    expect(store.kind).toBe('file');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`${file} – a PLAINTEXT file`));
  });

  it('loads @napi-rs/keyring when it is installed and reports undefined when it is not', () => {
    class Entry {
      constructor(
        readonly service: string,
        readonly account: string,
      ) {}
    }
    const factory = loadKeyring(() => ({ Entry }));
    expect(factory?.('cova:jira', 'default')).toMatchObject({ service: 'cova:jira', account: 'default' });
    expect(
      loadKeyring(() => {
        throw new Error('Cannot find module');
      }),
    ).toBeUndefined();
    // the real module: installed as an optional dependency, may be missing on some machines
    expect(['function', 'undefined']).toContain(typeof loadKeyring());
  });
});
