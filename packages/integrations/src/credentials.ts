import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { IntegrationError } from './errors.js';

/** Services COVA keeps a personal secret for. Other names are allowed, these are the known ones. */
export type CredentialService = 'jira' | 'octane' | 'jenkins' | 'confluence' | (string & {});

/** Account used when a service has one secret per user. */
export const DEFAULT_ACCOUNT = 'default';

/** Prefix of the entries in the Windows Credential Manager: `cova:jira`, `cova:octane`, … */
export const KEYRING_PREFIX = 'cova:';

/** Personal secrets (tokens, API keys) per service and account. */
export interface CredentialStore {
  /** `keyring`: the operating system's store (Windows Credential Manager); `file`: a plaintext JSON file. */
  readonly kind: 'keyring' | 'file' | 'memory';
  /** Where the secrets are, for the settings screen: `Windows Credential Manager` or the file path. */
  readonly location: string;
  get(service: CredentialService, account?: string): Promise<string | undefined>;
  set(service: CredentialService, secret: string, account?: string): Promise<void>;
  /** True when there was a secret to delete. */
  delete(service: CredentialService, account?: string): Promise<boolean>;
}

/** The part of `@napi-rs/keyring`'s `Entry` the store uses – injectable for tests. */
export interface KeyringEntry {
  getPassword(): string | null;
  setPassword(password: string): void;
  deletePassword(): boolean;
}

export type KeyringEntryFactory = (service: string, account: string) => KeyringEntry;

function checkName(service: string, account: string): void {
  if (!service.trim() || !account.trim()) {
    throw new IntegrationError('A credential needs a service and an account name.', 'credentials');
  }
}

function failure(action: string, location: string, error: unknown): IntegrationError {
  // the message of the native module never contains the secret, only the reason
  return new IntegrationError(
    `Cannot ${action} the credential in the ${location}: ${(error as Error).message}`,
    'credentials',
  );
}

/** Secrets in the operating system's credential store (Windows Credential Manager) via `@napi-rs/keyring`. */
export class KeyringCredentialStore implements CredentialStore {
  readonly kind = 'keyring' as const;
  readonly location = process.platform === 'win32' ? 'Windows Credential Manager' : 'system keyring';

  constructor(private readonly entry: KeyringEntryFactory) {}

  private open(service: string, account: string): KeyringEntry {
    checkName(service, account);
    return this.entry(`${KEYRING_PREFIX}${service}`, account);
  }

  async get(service: CredentialService, account = DEFAULT_ACCOUNT): Promise<string | undefined> {
    const entry = this.open(service, account);
    try {
      return entry.getPassword() ?? undefined;
    } catch (error) {
      throw failure('read', this.location, error);
    }
  }

  async set(service: CredentialService, secret: string, account = DEFAULT_ACCOUNT): Promise<void> {
    const entry = this.open(service, account);
    try {
      entry.setPassword(secret);
    } catch (error) {
      throw failure('save', this.location, error);
    }
  }

  async delete(service: CredentialService, account = DEFAULT_ACCOUNT): Promise<boolean> {
    const entry = this.open(service, account);
    try {
      return entry.deletePassword();
    } catch (error) {
      throw failure('delete', this.location, error);
    }
  }
}

type FileContent = { version: 1; secrets: Record<string, Record<string, string>> };

/** Default fallback file: `%USERPROFILE%\.cova\credentials.json`. */
export function defaultCredentialsFile(home: string = os.homedir()): string {
  return path.join(home, '.cova', 'credentials.json');
}

/**
 * Warning shown when secrets go to the fallback file – it is plaintext, only protected by the file permissions of the
 * user profile.
 */
export function plaintextWarning(file: string): string {
  return (
    `The Windows Credential Manager is not available, so COVA keeps your tokens in ${file} – a PLAINTEXT file. ` +
    'Anyone who can read your user profile can read them. Ask for @napi-rs/keyring to be available in Nexus to use ' +
    'the Credential Manager instead.'
  );
}

/** Secrets in a plaintext JSON file (fallback when no keyring is available). */
export class FileCredentialStore implements CredentialStore {
  readonly kind = 'file' as const;

