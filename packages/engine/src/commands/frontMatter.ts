/**
 * The small part of YAML the test artefacts in `qa/` use – front matter of Markdown files and `capabilities.yml`.
 * Pure string functions without a YAML dependency, shared by `cova qa`, the test library and the Studio server.
 */

export type FrontMatterValue = string | string[];
export type FrontMatter = Record<string, FrontMatterValue>;

/** A problem `cova qa check` reports. */
export interface QaProblem {
  level: 'error' | 'warning';
  /** Relative to the project, forward slashes. */
  file: string;
  message: string;
  /** The rule behind it, to change in `cova.rules.ts`; missing: COVA needs it this way. */
  rule?: string;
}

/** A line without its comment – but a `#` inside a quoted value stays. */
function stripComment(raw: string): string {
  return /^\s*(?:-\s+|[\w.-]+:\s*)['"]/.test(raw) ? raw.trimEnd() : raw.replace(/\s+#.*$/, '').trimEnd();
}

/** A value without its surrounding quotes; `''` inside single quotes is one `'`, as in YAML. */
export function unquote(value: string): string {
  if (/^'.*'$/.test(value)) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return /^".*"$/.test(value) ? value.slice(1, -1) : value;
}

function inlineList(value: string): string[] {
  return value
    .slice(1, -1)
    .split(',')
    .map((entry) => unquote(entry.trim()))
    .filter(Boolean);
}

/**
 * The front matter of a Markdown file – `key: value`, quoted values, lists as `[a, b]` or as `- a` lines below the
 * key. Undefined when the file does not start with `---`.
 */
export function parseFrontMatter(text: string): { data: FrontMatter; body: string } | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) {
    return undefined;
  }
  const data: FrontMatter = {};
  let listKey: string | undefined;
  for (const raw of match[1]!.split(/\r?\n/)) {
    const line = stripComment(raw);
    if (!line.trim() || line.trim().startsWith('#')) {
      continue;
    }
    const item = /^\s*-\s+(.*)$/.exec(line);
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
      data[key] = inlineList(value);
    } else {
      data[key] = unquote(value);
    }
  }
  return { data, body: text.slice(match[0].length) };
}

export type YamlValue = string | string[] | YamlMap;
export interface YamlMap {
  [key: string]: YamlValue;
}

/**
 * A YAML document of nested maps (by indentation), scalars, inline lists `[a, b]` and block lists of scalars
 * (`- a`). Enough for `capabilities.yml`; anchors, multi-line strings and lists of maps are not supported and are
 * reported as `errors` (`line <n>: …`).
 */
export function parseSimpleYaml(text: string): { data: YamlMap; errors: string[] } {
  const data: YamlMap = {};
  const errors: string[] = [];
  const stack: Array<{ indent: number; map: YamlMap; parent?: YamlMap; key?: string }> = [
    { indent: -1, map: data },
  ];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = stripComment(raw);
    if (!line.trim() || line.trim().startsWith('#')) {
      return;
    }
    if (/^\t/.test(line)) {
      errors.push(`line ${index + 1}: indent with spaces, not tabs`);
      return;
    }
    const indent = line.length - line.trimStart().length;
    const content = line.trim();
    const item = /^-\s+(.*)$/.exec(content) ?? (content === '-' ? ['-', ''] : null);
    // a list may sit at the same indent as its key, a map entry ends every deeper or equal entry
    while (stack.length > 1 && (item ? indent < stack.at(-1)!.indent : indent <= stack.at(-1)!.indent)) {
      stack.pop();
    }
    const top = stack.at(-1)!;
    if (item) {
      const owner = top.parent && top.key !== undefined ? top : undefined;
      const current = owner ? owner.parent![owner.key!] : undefined;
      if (!owner || (!Array.isArray(current) && Object.keys(current as YamlMap).length > 0)) {
        errors.push(`line ${index + 1}: a list item needs a key above it (key:\\n  - value)`);
        return;
      }
      if (/^[\w.-]+:(\s|$)/.test(item[1]!)) {
        errors.push(`line ${index + 1}: lists of maps are not supported – use a map or an inline list`);
        return;
      }
      const list = Array.isArray(current) ? current : (owner.parent![owner.key!] = []);
      (list as string[]).push(unquote(item[1]!.trim()));
      return;
    }
    const pair = /^(['"]?)([\w.-]+)\1:(?:\s+(.*))?$/.exec(content);
    if (!pair) {
      errors.push(`line ${index + 1}: expected "key: value"`);
      return;
    }
    const key = pair[2]!;
    const value = (pair[3] ?? '').trim();
    if (Array.isArray(top.parent?.[top.key ?? ''])) {
      errors.push(`line ${index + 1}: "${key}" follows a list – check the indentation`);
      return;
    }
    if (key in top.map) {
      errors.push(`line ${index + 1}: "${key}" appears twice`);
    }
    if (value === '') {
      const child: YamlMap = {};
      top.map[key] = child;
      stack.push({ indent, map: child, parent: top.map, key });
    } else if (value.startsWith('[') && value.endsWith(']')) {
      top.map[key] = inlineList(value);
    } else if (value === '{}') {
      top.map[key] = {};
    } else {
      top.map[key] = unquote(value);
    }
  });
  return { data, errors };
}

/** A non-empty string value of the front matter, otherwise undefined. */
export function frontMatterText(data: FrontMatter, key: string): string | undefined {
  const value = data[key];
  return typeof value === 'string' && value ? value : undefined;
}

/** A list value of the front matter; a single string counts as a list of one. */
export function frontMatterList(data: FrontMatter, key: string): string[] {
  const value = data[key];
  return Array.isArray(value) ? value : typeof value === 'string' && value ? [value] : [];
}
