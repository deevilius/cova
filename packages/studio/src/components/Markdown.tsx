import { Fragment, type ReactNode } from 'react';

import { FileLink, repoPath } from '../files';

/** A path of the repository in plain text, e.g. `projects/saucedemo/qa/sessions/2026-12-18-menu/report.md`. */
const PATH = String.raw`(?<![\w/.-])(?:\./)?(?:projects|docs)/[^\s\`'"<>()|]+\.(?:md|markdown|ya?ml|feature|txt|png|jpe?g|gif|webp)\b`;

/**
 * `**bold**`, `` `code` ``, links and file paths in one line of text – as React elements, never as HTML. A path of
 * the repository (plain, in backticks or as a relative link) opens the file in Studio's side panel.
 */
export function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const pattern = new RegExp(
    String.raw`(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60|\[[^\]\n]+\]\((?:https?:\/\/|\.{0,2}\/|projects\/|docs\/)[^)\s]+\)|${PATH})`,
    'g',
  );
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) {
      parts.push(text.slice(last, match.index));
    }
    const token = match[0];
    if (token.startsWith('**')) {
      parts.push(<strong key={index++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`')) {
      const code = token.slice(1, -1);
      const file = repoPath(code);
      parts.push(
        file ? (
          <FileLink key={index++} path={file}>
            <code>{code}</code>
          </FileLink>
        ) : (
          <code key={index++}>{code}</code>
        ),
      );
    } else if (token.startsWith('[')) {
      const [, label, href] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)!;
      const file = repoPath(href!);
      parts.push(
        /^https?:\/\//.test(href!) ? (
          <a key={index++} href={href} target="_blank" rel="noreferrer noopener">
            {label}
          </a>
        ) : file ? (
          <FileLink key={index++} path={file}>
            {label}
          </FileLink>
        ) : (
          <code key={index++}>{label}</code>
        ),
      );
    } else {
      const file = repoPath(token);
      parts.push(
        file ? (
          <FileLink key={index++} path={file}>
            {token}
          </FileLink>
        ) : (
          token
        ),
      );
    }
    last = match.index + token.length;
  }
  if (last < text.length) {
    parts.push(text.slice(last));
  }
  return parts;
}

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'paragraph'; text: string };

/** The blocks of an agent's Markdown: headings, fenced code, lists and paragraphs – enough for a chat. */
export function blocks(markdown: string): Block[] {
  const result: Block[] = [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith('```')) {
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i]!.startsWith('```'); i++) {
        code.push(lines[i]!);
      }
      result.push({ kind: 'code', text: code.join('\n') });
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      result.push({ kind: 'heading', level: heading[1]!.length, text: heading[2]! });
      continue;
    }
    const item = /^\s*(?:([-*])|(\d+)\.)\s+(.*)$/.exec(line);
    if (item) {
      const ordered = Boolean(item[2]);
      const previous = result.at(-1);
      if (previous?.kind === 'list' && previous.ordered === ordered) {
        previous.items.push(item[3]!);
      } else {
        result.push({ kind: 'list', ordered, items: [item[3]!] });
      }
      continue;
    }
    if (!line.trim()) {
      continue;
    }
    const previous = result.at(-1);
    if (previous?.kind === 'paragraph' && lines[i - 1]?.trim()) {
      previous.text += `\n${line}`;
    } else {
      result.push({ kind: 'paragraph', text: line });
    }
  }
  return result;
}

/** An agent's Markdown, rendered without `innerHTML` – nothing the agent writes can become markup or script. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      {blocks(text).map((block, index) => {
        switch (block.kind) {
          case 'heading':
            return <h4 key={index}>{inline(block.text)}</h4>;
          case 'code':
            return <pre key={index}>{block.text}</pre>;
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul';
            return (
              <List key={index}>
                {block.items.map((entry, position) => (
                  <li key={position}>{inline(entry)}</li>
                ))}
              </List>
            );
          }
          default:
            return (
              <p key={index}>
                {block.text.split('\n').map((line, position) => (
                  <Fragment key={position}>
                    {position > 0 ? <br /> : null}
                    {inline(line)}
                  </Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
}
