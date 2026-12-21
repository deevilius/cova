import { lazy, Suspense } from 'react';

import { useOpenFile } from '../files';

/**
 * The file viewer with its Markdown renderer and the bundled docs, loaded when the first file is opened – so the
 * start page does not wait for them.
 */
export const FileView = lazy(() => import('./FileView').then((module) => ({ default: module.FileView })));

/** The side panel with the file opened from a chat, a report or a list. */
export function FilePanel() {
  const { path } = useOpenFile();
  return path ? (
    <aside className="file-panel" aria-label="File">
      <Suspense fallback={<p className="muted">Loading…</p>}>
        <FileView path={path} />
      </Suspense>
    </aside>
  ) : null;
}
