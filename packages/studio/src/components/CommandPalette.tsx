import { useEffect, useMemo, useRef, useState } from 'react';

import { navigate, type Route, routes } from '../routes';

/** Finds routes whose title or summary contains every word of the query. */
export function searchRoutes(query: string, all: Route[] = routes): Route[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return all.filter((route) => {
    const text = `${route.title} ${route.summary}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Ctrl+K: find every screen by name and go there with Enter. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => searchRoutes(query), [query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      input.current?.focus();
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const choose = (route: Route | undefined) => {
    if (route) {
      navigate(route.path);
      onClose();
    }
  };

  return (
    <div className="overlay" role="presentation" onMouseDown={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <input
          ref={input}
          className="palette-input"
          placeholder="Go to…  (type a screen or what you want to do)"
          aria-label="Search screens"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive((index) => Math.min(index + 1, matches.length - 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((index) => Math.max(index - 1, 0));
            } else if (event.key === 'Enter') {
              choose(matches[active]);
            } else if (event.key === 'Escape') {
              onClose();
            }
          }}
        />
        <ul className="palette-list" role="listbox" aria-label="Screens">
          {matches.map((route, index) => (
            <li
              key={route.path}
              role="option"
              aria-selected={index === active}
              className={index === active ? 'active' : undefined}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(route)}
            >
              <span className="palette-title">{route.title}</span>
              <span className="palette-summary">{route.summary}</span>
              {route.phase ? <span className="badge">{route.phase}</span> : null}
            </li>
          ))}
          {matches.length === 0 ? <li className="palette-empty">Nothing found.</li> : null}
        </ul>
      </div>
    </div>
  );
}
