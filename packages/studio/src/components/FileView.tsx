import { useEffect, useState } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { ApiError, editorLink, fileApi, rawFileUrl, type QaProblem, type RepoFile } from '../api';
import { joinPath, mayLeave, openFile, repoPath, useOpenFile } from '../files';
import { navigate } from '../routes';
import { useSession } from '../session';

const PICTURE = /\.(png|jpe?g|gif|webp)$/i;

/** YAML front matter (`---` … `---`) and the Markdown after it. */
export function splitFrontMatter(content: string): { front: Array<[string, string]>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
  if (!match) {
    return { front: [], body: content };
  }
  const front: Array<[string, string]> = [];
  for (const line of match[1]!.split(/\r?\n/)) {
    const field = /^([\w-]+):\s*(.*)$/.exec(line);
    if (field) {
      front.push([field[1]!, field[2]!.replace(/^["']|["']$/g, '')]);
    } else if (front.length && line.trim()) {
      // a list item or a continued value belongs to the field above
      const last = front.at(-1)!;
      last[1] = `${last[1]} ${line.trim()}`.trim();
    }
  }
  return { front, body: content.slice(match[0].length) };
}

/** Links and pictures of a viewed file: relative ones stay in Studio, web links open a new tab. */
function components(file: string): Components {
  return {
    a({ href = '', children }) {
      if (/^https?:\/\//i.test(href)) {
        return (
          <a href={href} target="_blank" rel="noreferrer noopener">
            {children}
          </a>
        );
      }
      if (href.startsWith('#') || /^[a-z]+:/i.test(href)) {
        return <span>{children}</span>;
      }
      const target = joinPath(file, decodeURI(href.split('#')[0]!));
      const path = target && repoPath(target);
      return path ? (
        <button type="button" className="file-link" onClick={() => openFile(path)}>
          {children}
        </button>
      ) : (
        <span title={href}>{children}</span>
      );
    },
    img({ src, alt }) {
      const target = typeof src === 'string' && !/^[a-z]+:/i.test(src) ? joinPath(file, src) : undefined;
      return target ? (
        <img src={rawFileUrl(target)} alt={alt ?? ''} loading="lazy" />
      ) : (
        <span className="muted">[{alt}]</span>
      );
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

/** A file as Studio shows it: rendered Markdown (or YAML as text) and, for test artefacts, an editor. */
export function FileView({ path, page = false }: { path: string; page?: boolean }) {
  const { info } = useSession();
  const { close, setDirty } = useOpenFile();
  const [file, setFile] = useState<RepoFile>();
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState<{ text: string; problems: QaProblem[] }>();

  const picture = PICTURE.test(path);
  const editing = draft !== undefined;
  const dirty = editing && draft !== file?.content;

  useEffect(() => setDirty(dirty), [dirty, setDirty]);

  useEffect(() => {
    setFile(undefined);
    setError(undefined);
    setDraft(undefined);
    setNotice(undefined);
    setConflict(false);
    if (picture) {
      return;
    }
    let open = true;
    fileApi.read(path).then(
      (loaded) => open && setFile(loaded),
      (failed: Error) => open && setError(failed.message),
    );
    return () => {
      open = false;
    };
  }, [path, picture]);

  const reload = async () => {
    const loaded = await fileApi.read(path);
    setFile(loaded);
    setDraft(undefined);
    setConflict(false);
  };

  const save = async (hash: string) => {
    if (draft === undefined) {
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      const saved = await fileApi.save(path, draft, hash);
      setFile({ ...file!, content: draft, hash: saved.hash });
      setDraft(undefined);
      setConflict(false);
      setNotice({ text: 'Saved.', problems: saved.problems });
    } catch (failed) {
      if (failed instanceof ApiError && failed.status === 409) {
        setConflict(true);
      } else {
        setError((failed as Error).message);
      }
    } finally {
      setSaving(false);
    }
  };

  const keepMine = async () => {
    const latest = await fileApi.read(path);
    await save(latest.hash);
  };

  const { front, body } = splitFrontMatter(file?.content ?? '');
  const markdown = /\.(md|markdown)$/i.test(path);

  return (
    <section className={`file-view${page ? ' page' : ''}`} aria-label={`File ${path}`}>
      <header className="file-head">
        <div className="file-title mono" title={path}>
          {path}
        </div>
        <div className="file-actions">
          {file?.editable && !editing ? (
            <button type="button" className="primary" onClick={() => setDraft(file.content)}>
              Edit
            </button>
          ) : null}
          {editing ? (
            <>
              <button
                type="button"
                className="primary"
                disabled={saving || !dirty}
                onClick={() => void save(file!.hash)}
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => mayLeave(dirty) && setDraft(undefined)}
                disabled={saving}
              >
                Cancel
              </button>
            </>
          ) : null}
          {!page ? (
            <button
              type="button"
              className="ghost"
              title="Open as a page"
              onClick={() => {
                if (mayLeave(dirty)) {
                  setDirty(false);
                  navigate(`/files?${new URLSearchParams({ path })}`);
                  close();
                }
              }}
            >
              ⤢
            </button>
          ) : null}
          {info.root ? (
            <a className="ghost" href={editorLink(info.root, path)} title="Open in VS Code">
              VS Code
            </a>
          ) : null}
          {!page ? (
            <button type="button" className="ghost icon" aria-label="Close file" onClick={close}>
              ✕
            </button>
          ) : null}
        </div>
      </header>

      {conflict ? (
        <div className="file-banner warn" role="alert">
          The file changed while you edited it (an agent or another window).
          <div className="actions start">
            <button type="button" className="ghost" onClick={() => void reload()}>
              Load the new version (drop mine)
            </button>
            <button type="button" className="primary" onClick={() => void keepMine()}>
              Keep my version
            </button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <div className={`file-banner${notice.problems.length ? ' warn' : ' ok'}`} role="status">
          {notice.text}
          {notice.problems.length ? (
            <ul>
              {notice.problems.map((problem) => (
                <li key={problem.message}>
                  {problem.level === 'error' ? 'Error' : 'Warning'}: {problem.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="file-body">
        {picture ? (
          <img src={rawFileUrl(path)} alt={path} />
        ) : editing ? (
          <textarea
            className="file-editor"
            aria-label={`Edit ${path}`}
            value={draft}
            spellCheck
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
                event.preventDefault();
                if (dirty && !saving) {
                  void save(file!.hash);
                }
              }
            }}
          />
        ) : !file ? (
          error ? null : (
            <p className="muted">Loading…</p>
          )
        ) : markdown ? (
          <article className="doc">
            {front.length ? (
              <dl className="facts file-front">
                {front.map(([key, value]) => (
                  <div className="fact" key={key}>
                    <dt>{key}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            <Markdown remarkPlugins={[remarkGfm]} components={components(path)}>
              {body}
            </Markdown>
          </article>
        ) : (
          <pre className="file-text">{file.content}</pre>
        )}
      </div>
      {file && !file.editable && !picture ? (
        <p className="muted small file-foot">Read only – Studio edits Markdown in qa/ of a project.</p>
      ) : null}
    </section>
  );
}

/** The side panel with the file opened from a chat, a report or a list. */
export function FilePanel() {
  const { path } = useOpenFile();
  return path ? (
    <aside className="file-panel" aria-label="File">
      <FileView path={path} />
    </aside>
  ) : null;
}
