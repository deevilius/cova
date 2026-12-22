import { useEffect, useState } from 'react';

import { api, plural, type PreviewRow } from '../api';
import { Live } from '../components/Live';
import { RunViews } from '../components/RunViews';
import { useSession } from '../session';
import { useTasks } from '../task';
import { useOverview } from '../useOverview';

/** Toggles a value in a list. */
function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

/** "1 test", "12 tests". */
export const tests = (count: number) => plural(count, 'test');

/** What `cova run` would be for the form – so people learn the command line on the way. */
export function commandFor(
  project: string,
  stage: string,
  browsers: string[],
  tags: string[],
  lastFailed: boolean,
  domains: string[] = [],
) {
  return [
    'cova run',
    `-p ${project}`,
    `--stage ${stage}`,
    browsers.length ? `--browsers ${browsers.join(',')}` : '',
    ...tags.map((tag) => `--tag ${tag}`),
    domains.length ? `--domain ${domains.join(',')}` : '',
    lastFailed ? '--last-failed' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Run tests: browsers and tags for the session's project and stage, a preview, then the live run. */
export function Run() {
  const { info, project, title, stage } = useSession();
  const { overview, error, loading } = useOverview(project);
  const tasks = useTasks();
  const [browsers, setBrowsers] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>(info.last.tags ?? []);
  const [domains, setDomains] = useState<string[]>([]);
  const [lastFailed, setLastFailed] = useState(false);
  const [preview, setPreview] = useState<PreviewRow>();

  // the browsers of the last run, else all of the project
  useEffect(() => {
    if (overview) {
      const remembered = info.last.browsers
        ?.split(',')
        .filter((browser) => overview.browsers.includes(browser));
      setBrowsers(remembered?.length ? remembered : overview.browsers);
      // keep only tags this project has
      setDomains((chosen) => chosen.filter((name) => overview.domains.some((entry) => entry.name === name)));
      setTags((chosen) => chosen.filter((tag) => overview.tags.some((entry) => entry.tag === tag)));
    }
  }, [overview, info.last.browsers]);

  useEffect(() => {
    if (!project || !stage || !overview) {
      return;
    }
    let current = true;
    api.preview(project, { stage: stage.name, browsers, tags, domains }).then(
      (rows) => current && setPreview(rows[0]),
      () => current && setPreview(undefined),
    );
    return () => {
      current = false;
    };
  }, [project, stage, overview, browsers, tags, domains]);

  const snapshot = tasks.snapshot;
  const showLive = snapshot?.task && (tasks.busy || snapshot.task.project === project);

  if (!project || !stage) {
    return (
      <div className="screen">
        <h1>Run tests</h1>
        <p className="muted">Loading…</p>
      </div>
    );
  }

  const start = (extra: { lastFailed?: boolean } = {}) =>
    tasks.start('run', project, {
      stage: stage.name,
      browsers,
      tags,
      ...(domains.length ? { domains } : {}),
      lastFailed: extra.lastFailed ?? lastFailed,
    });

  return (
    <div className="screen">
      <h1>Run tests</h1>
      <p className="lead">
        {title} on stage <strong>{stage.name}</strong>
        {stage.production ? <span className="badge danger">production</span> : null}
      </p>
      <RunViews current="/run" />

      <form
        className="panel run-form"
        onSubmit={(event) => {
          event.preventDefault();
          void start();
        }}
      >
        {error ? <p className="error">{error}</p> : null}
        {loading && !overview ? <p className="muted">Listing the tests of {title}…</p> : null}
        {overview ? (
          <>
            <fieldset>
              <legend>Browsers</legend>
              <div className="chips">
                {overview.browsers.map((browser) => (
                  <label key={browser} className={`chip${browsers.includes(browser) ? ' on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={browsers.includes(browser)}
                      onChange={() => setBrowsers(toggle(browsers, browser))}
                    />
                    {browser}
                  </label>
                ))}
                {overview.browsers.length === 0 ? <span className="muted">API tests only</span> : null}
              </div>
            </fieldset>
            {overview.domains.length ? (
              <fieldset>
                <legend>
                  Domains{' '}
                  {domains.length === 0 ? <span className="muted">– none chosen: all tests</span> : null}
                </legend>
                <div className="chips">
                  {overview.domains.map(({ name, title: label, count }) => (
                    <label key={name} className={`chip${domains.includes(name) ? ' on' : ''}`}>
                      <input
                        type="checkbox"
                        checked={domains.includes(name)}
                        onChange={() => setDomains(toggle(domains, name))}
                      />
                      {label} <span className="muted">{count}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
            <fieldset>
              <legend>
                Tags {tags.length === 0 ? <span className="muted">– none chosen: all tests</span> : null}
              </legend>
              <div className="chips">
                {overview.tags.map(({ tag, count }) => (
                  <label key={tag} className={`chip${tags.includes(tag) ? ' on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={tags.includes(tag)}
                      onChange={() => setTags(toggle(tags, tag))}
                    />
                    {tag} <span className="muted">{count}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="check">
              <input
                type="checkbox"
                checked={lastFailed}
                onChange={(event) => setLastFailed(event.target.checked)}
              />
              Only the tests that failed in the last run
            </label>
          </>
        ) : null}

        <div className="run-bar">
          <div>
            <div className="big">
              {preview ? (
                <>
                  {tests(preview.tests)}
                  {preview.runs !== preview.tests ? (
                    <span className="muted"> · {preview.runs} runs</span>
                  ) : null}
                </>
              ) : (
                <span className="muted">…</span>
              )}
            </div>
            <code className="muted">
              {commandFor(project, stage.name, browsers, tags, lastFailed, domains)}
            </code>
          </div>
          <button
            type="submit"
            className={`primary${stage.production ? ' danger' : ''}`}
            disabled={
              tasks.busy || !overview || (preview !== undefined && preview.tests === 0 && !lastFailed)
            }
          >
            {tasks.busy ? 'A task is running' : `Start ${preview ? tests(preview.tests) : ''}`}
          </button>
        </div>
        {tasks.error ? <p className="error">{tasks.error}</p> : null}
      </form>

      {showLive && snapshot ? (
        <Live
          snapshot={snapshot}
          onStop={() => void tasks.stop()}
          onRerunFailed={
            snapshot.task?.kind === 'run' && snapshot.task.stage
              ? () =>
                  void tasks.start('run', snapshot.task!.project, {
                    stage: snapshot.task!.stage!,
                    lastFailed: true,
                  })
              : undefined
          }
        />
      ) : null}
    </div>
  );
}