  constructor(readonly location: string = defaultCredentialsFile()) {}

  private read(): FileContent {
    if (!existsSync(this.location)) {
      return { version: 1, secrets: {} };
    }
    try {
      const data = JSON.parse(readFileSync(this.location, 'utf8')) as Partial<FileContent>;
      return { version: 1, secrets: data && typeof data.secrets === 'object' ? data.secrets : {} };
    } catch {
      throw new IntegrationError(
        `${this.location} is not valid JSON – fix or delete it, then enter your tokens again.`,
        'credentials',
      );
    }
  }

  private write(content: FileContent): void {
    mkdirSync(path.dirname(this.location), { recursive: true });
    // write to a temporary file first, so a crash never leaves half a file
    const temporary = `${this.location}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(content, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    renameSync(temporary, this.location);
    try {
      chmodSync(this.location, 0o600);
    } catch {
      // Windows ignores POSIX modes; the user profile's ACL protects the file
    }
  }

  async get(service: CredentialService, account = DEFAULT_ACCOUNT): Promise<string | undefined> {
    checkName(service, account);
    return this.read().secrets[service]?.[account];
  }

  async set(service: CredentialService, secret: string, account = DEFAULT_ACCOUNT): Promise<void> {
    checkName(service, account);
    const content = this.read();
    content.secrets[service] = { ...content.secrets[service], [account]: secret };
    this.write(content);
  }

  async delete(service: CredentialService, account = DEFAULT_ACCOUNT): Promise<boolean> {
    checkName(service, account);
    const content = this.read();
    if (content.secrets[service]?.[account] === undefined) {
      return false;
    }
    delete content.secrets[service][account];
    if (Object.keys(content.secrets[service]).length === 0) {
      delete content.secrets[service];
    }
    this.write(content);
    return true;
  }
}

/** Secrets in memory only – for tests and for one-off runs that must not store anything. */
export class MemoryCredentialStore implements CredentialStore {
  readonly kind = 'memory' as const;
  readonly location = 'memory';
  private readonly secrets = new Map<string, string>();

  async get(service: CredentialService, account = DEFAULT_ACCOUNT): Promise<string | undefined> {
    checkName(service, account);
    return this.secrets.get(`${service}\n${account}`);
  }

  async set(service: CredentialService, secret: string, account = DEFAULT_ACCOUNT): Promise<void> {
    checkName(service, account);
    this.secrets.set(`${service}\n${account}`, secret);
  }

  async delete(service: CredentialService, account = DEFAULT_ACCOUNT): Promise<boolean> {
    checkName(service, account);
    return this.secrets.delete(`${service}\n${account}`);
  }
}

/** Loads `@napi-rs/keyring`; undefined when it is not installed or has no binary for this platform. */
export function loadKeyring(load: (id: string) => unknown = require): KeyringEntryFactory | undefined {
  try {
    const module = load('@napi-rs/keyring') as {
      Entry: new (service: string, account: string) => KeyringEntry;
    };
    return (service, account) => new module.Entry(service, account);
  } catch {
    return undefined;
  }
}

export interface CredentialStoreOptions {
  /** Keyring entries; default: `@napi-rs/keyring` if it loads. `null` forces the file fallback. */
  keyring?: KeyringEntryFactory | null;
  /** Fallback file, default {@link defaultCredentialsFile}. */
  file?: string;
  /** Receives the plaintext warning when the fallback file is used; default `console.warn`. */
  warn?: (message: string) => void;
}

/**
 * The user's credential store: the Windows Credential Manager when `@napi-rs/keyring` is available, else the plaintext
 * file `%USERPROFILE%\.cova\credentials.json` (with a warning).
 */
export function createCredentialStore(options: CredentialStoreOptions = {}): CredentialStore {
  const keyring = options.keyring === undefined ? loadKeyring() : options.keyring;
  if (keyring) {
    return new KeyringCredentialStore(keyring);
  }
  const store = new FileCredentialStore(options.file);
  (options.warn ?? console.warn)(plaintextWarning(store.location));
  return store;
}
