import fs from 'node:fs';
import path from 'node:path';

import { parseSimpleYaml, type YamlMap, type YamlValue } from '../commands/frontMatter.js';
import { KEBAB, PREFIX } from './testCase.js';

/**
 * Domains and business capabilities: `requirements/domains.yml` and `qa/library/capabilities.yml` of a project
 * (docs/decisions/0009-domains.md).
 */

/** A business domain, e.g. `banking`: the first folder below `spec/<kind>/`, `src/screenplay/` and `qa/library/`. */
export interface Domain {
  name: string;
  title: string;
}

/** One capability (use case) of a domain. Its name is unique across all domains. */
export interface Capability {
  name: string;
  domain: string;
  title: string;
  /** What belongs to it, in a few words. */
  scope?: string;
  jira: { components: string[]; labels: string[] };
  /** Confluence page ids of the business requirements. */
  confluence: string[];
}

/** Domains and their capabilities, in the order of the file. */
export interface DomainCatalog {
  domains: Domain[];
  capabilities: Capability[];
}

/** The content of a project's `capabilities.yml`. */
export interface Capabilities extends DomainCatalog {
  /** Prefix of the case ids, e.g. `SAUCE` for `SAUCE-TC-0001`. */
  prefix?: string;
  /** Shared catalog the domains come from, relative to the repository. */
  catalog?: string;
  /** Names of the catalog's capabilities the project has; without it all of them. */
  selection?: string[];
}

const asList = (value: YamlValue | undefined): string[] | undefined =>
  value === undefined
    ? []
    : Array.isArray(value)
      ? value
      : typeof value === 'string'
        ? [value]
        : Object.keys(value).length === 0
          ? []
          : undefined;

const asMap = (value: YamlValue | undefined): YamlMap | undefined =>
  value !== undefined && typeof value !== 'string' && !Array.isArray(value) ? value : undefined;

/** One entry below `capabilities:` of a domain; what is wrong goes to `errors`. */
function parseCapability(name: string, domain: string, raw: YamlValue, errors: string[]): Capability {
  if (!KEBAB.test(name)) {
    errors.push(
      `capability "${name}" must be kebab-case, like the folder src/screenplay/${domain}/<capability>`,
    );
  }
  const entry = asMap(raw) ?? {};
  if (raw !== entry) {
    errors.push(`capability "${name}" must be a map (title, scope, jira, confluence)`);
  }
  for (const key of Object.keys(entry)) {
    if (!['title', 'scope', 'jira', 'confluence'].includes(key)) {
      errors.push(`capability "${name}": unknown key "${key}" – only title, scope, jira, confluence`);
    }
  }
  const jira = asMap(entry.jira) ?? {};
  if (entry.jira !== undefined && entry.jira !== jira) {
    errors.push(`capability "${name}": jira must be a map with components and labels`);
  }
  for (const key of Object.keys(jira)) {
    if (!['components', 'labels'].includes(key)) {
      errors.push(`capability "${name}": unknown jira key "${key}" – only components, labels`);
    }
  }
  const components = asList(jira.components);
  const labels = asList(jira.labels);
  const confluence = asList(entry.confluence);
  if (!components || !labels) {
    errors.push(`capability "${name}": jira components and labels must be lists`);
  }
  if (!confluence || confluence.some((id) => !/^\d+$/.test(id))) {
    errors.push(`capability "${name}": confluence must be a list of page ids (digits)`);
  }
  return {
    name,
    domain,
    title: typeof entry.title === 'string' ? entry.title : name,
    ...(typeof entry.scope === 'string' ? { scope: entry.scope } : {}),
    jira: { components: components ?? [], labels: labels ?? [] },
    confluence: (confluence ?? []).filter((id) => /^\d+$/.test(id)),
  };
}

/** The map below `domains:`, of a project's `capabilities.yml` or of a shared catalog. */
function parseDomains(value: YamlValue | undefined, errors: string[]): DomainCatalog {
  const result: DomainCatalog = { domains: [], capabilities: [] };
  const map = asMap(value);
  if (!map) {
    errors.push('domains: a map of domain name → { title, capabilities } is missing');
    return result;
  }
  const domainOf = new Map<string, string>();
  for (const [name, raw] of Object.entries(map)) {
    if (!KEBAB.test(name)) {
      errors.push(`domain "${name}" must be kebab-case, like the folder spec/<kind>/<domain>`);
    }
    const entry = asMap(raw) ?? {};
    for (const key of Object.keys(entry)) {
      if (!['title', 'capabilities'].includes(key)) {
        errors.push(`domain "${name}": unknown key "${key}" – only title, capabilities`);
      }
    }
    const capabilities = asMap(entry.capabilities);
    if (!capabilities) {
      errors.push(`domain "${name}": capabilities, a map of capability name → { title, … }, is missing`);
    }
    result.domains.push({ name, title: typeof entry.title === 'string' ? entry.title : name });
    for (const [capability, content] of Object.entries(capabilities ?? {})) {
      const other = domainOf.get(capability);
      if (other) {
        errors.push(
          `capability "${capability}" is in the domains ${other} and ${name} – a name is used once`,
        );
        continue;
      }
      domainOf.set(capability, name);
      result.capabilities.push(parseCapability(capability, name, content, errors));
    }
  }
  return result;
}

