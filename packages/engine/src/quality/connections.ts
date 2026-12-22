import fs from 'node:fs';
import path from 'node:path';

import { type ConfluenceClient, confluenceSettings, createClient } from '@comdirect-qa/cova-confluence';
import {
  createCredentialStore,
  type CredentialStore,
  FileCredentialStore,
  JenkinsClient,
  jenkinsSettings,
  JiraClient,
  jiraSettings,
  OctaneClient,
  octaneSettings,
} from '@comdirect-qa/cova-integrations';
import {
  addressPatternProblem,
  parseAddressExceptions,
  readUserSettings,
  userSettingsFile,
} from '@comdirect-qa/cova-core/config';
import { parse as parseDotenv } from 'dotenv';

import { CliError } from '../output.js';

/**
 * The connections of COVA Studio to Jira, Octane, Jenkins and Confluence (plan phase 3). Addresses and ids are
 * per user – they name internal hosts and never go into the repository: the environment, the `.env` of the
 * repository root (git-ignored) or the user's settings file `%USERPROFILE%\.cova\settings.json`, in this order.
 * Tokens live in the Windows Credential Manager (`cova:<service>`), never in a file of the repository and never in
 * an answer of the server.
 */

export type Service = 'environments' | 'jira' | 'octane' | 'jenkins' | 'confluence';
export const SERVICES: Service[] = ['environments', 'jira', 'octane', 'jenkins', 'confluence'];

export interface FieldSpec {
  variable: string;
  label: string;
  placeholder: string;
  /** What a value must look like. */
  kind: 'url' | 'id' | 'text' | 'name' | 'address-pattern' | 'address-exceptions' | 'number';
  optional?: boolean;
}

export interface ServiceSpec {
  title: string;
  /** What COVA uses the service for. */
  purpose: string;
  fields: FieldSpec[];
  /** The personal token; without it the service has nothing to sign in to. */
  secret?: { variable: string; label: string; help: string };
}

export const SERVICE_SPECS: Record<Service, ServiceSpec> = {
  // read by comdirectEnvironments() of cova-comdirect (systems.ts), also without Studio
  environments: {
    title: 'Test environments',
    purpose:
      'your own environments in the stage list, and the addresses: {env} stands for the name of the environment',
    fields: [
      { variable: 'COVA_TEAM', label: 'Team number', placeholder: '21', kind: 'number', optional: true },
      {
        variable: 'COVA_DEVELOPER',
        label: 'Developer number',
        placeholder: '07',
        kind: 'number',
        optional: true,
      },
      {
        variable: 'COMDIRECT_WEB_URL',
        label: 'Website',
        placeholder: 'https://web.{env}.example.com/',
        kind: 'address-pattern',
      },
      {
        variable: 'COMDIRECT_API_URL',
        label: 'API',
        placeholder: 'https://api.{env}.example.com/',
        kind: 'address-pattern',
      },
      {
        variable: 'PROTRADER_URL',
        label: 'Protrader',
        placeholder: 'https://protrader.{env}.example.com/',
        kind: 'address-pattern',
      },
      {
        variable: 'COMDIRECT_URL_EXCEPTIONS',
        label: 'Exceptions',
        placeholder: 'protrader:test19=https://trader.example.com/',
        kind: 'address-exceptions',
        optional: true,
      },
    ],
  },
  jira: {
    title: 'Jira',
    purpose: 'your tickets, their fix versions and requirements',
    fields: [
      { variable: 'JIRA_URL', label: 'Address', placeholder: 'https://jira.example.com', kind: 'url' },
      { variable: 'JIRA_PROJECT', label: 'Project key', placeholder: 'SHOP', kind: 'text', optional: true },
      {
        variable: 'JIRA_TEST_LEAD_FIELD',
        label: 'Test lead field',
        placeholder: 'Test-Verantwortlicher',
        kind: 'name',
        optional: true,
      },
    ],
    secret: {
      variable: 'JIRA_TOKEN',
      label: 'Personal access token',
      help: 'Jira → profile → Personal Access Tokens',
    },
  },
  octane: {
    title: 'ALM Octane',
    purpose: 'publishing library cases and the results of their runs',
    fields: [
      { variable: 'OCTANE_URL', label: 'Address', placeholder: 'https://octane.example.com', kind: 'url' },
      { variable: 'OCTANE_SHARED_SPACE', label: 'Shared space id', placeholder: '1001', kind: 'id' },
      { variable: 'OCTANE_WORKSPACE', label: 'Workspace id', placeholder: '1002', kind: 'id' },
      { variable: 'OCTANE_CLIENT_ID', label: 'API key client id', placeholder: 'cova_abc123', kind: 'text' },
    ],
    secret: {
      variable: 'OCTANE_CLIENT_SECRET',
      label: 'API key client secret',
      help: 'Octane → Settings → Spaces → API Access (ask your space admin)',
    },
  },
  jenkins: {
    title: 'Jenkins',
    purpose: 'builds of the regression job and their results',
    fields: [
      { variable: 'JENKINS_URL', label: 'Address', placeholder: 'https://jenkins.example.com', kind: 'url' },
      { variable: 'JENKINS_USER', label: 'User', placeholder: 'your Jenkins user name', kind: 'text' },
      { variable: 'JENKINS_JOB', label: 'Regression job', placeholder: 'team/cova/main', kind: 'text' },
    ],
    secret: {
      variable: 'JENKINS_TOKEN',
      label: 'API token',
      help: 'Jenkins → your name → Configure → API Token',
    },
  },
  confluence: {
    title: 'Confluence',
    purpose: 'requirement pages of the capabilities',
    fields: [
      {
        variable: 'CONFLUENCE_URL',
        label: 'Address',
        placeholder: 'https://confluence.example.com',
        kind: 'url',
      },
      {
        variable: 'CONFLUENCE_EMAIL',
        label: 'E-mail (Cloud only)',
        placeholder: 'name@example.com',
        kind: 'text',
        optional: true,
      },
    ],
    secret: {
      variable: 'CONFLUENCE_TOKEN',
      label: 'Personal access token',
      help: 'Confluence → profile → Personal Access Tokens',
    },
  },
};

