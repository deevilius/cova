import { useMemo, useState } from 'react';

import { editorLink, plural, type TestCase } from '../api';
import { RunViews } from '../components/RunViews';
import { useSession } from '../session';
import { useTasks } from '../task';
import { useOverview } from '../useOverview';

/** The tests grouped by spec file, filtered by text (title or file) and tag. */
export function groupTests(tests: TestCase[], query: string, tag: string): Array<[string, TestCase[]]> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, TestCase[]>();
  for (const test of tests) {
    const text = `${test.file} ${test.title}`.toLowerCase();
    if (!words.every((word) => text.includes(word)) || (tag && !test.tags.includes(tag))) {
      continue;
    }
    groups.set(test.file, [...(groups.get(test.file) ?? []), test]);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}

/** Test explorer: spec files and their tests – run, debug or open any of them in VS Code. */
export function Tests() {
  const { project, title, stage } = useSession();
  const { overview, error, loading, refresh } = useOverview(project);
  const tasks = useTasks();
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('');
  const [closed, setClosed] = useState<string[]>([]);
  const groups = useMemo(() => groupTests(overview?.tests ?? [], query, tag), [overview, query, tag]);

  const run = (kind: 'run' | 'debug', target: string) =>
    project && stage && void tasks.start(kind, project, { stage: stage.name, target });

  return (
    <div className="screen">
      <div className="title-row">
        <h1>Run tests</h1>
        <button type="button" className="ghost" onClick={refresh} disabled={loading}>
          {loading ? 'Listing…' : 'List again'}
        </button>
      </div>
      <p className="lead">
        {title} · run and debug on stage <strong>{stage?.name}</strong>
      </p>
      <RunViews current="/tests" />

      <div className="toolbar">
        <input
          className="search"
          type="search"
          placeholder="Filter by title or file"
          aria-label="Filter tests"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select aria-label="Filter by tag" value={tag} onChange={(event) => setTag(event.target.value)}>
          <option value="">All tags</option>
          {overview?.tags.map(({ tag: name, count }) => (
            <option key={name} value={name}>
              {name} ({count})
            </option>
          ))}
        </select>
        <span className="muted">
          {plural(
            groups.reduce((sum, [, tests]) => sum + tests.length, 0),
            'test',
          )}{' '}
          in {plural(groups.length, 'file')}
        </span>
      </div>

      {error ? <p className="error">{error}</p> : null}
      {tasks.error ? <p className="error">{tasks.error}</p> : null}
      {loading && !overview ? <p className="muted">Listing the tests of {title}…</p> : null}

      <ul className="tree" aria-label="Spec files">
        {groups.map(([file, tests]) => {
          const open = !closed.includes(file);
          return (
            <li key={file}>
              <div className="tree-file">
                <button
                  type="button"
                  className="tree-toggle"
                  aria-expanded={open}
                  onClick={() => setClosed(open ? [...closed, file] : closed.filter((item) => item !== file))}
                >
                  {open ? '▾' : '▸'} <span className="mono">spec/{file}</span>
                  <span className="muted"> · {tests.length}</span>
                </button>
                <span className="row-actions">
                  <button
                    type="button"
                    className="mini"
                    disabled={tasks.busy}
                    onClick={() => run('run', `spec/${file}`)}
                  >
                    Run file
                  </button>
                  {overview ? (
                    <a className="mini" href={editorLink(overview.root, `spec/${file}`)}>
                      Open
                    </a>
                  ) : null}
                </span>
              </div>
              {open ? (
                <ul className="tree-tests">
                  {tests.map((test) => (
                    <li key={`${test.file}:${test.line}`}>
                      <span className="tree-title">
                        {test.title}
                        {test.tags.map((name) => (
                          <span key={name} className="badge subtle">
                            {name}
                          </span>
                        ))}
                      </span>
                      <span className="row-actions">
                        <button
                          type="button"
                          className="mini"
                          disabled={tasks.busy}
                          aria-label={`Run ${test.title}`}
                          onClick={() => run('run', `spec/${test.file}:${test.line}`)}
                        >
                          Run
                        </button>
                        <button
                          type="button"
                          className="mini"
                          disabled={tasks.busy}
                          aria-label={`Debug ${test.title}`}
                          onClick={() => run('debug', `spec/${test.file}:${test.line}`)}
                        >
                          Debug
                        </button>
                        {overview ? (
                          <a
                            className="mini"
                            href={editorLink(overview.root, `spec/${test.file}`, test.line)}
                            aria-label={`Open ${test.title} in VS Code`}
                          >
                            Open
                          </a>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      {overview && groups.length === 0 ? <p className="muted">No test matches.</p> : null}
    </div>
  );
}
