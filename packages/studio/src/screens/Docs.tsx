import { useEffect } from 'react';

import { DocMarkdown, scrollToAnchor } from '../components/DocMarkdown';
import { docPage, docPath, docsNav, slugOfPath, type DocNavItem } from '../docs/content';
import { navigate } from '../routes';

function NavLink({ item, active }: { item: DocNavItem; active: string }) {
  const current = item.slug === active;
  const open = item.children && (current || active.startsWith(`${item.slug}/`));
  return (
    <li>
      <a
        href={docPath(item.slug)}
        className={current ? 'active' : undefined}
        aria-current={current ? 'page' : undefined}
        onClick={(event) => {
          event.preventDefault();
          navigate(docPath(item.slug));
        }}
      >
        {item.text}
      </a>
      {open ? (
        <ul>
          {item.children!.map((child) => (
            <NavLink key={child.slug} item={child} active={active} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** The COVA docs inside Studio: the guide, the CLI reference, decisions and more – the full docs are `cova docs`. */
export function Docs({ path }: { path: string }) {
  const slug = slugOfPath(path);
  const page = docPage(slug);

  useEffect(() => {
    document.title = page ? `${page.title} · Docs · COVA Studio` : 'Docs · COVA Studio';
    scrollToAnchor(window.location.hash.slice(1) || undefined);
  }, [page]);

  return (
    <div className="docs">
      <nav className="docs-nav" aria-label="Docs">
        {docsNav.map((group) => (
          <div key={group.text} className="docs-nav-group">
            <div className="nav-heading">{group.text}</div>
            <ul>
              {group.items.map((item) => (
                <NavLink key={item.slug} item={item} active={slug} />
              ))}
            </ul>
          </div>
        ))}
        <p className="muted docs-nav-note">
          API reference: <code>cova docs reference</code>
        </p>
      </nav>
      <div className="docs-page">
        {page ? (
          <DocMarkdown key={slug} markdown={page.markdown} slug={slug} />
        ) : (
          <div className="doc">
            <h1>Page not found</h1>
            <p className="muted">
              There is no page <code>{slug}</code> in the docs.{' '}
              <button type="button" className="link" onClick={() => navigate('/docs')}>
                Open the quick start →
              </button>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
