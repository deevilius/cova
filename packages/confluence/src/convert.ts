/**
 * Conversion between Confluence storage format (XHTML with `ac:`/`ri:` elements) and Markdown – without a
 * dependency. Only what requirement pages and review comments need: headings, paragraphs, lists, tables,
 * emphasis, links, code, quotes and the common macros.
 */

interface Element {
  name: string;
  attributes: Record<string, string>;
  children: Node[];
}
type Node = Element | string;

const VOID = new Set(['br', 'hr', 'img', 'col', 'ri:page', 'ri:user', 'ri:attachment', 'ri:url', 'ri:space']);

/** Parses storage XHTML into a tree. Lenient: unclosed tags are closed at their parent's end. */
function parse(xml: string): Element {
  const root: Element = { name: '#root', attributes: {}, children: [] };
  const stack: Element[] = [root];
  const token =
    /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<(\/?)([\w:-]+)((?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/g;
  let last = 0;
  for (const match of xml.matchAll(token)) {
    const top = stack[stack.length - 1]!;
    if (match.index > last) {
      top.children.push(decodeEntities(xml.slice(last, match.index)));
    }
    last = match.index + match[0].length;
    const [, cdata, closing, rawName, rawAttributes = '', selfClosing] = match;
    if (cdata !== undefined) {
      top.children.push(cdata);
      continue;
    }
    if (!rawName) {
      continue; // comment
    }
    const name = rawName.toLowerCase();
    if (closing) {
      const index = stack.map((element) => element.name).lastIndexOf(name);
      if (index > 0) {
        stack.length = index;
      }
      continue;
    }
    const element: Element = { name, attributes: parseAttributes(rawAttributes), children: [] };
    top.children.push(element);
    if (!selfClosing && !VOID.has(name)) {
      stack.push(element);
    }
  }
  if (last < xml.length) {
    stack[stack.length - 1]!.children.push(decodeEntities(xml.slice(last)));
  }
  return root;
}

function parseAttributes(raw: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [, name, double, single] of raw.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) {
    attributes[name!.toLowerCase()] = decodeEntities(double ?? single ?? '');
  }
  return attributes;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  Auml: 'Ä',
  Ouml: 'Ö',
  Uuml: 'Ü',
  szlig: 'ß',
  euro: '€',
  ndash: '–',
  mdash: '—',
  bdquo: '„',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (entity, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      return String.fromCodePoint(parseInt(code.slice(2), 16));
    }
    if (code.startsWith('#')) {
      return String.fromCodePoint(parseInt(code.slice(1), 10));
    }
    return ENTITIES[code] ?? entity;
  });
}

const child = (element: Element, name: string) =>
  element.children.find((node): node is Element => typeof node !== 'string' && node.name === name);
const children = (element: Element, name: string) =>
  element.children.filter((node): node is Element => typeof node !== 'string' && node.name === name);
const parameter = (macro: Element, name: string) =>
  children(macro, 'ac:parameter').find((p) => p.attributes['ac:name'] === name);
const textOf = (node: Node): string => (typeof node === 'string' ? node : node.children.map(textOf).join(''));

/** Collapses whitespace of inline text the way a browser does. */
const squash = (text: string) => text.replace(/\s+/g, ' ');

function inline(nodes: Node[]): string {
  return nodes.map(inlineNode).join('');
}

