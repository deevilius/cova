import { createElement, type ReactNode } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { headingId, resolveDocImage, resolveDocLink, splitContainers } from '../docs/content';
import { navigate } from '../routes';

interface HastNode {
  type: string;
  value?: string;
  children?: HastNode[];
}

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: Record<string, unknown>;
}

/**
 * The one HTML tag the docs use in prose: `<kbd>Ctrl</kbd>`. Raw HTML is never rendered, so this turns the three
 * nodes (`<kbd>`, text, `</kbd>`) into a kbd element.
 */
export function remarkKbd() {
  const visit = (node: MdNode) => {
    const children = node.children;
    if (!children) {
      return;
    }
    for (let i = 0; i + 2 < children.length; i++) {
      const [open, text, close] = [children[i]!, children[i + 1]!, children[i + 2]!];
      if (
        open.type === 'html' &&
        open.value === '<kbd>' &&
        text.type === 'text' &&
        close.value === '</kbd>'
      ) {
        children.splice(i, 3, {
          type: 'emphasis',
          children: [{ type: 'text', value: text.value }],
          data: { hName: 'kbd' },
        });
      }
    }
    children.forEach(visit);
  };
  return (tree: MdNode) => visit(tree);
}

function textOf(node: HastNode | undefined): string {
  if (!node) {
    return '';
  }
  if (node.type === 'text') {
    return node.value ?? '';
  }
  return (node.children ?? []).map(textOf).join('');
}

/** Scrolls the docs to an anchor, or to the top when there is none. */
export function scrollToAnchor(hash: string | undefined): void {
  const target = hash ? document.getElementById(hash) : undefined;
  if (target) {
    target.scrollIntoView?.({ block: 'start' });
  } else {
    document.querySelector('.content')?.scrollTo?.({ top: 0 });
  }
}

function heading(level: 1 | 2 | 3 | 4 | 5 | 6): Components['h1'] {
  return function Heading({ node, children }) {
    return createElement(`h${level}`, { id: headingId(textOf(node as HastNode)) }, children);
  };
}

function components(slug: string): Components {
  return {
    h1: heading(1),
    h2: heading(2),
    h3: heading(3),
    h4: heading(4),
    h5: heading(5),
    h6: heading(6),
    a({ href = '', children }) {
      const link = resolveDocLink(href, slug);
      switch (link.kind) {
        case 'external':
          return (
            <a href={link.href} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          );
        case 'anchor':
          return (
            <a
              href={`#${link.hash}`}
              onClick={(event) => {
                event.preventDefault();
                window.history.replaceState(null, '', `#${link.hash}`);
                scrollToAnchor(link.hash);
              }}
            >
              {children}
            </a>
          );
        case 'page':
          return (
            <a
              href={link.path}
              onClick={(event) => {
                event.preventDefault();
                navigate(link.path);
                requestAnimationFrame(() => scrollToAnchor(link.hash));
              }}
            >
              {children}
            </a>
          );
        default:
          return (
            <span
              className="doc-elsewhere"
              data-missing={link.missing ? 'true' : undefined}
              title={
                link.missing ? `Page not found: ${link.target}` : 'Only in the full docs – run: cova docs'
              }
            >
              {children}
            </span>
          );
      }
    },
    img({ src, alt }) {
      const url = typeof src === 'string' ? resolveDocImage(src, slug) : undefined;
      return url ? <img src={url} alt={alt ?? ''} loading="lazy" /> : <span className="muted">[{alt}]</span>;
    },
    table({ children }) {
      return (
        <div className="doc-table">
          <table>{children}</table>
        </div>
      );
    },
  };
}

function Part({ text, slug }: { text: string; slug: string }) {
  return (
    <Markdown remarkPlugins={[remarkGfm, remarkKbd]} components={components(slug)}>
      {text}
    </Markdown>
  );
}

/**
 * A page of the COVA docs: GitHub-flavoured Markdown plus the VitePress containers (tip, info, warning, danger,
 * details). Rendered as React elements, never as HTML; links between pages stay inside Studio.
 */
export function DocMarkdown({ markdown, slug }: { markdown: string; slug: string }) {
  const parts: ReactNode[] = splitContainers(markdown).map((segment, index) => {
    if (segment.kind === 'markdown') {
      return <Part key={index} text={segment.text} slug={slug} />;
    }
    if (segment.type === 'details') {
      return (
        <details key={index} className="doc-details">
          <summary>{segment.title}</summary>
          <Part text={segment.text} slug={slug} />
        </details>
      );
    }
    return (
      <aside key={index} className={`doc-box ${segment.type}`}>
        <p className="doc-box-title">{segment.title}</p>
        <Part text={segment.text} slug={slug} />
      </aside>
    );
  });
  return <article className="doc">{parts}</article>;
}
