import { createContext, type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react';

const OPEN_FILE = 'cova:open-file';

/** Text and pictures Studio opens itself; anything else stays a plain path. */
export const VIEWABLE = /\.(md|markdown|ya?ml|feature|txt|png|jpe?g|gif|webp)$/i;

/**
 * A path of the repository as an agent writes it – `projects/…`, `docs/…`, also with `./` in front or backslashes.
 * `undefined` for anything else: URLs, absolute paths, `..`.
 */
export function repoPath(text: string): string | undefined {
  const path = text.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/:\d+$/, '');
  return /^(projects|docs)\/[^\s`'"<>|]+$/.test(path) &&
    !path.split('/').includes('..') &&
    VIEWABLE.test(path)
    ? path
    : undefined;
}

/** `dir/a.md` + `../b.md` → `b.md`; `undefined` if it leaves the repository. */
export function joinPath(base: string, relative: string): string | undefined {
  const parts = base.split('/').slice(0, -1);
  for (const part of relative.split('/')) {
    if (part === '..') {
      if (parts.length === 0) {
        return undefined;
      }
      parts.pop();
    } else if (part && part !== '.') {
      parts.push(part);
    }
  }
  return parts.join('/');
}

/** Opens a file of the repository in the side panel – from anywhere, also from plain functions like `inline()`. */
export function openFile(path: string): void {
  window.dispatchEvent(new CustomEvent<string>(OPEN_FILE, { detail: path }));
}

interface OpenFile {
  path?: string;
  close: () => void;
  /** The editor tells whether it holds unsaved text – opening another file or closing asks first. */
  setDirty: (dirty: boolean) => void;
}

const FilesContext = createContext<OpenFile | undefined>(undefined);

/** Asks before unsaved edits are thrown away. */
export function mayLeave(dirty: boolean): boolean {
  return !dirty || window.confirm('Discard your unsaved changes?');
}

/** The file open in the side panel. */
export function FilesProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState<string>();
  const dirty = useRef(false);
  // before the first paint: a file opened right after it must not get lost
  useLayoutEffect(() => {
    const onOpen = (event: Event) => {
      if (mayLeave(dirty.current)) {
        dirty.current = false;
        setPath((event as CustomEvent<string>).detail);
      }
    };
    window.addEventListener(OPEN_FILE, onOpen);
    return () => window.removeEventListener(OPEN_FILE, onOpen);
  }, []);
  const value: OpenFile = {
    path,
    close: () => {
      if (mayLeave(dirty.current)) {
        dirty.current = false;
        setPath(undefined);
      }
    },
    setDirty: (next) => {
      dirty.current = next;
    },
  };
  return <FilesContext.Provider value={value}>{children}</FilesContext.Provider>;
}

export function useOpenFile(): OpenFile {
  return useContext(FilesContext) ?? { close: () => {}, setDirty: () => {} };
}

/** A button that opens a file in the panel, looking like the path it is. */
export function FileLink({ path, children }: { path: string; children?: ReactNode }) {
  return (
    <button type="button" className="file-link" title={`Open ${path}`} onClick={() => openFile(path)}>
      {children ?? path}
    </button>
  );
}