function inlineNode(node: Node): string {
  if (typeof node === 'string') {
    return squash(node);
  }
  const content = () => inline(node.children).trim();
  switch (node.name) {
    case 'strong':
    case 'b':
      return wrap('**', content());
    case 'em':
    case 'i':
      return wrap('_', content());
    case 's':
    case 'del':
      return wrap('~~', content());
    case 'code':
      return `\`${textOf(node)}\``;
    case 'br':
      return '  \n';
    case 'a': {
      const text = content();
      const href = node.attributes.href;
      return href && href !== text ? `[${text || href}](${href})` : text;
    }
    case 'ac:link': {
      const page = child(node, 'ri:page');
      const user = child(node, 'ri:user');
      const body = child(node, 'ac:plain-text-link-body') ?? child(node, 'ac:link-body');
      const label = body ? textOf(body).trim() : '';
      if (user) {
        return `@${user.attributes['ri:username'] ?? user.attributes['ri:userkey'] ?? user.attributes['ri:account-id'] ?? 'user'}`;
      }
      return label || (page ? `[Seite: ${page.attributes['ri:content-title'] ?? '?'}]` : '[Link]');
    }
    case 'ac:image':
      return '[Bild]';
    case 'ac:emoticon':
      return node.attributes['ac:emoji-fallback'] ?? '';
    case 'time':
      return node.attributes.datetime ?? content();
    case 'ac:structured-macro':
      return inlineMacro(node);
    case 'ac:placeholder':
      return '';
    default:
      return inline(node.children);
  }
}

function wrap(marker: string, text: string): string {
  return text ? `${marker}${text}${marker}` : '';
}

function inlineMacro(macro: Element): string {
  const name = macro.attributes['ac:name'] ?? 'macro';
  switch (name) {
    case 'jira': {
      const key = parameter(macro, 'key');
      const jql = parameter(macro, 'jqlQuery');
      return key ? `[Jira: ${textOf(key)}]` : jql ? `[Jira-Abfrage: ${textOf(jql)}]` : '[Jira]';
    }
    case 'status': {
      const title = parameter(macro, 'title');
      return `[Status: ${title ? textOf(title) : '?'}]`;
    }
    case 'anchor':
      return '';
    default:
      return `[Makro: ${name}]`;
  }
}

/** Storage XHTML → Markdown. */
export function storageToMarkdown(storage: string): string {
  return tidy(blocks(parse(storage).children, 0));
}

function blocks(nodes: Node[], depth: number): string {
  const out: string[] = [];
  let line: Node[] = [];
  const flush = () => {
    const text = inline(line).trim();
    if (text) {
      out.push(text);
    }
    line = [];
  };
  for (const node of nodes) {
    if (typeof node === 'string' || !isBlock(node)) {
      line.push(node);
      continue;
    }
    flush();
    out.push(block(node, depth));
  }
  flush();
  return out.filter(Boolean).join('\n\n');
}

const BLOCKS = new Set([
  'p',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'table',
  'blockquote',
  'pre',
  'hr',
  'ac:task-list',
  'ac:layout',
  'ac:layout-section',
  'ac:layout-cell',
  'ac:rich-text-body',
  'tbody',
  'thead',
  'section',
]);

function isBlock(element: Element): boolean {
  if (element.name === 'ac:structured-macro') {
    return !['jira', 'status', 'anchor'].includes(element.attributes['ac:name'] ?? '');
  }
  return BLOCKS.has(element.name);
}

function block(element: Element, depth: number): string {
  const heading = /^h([1-6])$/.exec(element.name);
  if (heading) {
    return `${'#'.repeat(Number(heading[1]))} ${inline(element.children).trim()}`;
  }
  switch (element.name) {
    case 'p':
      return inline(element.children).trim();
    case 'ul':
    case 'ol':
      return list(element, depth);
    case 'ac:task-list':
      return children(element, 'ac:task')
        .map((task) => {
          const done = textOf(child(task, 'ac:task-status') ?? '').trim() === 'complete';
          return `${'  '.repeat(depth)}- [${done ? 'x' : ' '}] ${inline(child(task, 'ac:task-body')?.children ?? []).trim()}`;
        })
        .join('\n');
    case 'table':
      return table(element);
    case 'blockquote':
      return quote(blocks(element.children, depth));
    case 'pre':
      return `\`\`\`\n${textOf(element).trim()}\n\`\`\``;
    case 'hr':
      return '---';
    case 'ac:structured-macro':
      return blockMacro(element, depth);
    default:
      return blocks(element.children, depth);
  }
}