export type Source = 'environment' | '.env' | 'settings';

export interface FieldState extends FieldSpec {
  value?: string;
  source?: Source;
}

export interface ServiceState {
  service: Service;
  title: string;
  purpose: string;
  fields: FieldState[];
  secret?: {
    variable: string;
    label: string;
    help: string;
    set: boolean;
    source?: Source | 'credential store';
  };
  /** Every required field and – where there is one – the secret are there. */
  configured: boolean;
}

export interface ConnectionsInfo {
  services: ServiceState[];
  /** Where tokens are kept: the Windows Credential Manager, or – without it – a plaintext file. */
  store: { kind: 'credential manager' | 'file'; location?: string; warning?: string };
  settingsFile: string;
}

const URL_VALUE = /^https?:\/\/[^\s/?#]+[^\s]*$/i;
const ID_VALUE = /^\d+$/;
const TEXT_VALUE = /^[^\s"'`<>\\]{1,200}$/;
/** Names people chose, e.g. of a Jira field: words with spaces, but no quotes or line breaks. */
const NAME_VALUE = /^[^\t\r\n"'`<>\\]{1,200}$/;

/** A value of a field, or an error message for it. */
export function checkFieldValue(field: FieldSpec, value: string): string | undefined {
  if (field.kind === 'address-pattern') {
    const problem = addressPatternProblem(value);
    return problem && `${field.label}: ${problem}`;
  }
  if (field.kind === 'number') {
    return /^\d{2}$/.test(value) ? undefined : `${field.label}: two digits like ${field.placeholder}`;
  }
  if (field.kind === 'address-exceptions') {
    try {
      parseAddressExceptions(value);
      return undefined;
    } catch (error) {
      return `${field.label}: ${(error as Error).message}`;
    }
  }
  if (field.kind === 'name') {
    return NAME_VALUE.test(value) ? undefined : `${field.label}: a name without quotes`;
  }
  const pattern = field.kind === 'url' ? URL_VALUE : field.kind === 'id' ? ID_VALUE : TEXT_VALUE;
  if (!pattern.test(value)) {
    return field.kind === 'url'
      ? `${field.label}: an http(s) address like ${field.placeholder}`
      : field.kind === 'id'
        ? `${field.label}: digits only`
        : `${field.label}: one word without spaces or quotes`;
  }
  return undefined;
}

/** A service whose address or token is missing – Studio leads to its card, the message says what to set. */
export class NotConnectedError extends CliError {
  constructor(
    readonly service: Service,
    missing: string[],
  ) {
    const { title } = SERVICE_SPECS[service];
    super(
      `${title} is not connected yet: ${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} missing. ` +
        `Add ${missing.length === 1 ? 'it' : 'them'} in COVA Studio under Connections.`,
    );
  }
}

export interface ConnectionsOptions {
  root: string;
  env?: NodeJS.ProcessEnv;
  settingsFile?: string;
  store?: CredentialStore;
}

/** The connections of one workspace for one user. */
export class Connections {
  private readonly env: NodeJS.ProcessEnv;
  readonly settingsFile: string;
  private storeInstance: CredentialStore | undefined;
  private storeWarning: string | undefined;

  constructor(private readonly options: ConnectionsOptions) {
    this.env = options.env ?? process.env;
    this.settingsFile = options.settingsFile ?? userSettingsFile();
    this.storeInstance = options.store;
  }

  private get store(): CredentialStore {
    this.storeInstance ??= createCredentialStore({ warn: (message) => (this.storeWarning = message) });
    return this.storeInstance;
  }

  private settings(): Record<string, string> {
    return readUserSettings(this.settingsFile);
  }

  private dotenv(): Record<string, string> {
    try {
      return parseDotenv(fs.readFileSync(path.join(this.options.root, '.env')));
    } catch {
      return {};
    }
  }

  /** A variable with where it comes from: environment, then `.env`, then the settings file. */
  private lookup(variable: string): { value?: string; source?: Source } {
    const fromEnv = this.env[variable]?.trim();
    if (fromEnv) {
      return { value: fromEnv, source: 'environment' };
    }
    const fromDotenv = this.dotenv()[variable]?.trim();
    if (fromDotenv) {
      return { value: fromDotenv, source: '.env' };
    }
    const fromSettings = this.settings()[variable]?.trim();
    return fromSettings ? { value: fromSettings, source: 'settings' } : {};
  }

  /** The variables of a service, the secret included when it is in the environment, `.env` or the store. */
  async variables(service: Service): Promise<NodeJS.ProcessEnv> {
    const spec = SERVICE_SPECS[service];
    const values: NodeJS.ProcessEnv = {};
    for (const field of spec.fields) {
      const { value } = this.lookup(field.variable);
      if (value) {
        values[field.variable] = value;
      }
    }
    if (spec.secret) {
      const secret = this.lookup(spec.secret.variable).value ?? (await this.store.get(service));
      if (secret) {
        values[spec.secret.variable] = secret;
      }
    }
    return values;
  }

  private async secretState(service: Service, spec: NonNullable<ServiceSpec['secret']>) {
    const fromVariables = this.lookup(spec.variable).source;
    const stored = fromVariables ? false : Boolean(await this.store.get(service).catch(() => undefined));
    return {
      ...spec,
      set: Boolean(fromVariables) || stored,
      ...(fromVariables ? { source: fromVariables } : stored ? { source: 'credential store' as const } : {}),
    };
  }

  /** The state of every service, without any secret. */
  async info(): Promise<ConnectionsInfo> {
    const services: ServiceState[] = [];
    for (const service of SERVICES) {
      const spec = SERVICE_SPECS[service];
      const fields = spec.fields.map((field) => ({ ...field, ...this.lookup(field.variable) }));
      const secret = spec.secret && (await this.secretState(service, spec.secret));
      services.push({
        service,
        title: spec.title,
        purpose: spec.purpose,
        fields,
        ...(secret ? { secret } : {}),
        configured: secret?.set !== false && fields.every((field) => field.optional || field.value),
      });
    }
    const file = this.store instanceof FileCredentialStore;
    return {
      services,
      store: file
        ? {
            kind: 'file',
            location: (this.store as FileCredentialStore).location,
            ...(this.storeWarning ? { warning: this.storeWarning } : {}),
          }
        : { kind: 'credential manager' },
      settingsFile: this.settingsFile,
    };
  }

  /**
   * Saves the fields of a service in the settings file (an empty value removes it) and – when given – its secret in
   * the credential store. Values that come from the environment or `.env` win and are not written.
   */
  async save(service: Service, values: Record<string, string>, secret?: string): Promise<void> {
    const spec = SERVICE_SPECS[service];
    const settings = this.settings();
    for (const [variable, raw] of Object.entries(values)) {
      const field = spec.fields.find((candidate) => candidate.variable === variable);
      if (!field) {
        throw new CliError(`${variable} is not a setting of ${spec.title}.`);
      }
      const value = raw.trim();
      if (!value) {
        delete settings[variable];
        continue;
      }
      const problem = checkFieldValue(field, value);
      if (problem) {
        throw new CliError(problem);
      }
      settings[variable] = value;
    }
    fs.mkdirSync(path.dirname(this.settingsFile), { recursive: true });
    fs.writeFileSync(this.settingsFile, `${JSON.stringify({ variables: settings }, null, 2)}\n`, {
      mode: 0o600,
    });
    if (spec.secret && secret?.trim()) {
      await this.store.set(service, secret.trim());
    }
  }

  /** Removes the stored secret of a service. */
  async forget(service: Service): Promise<boolean> {
    return this.store.delete(service);
  }

  /** The variables of a service that is set up; {@link NotConnectedError} names what is missing. */
  private async connected(service: Service): Promise<NodeJS.ProcessEnv> {
    const spec = SERVICE_SPECS[service];
    const values = await this.variables(service);
    const missing = [
      ...spec.fields.filter((field) => !field.optional),
      ...(spec.secret ? [spec.secret] : []),
    ].filter(({ variable }) => !values[variable]);
    if (missing.length > 0) {
      throw new NotConnectedError(
        service,
        missing.map(({ label, variable }) => `${label} (${variable})`),
      );
    }
    return values;
  }

  async jira(): Promise<JiraClient> {
    return new JiraClient(jiraSettings(await this.connected('jira')));
  }

  /** A browser address of Octane (`…?p=1001/1002`) already names the shared space and the workspace. */
  private async octaneVariables(): Promise<NodeJS.ProcessEnv> {
    const values = await this.variables('octane');
    return /[?&]p=\d+\/\d+/.test(values.OCTANE_URL ?? '') &&
      values.OCTANE_CLIENT_ID &&
      values.OCTANE_CLIENT_SECRET
      ? values
      : this.connected('octane');
  }

  async octane(): Promise<OctaneClient> {
    return new OctaneClient(octaneSettings(await this.octaneVariables()));
  }

  async jenkins(): Promise<JenkinsClient> {
    return new JenkinsClient(jenkinsSettings(await this.connected('jenkins')));
  }

  async confluence(): Promise<ConfluenceClient> {
    return createClient(confluenceSettings(await this.connected('confluence')));
  }

  /** A value of a field, e.g. the default Jira project or the Jenkins job. */
  value(variable: string): string | undefined {
    return this.lookup(variable).value;
  }

  /** Signs in to a service and says who the token belongs to. */
  async test(service: Service): Promise<string> {
    switch (service) {
      case 'environments':
        throw new CliError('Check the addresses with "cova doctor" or on the Checks screen.');
      case 'jira':
        return `signed in as ${await (await this.jira()).currentUser()}`;
      case 'octane': {
        const octane = await this.octane();
        try {
          return `workspace "${await octane.workspaceName()}"`;
        } finally {
          await octane.signOut().catch(() => undefined);
        }
      }
      case 'jenkins':
        return `signed in as ${await (await this.jenkins()).currentUser()}`;
      case 'confluence':
        return `signed in as ${await (await this.confluence()).currentUser()}`;
    }
  }
}

/** A configured service, or false – without asking it anything. */
export async function isConfigured(connections: Connections, service: Service): Promise<boolean> {
  return (await connections.info()).services.find((state) => state.service === service)?.configured ?? false;
}