/** A shared catalog (`requirements/domains.yml`) with what is wrong in it (messages without file name). */
export function parseCatalog(text: string): { catalog: DomainCatalog; errors: string[] } {
  const { data, errors } = parseSimpleYaml(text);
  for (const key of Object.keys(data)) {
    if (key !== 'domains') {
      errors.push(`unknown key "${key}" – only domains`);
    }
  }
  return { catalog: parseDomains(data.domains, errors), errors };
}

/**
 * `capabilities.yml` with what is wrong in it (messages without file name). With `catalog`, the domains come from
 * that file and `capabilities` lists the ones the project has; otherwise the project defines its own `domains`.
 */
export function parseCapabilities(text: string): { capabilities: Capabilities; errors: string[] } {
  const { data, errors } = parseSimpleYaml(text);
  const result: Capabilities = { domains: [], capabilities: [] };
  for (const key of Object.keys(data)) {
    if (!['prefix', 'catalog', 'capabilities', 'domains'].includes(key)) {
      errors.push(`unknown key "${key}" – only prefix, catalog, capabilities and domains`);
    }
  }
  if (data.prefix !== undefined) {
    if (typeof data.prefix === 'string' && PREFIX.test(data.prefix)) {
      result.prefix = data.prefix;
    } else {
      errors.push('prefix must be upper-case letters and digits, e.g. SAUCE');
    }
  }
  if (data.catalog === undefined) {
    if (data.capabilities !== undefined) {
      errors.push('capabilities belong below a domain (domains: <domain>: capabilities:), or need a catalog');
    }
    Object.assign(result, parseDomains(data.domains, errors));
    return { capabilities: result, errors };
  }
  if (typeof data.catalog !== 'string') {
    errors.push('catalog must be a file of the repository, e.g. requirements/domains.yml');
    return { capabilities: result, errors };
  }
  result.catalog = data.catalog;
  if (data.domains !== undefined) {
    errors.push('domains come from the catalog – remove them here or remove "catalog"');
  }
  if (data.capabilities !== undefined) {
    if (Array.isArray(data.capabilities)) {
      result.selection = data.capabilities;
    } else {
      errors.push('capabilities must be a list of names of the catalog (without it: all of them)');
    }
  }
  return { capabilities: result, errors };
}

/** A file of the repository, seen from a project: next to the project or in a folder above it. */
function findAbove(root: string, file: string): string | undefined {
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, file);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    if (dir === path.dirname(dir)) {
      return undefined;
    }
  }
}

/** The domains and capabilities a project has: its own, or its selection of the shared catalog. */
export function resolveCatalog(
  root: string,
  { catalog, selection, domains, capabilities }: Capabilities,
): DomainCatalog & { errors: string[] } {
  if (!catalog) {
    return { domains, capabilities, errors: [] };
  }
  const file = findAbove(root, catalog);
  if (!file) {
    return { domains: [], capabilities: [], errors: [`catalog ${catalog} does not exist`] };
  }
  const shared = parseCatalog(fs.readFileSync(file, 'utf8'));
  const errors = shared.errors.map((message) => `${catalog}: ${message}`);
  if (!selection) {
    return { ...shared.catalog, errors };
  }
  const names = new Set(shared.catalog.capabilities.map((capability) => capability.name));
  for (const name of selection.filter((name) => !names.has(name))) {
    errors.push(`capability "${name}" is not in ${catalog}`);
  }
  const chosen = shared.catalog.capabilities.filter((capability) => selection.includes(capability.name));
  return {
    domains: shared.catalog.domains.filter((domain) => chosen.some((entry) => entry.domain === domain.name)),
    capabilities: chosen,
    errors,
  };
}

/**
 * The capabilities a Jira ticket touches, through its components and labels (case-insensitive) – the start of a
 * release scope: the library cases of these capabilities are the suggested regression set.
 */
export function capabilitiesForTicket(
  capabilities: Capability[],
  ticket: { components?: string[]; labels?: string[] },
): string[] {
  const lower = (values: string[] | undefined) => new Set((values ?? []).map((value) => value.toLowerCase()));
  const components = lower(ticket.components);
  const labels = lower(ticket.labels);
  return capabilities
    .filter(
      (capability) =>
        capability.jira.components.some((component) => components.has(component.toLowerCase())) ||
        capability.jira.labels.some((label) => labels.has(label.toLowerCase())),
    )
    .map((capability) => capability.name);
}