function list(element: Element, depth: number): string {
  const ordered = element.name === 'ol';
  return children(element, 'li')
    .map((item, index) => {
      const nested = item.children.filter(
        (node): node is Element => typeof node !== 'string' && (node.name === 'ul' || node.name === 'ol'),
      );
      const own = item.children.filter((node) => !nested.includes(node as Element));
      const text = blocks(own, depth + 1).replace(/\n\n/g, '\n');
      const marker = ordered ? `${index + 1}.` : '-';
      const sub = nested.map((n) => `\n${list(n, depth + 1)}`).join('');
      return `${'  '.repeat(depth)}${marker} ${text}${sub}`;
    })
    .join('\n');
}

function table(element: Element): string {
  const rows = rowsOf(element).map((row) =>
    row.children
      .filter(
        (cell): cell is Element => typeof cell !== 'string' && (cell.name === 'td' || cell.name === 'th'),
      )
      .map((cell) => blocks(cell.children, 0).replace(/\n+/g, '<br>').replace(/\|/g, '\\|').trim()),
  );
  if (rows.length === 0) {
    return '';
  }
  const width = Math.max(...rows.map((row) => row.length));
  const line = (cells: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`;
  const [head, ...body] = rows;
  return [line(head!), line(Array.from({ length: width }, () => '---')), ...body.map(line)].join('\n');
}

function rowsOf(element: Element): Element[] {
  return element.children.flatMap((node) => {
    if (typeof node === 'string') {
      return [];
    }
    if (node.name === 'tr') {
      return [node];
    }
    return ['thead', 'tbody', 'tfoot'].includes(node.name) ? rowsOf(node) : [];
  });
}

function quote(text: string): string {
  return text
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n');
}

function blockMacro(macro: Element, depth: number): string {
  const name = macro.attributes['ac:name'] ?? 'macro';
  const rich = child(macro, 'ac:rich-text-body');
  const plain = child(macro, 'ac:plain-text-body');
  const title = parameter(macro, 'title');
  const body = rich ? blocks(rich.children, depth) : plain ? textOf(plain).trim() : '';
  switch (name) {
    case 'info':
    case 'note':
    case 'tip':
    case 'warning':
    case 'panel':
    case 'excerpt':
    case 'expand':
    case 'details': {
      const label = `**${name.toUpperCase()}${title ? `: ${textOf(title)}` : ''}**`;
      return quote(body ? `${label}\n${body}` : label);
    }
    case 'code':
    case 'noformat':
      return `\`\`\`\n${body}\n\`\`\``;
    case 'toc':
    case 'children':
    case 'pagetree':
    case 'recently-updated':
    case 'contentbylabel':
      return '';
    default:
      return body ? `[Makro: ${name}]\n${body}` : `[Makro: ${name}]`;
  }
}

function tidy(markdown: string): string {
  return `${markdown
    .replace(/[ \t]+\n/g, (match) => (match.startsWith('  ') ? '  \n' : '\n'))
    .replace(/\n{3,}/g, '\n\n')
    .trim()}\n`;
}

// ---------------------------------------------------------------------------------------------------------------

/** Markdown (the subset the review comment uses) → storage XHTML. */
export function markdownToStorage(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let index = 0;

  const isTableLine = (line: string | undefined) => line !== undefined && /^\s*\|.*\|\s*$/.test(line);
  const isListLine = (line: string | undefined) => line !== undefined && /^\s*(?:[-*]|\d+[.)])\s+/.test(line);

  while (index < lines.length) {
    const line = lines[index]!;
    if (!line.trim()) {
      index++;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      out.push(`<h${level}>${inlineToStorage(heading[2]!.trim())}</h${level}>`);
      index++;
      continue;
    }
    if (/^\s*(?:---+|\*\*\*+)\s*$/.test(line)) {
      out.push('<hr />');
      index++;
      continue;
    }
    if (line.startsWith('```')) {
      const code: string[] = [];
      index++;
      while (index < lines.length && !lines[index]!.startsWith('```')) {
        code.push(lines[index]!);
        index++;
      }
      index++;
      out.push(`<pre>${escapeHtml(code.join('\n'))}</pre>`);
      continue;
    }
    if (isTableLine(line)) {
      const rows: string[][] = [];
      while (isTableLine(lines[index])) {
        const cells = splitRow(lines[index]!);
        if (!cells.every((cell) => /^:?-{3,}:?$/.test(cell))) {
          rows.push(cells);
        }
        index++;
      }
      const [head, ...body] = rows;
      out.push(
        `<table><tbody>${[
          `<tr>${head!.map((cell) => `<th>${inlineToStorage(cell)}</th>`).join('')}</tr>`,
          ...body.map((row) => `<tr>${row.map((cell) => `<td>${inlineToStorage(cell)}</td>`).join('')}</tr>`),
        ].join('')}</tbody></table>`,
      );
      continue;
    }
    if (isListLine(line)) {
      const items: string[] = [];
      while (isListLine(lines[index])) {
        items.push(lines[index]!);
        index++;
        // continuation lines (indented, not a new item) belong to the last item
        while (
          index < lines.length &&
          lines[index]!.trim() &&
          /^\s+/.test(lines[index]!) &&
          !isListLine(lines[index])
        ) {
          items[items.length - 1] += `\n${lines[index]!.trim()}`;
          index++;
        }
      }
      out.push(listToStorage(items));
      continue;
    }
    if (line.startsWith('>')) {
      const quoted: string[] = [];
      while (index < lines.length && lines[index]!.startsWith('>')) {
        quoted.push(lines[index]!.replace(/^>\s?/, ''));
        index++;
      }
      out.push(`<blockquote>${markdownToStorage(quoted.join('\n'))}</blockquote>`);
      continue;
    }
    const paragraph: string[] = [];
    while (
      index < lines.length &&
      lines[index]!.trim() &&
      !/^(#{1,6})\s/.test(lines[index]!) &&
      !isTableLine(lines[index]) &&
      !isListLine(lines[index]) &&
      !lines[index]!.startsWith('>') &&
      !lines[index]!.startsWith('```')
    ) {
      paragraph.push(lines[index]!);
      index++;
    }
    out.push(`<p>${paragraph.map((text) => inlineToStorage(text.trim())).join('<br />')}</p>`);
  }
  return out.join('');
}

function listToStorage(items: string[]): string {
  // nesting by indentation: two or more spaces deeper than the first item
  const indentOf = (item: string) => /^\s*/.exec(item)![0].length;
  const base = indentOf(items[0]!);
  const ordered = /^\s*\d+[.)]/.test(items[0]!);
  const tag = ordered ? 'ol' : 'ul';
  const parts: string[] = [];
  let index = 0;
  while (index < items.length) {
    const item = items[index]!;
    const text = item.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '');
    index++;
    const nested: string[] = [];
    while (index < items.length && indentOf(items[index]!) > base) {
      nested.push(items[index]!);
      index++;
    }
    const content = text
      .split('\n')
      .map((part) => inlineToStorage(part))
      .join('<br />');
    parts.push(`<li>${content}${nested.length > 0 ? listToStorage(nested) : ''}</li>`);
  }
  return `<${tag}>${parts.join('')}</${tag}>`;
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Inline Markdown: `code`, **bold**, _italic_ / *italic*, [text](url), <br>. */
export function inlineToStorage(text: string): string {
  const codes: string[] = [];
  let result = text.replace(/`([^`]+)`/g, (_, code: string) => {
    codes.push(`<code>${escapeHtml(code)}</code>`);
    return `\uE000${codes.length - 1}\uE000`;
  });
  const breaks = result.split(/<br\s*\/?>/i);
  result = breaks
    .map((part) =>
      escapeHtml(part)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^\w*])\*(?!\s)(.+?)\*(?!\w)/g, '$1<em>$2</em>')
        .replace(/(^|[^\w])_(?!\s)(.+?)_(?!\w)/g, '$1<em>$2</em>')
        .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>'),
    )
    .join('<br />');
  return result.replace(/\uE000(\d+)\uE000/g, (_, i: string) => codes[Number(i)]!);
}

/** Plain text of storage XHTML (for one-line previews and comment detection). */
export function storageToText(storage: string): string {
  return squash(textOf(parse(storage))).trim();
}
