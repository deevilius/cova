import { useState } from 'react';

import { useAction } from '../../action';
import { ago, api, editorLink, type LibraryCase, type LibraryInfo } from '../../api';
import { CaseBadges } from '../../components/CaseBadges';
import { ConnectButton } from '../../components/Failure';
import { StartPractice } from '../../components/PracticeMode';

function Lines({ title, values, numbered = false }: { title: string; values: string[]; numbered?: boolean }) {
  if (values.length === 0) {
    return null;
  }
  const List = numbered ? 'ol' : 'ul';
  return (
    <section>
      <h3>{title}</h3>
      <List className="case-lines">
        {values.map((value, index) => (
          <li key={index}>{value}</li>
        ))}
      </List>
    </section>
  );
}

function PublishDialog({
  testCase,
  onCancel,
  onConfirm,
}: {
  testCase: LibraryCase;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="overlay" role="presentation" onMouseDown={onCancel}>
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="publish-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id="publish-title">Publish {testCase.id} to Octane?</h2>
        <p>
          {testCase.octane
            ? `Updates Octane test ${testCase.octane} with your API key.`
            : `Creates a new ${testCase.kind === 'manual' ? 'manual' : 'automated'} test in Octane with your API key.`}{' '}
          COVA then writes the Octane id and <code>status: published</code> into <code>{testCase.file}</code>{' '}
          – commit it through a pull request.
        </p>
        <div className="actions">
          <button type="button" className="ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={onConfirm} autoFocus>
            {testCase.octane ? 'Update in Octane' : 'Create in Octane'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** One case with its facts, steps and links – edit it or publish it to Octane. */
export function CaseDetail({
  testCase,
  library,
  root,
  onEdit,
  onPublished,
}: {
  testCase: LibraryCase;
  library: LibraryInfo;
  root: string;
  onEdit: () => void;
  onPublished: (message: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const publishable = testCase.status === 'reviewed' || testCase.status === 'published';
  const file = `projects/${library.project}/${testCase.file}`;

  const publish = () => {
    setAsking(false);
    void run(async () => {
      const result = await api.publishCase(library.project, testCase.id);
      onPublished(
        `${testCase.id} ${result.created ? 'created' : 'updated'} in Octane as ${result.id}.` +
          (result.replaced ? ` The former test ${result.replaced} stays in Octane with its runs.` : ''),
      );
    });
  };

  return (
    <article className="panel case-detail" aria-label={`${testCase.id} ${testCase.title}`}>
      <div className="title-row">
        <h2>
          <span className="mono muted">{testCase.id}</span> {testCase.title}
        </h2>
      </div>
      <div className="chips">
        <CaseBadges testCase={testCase} />
      </div>
      <dl className="facts">
        {(
          [
            [
              'Domain',
              library.domains.find((entry) => entry.name === testCase.domain)?.title ?? testCase.domain,
            ],
            [
              'Capability',
              library.capabilities.find((entry) => entry.name === testCase.capability)?.title ??
                testCase.capability,
            ],
            ['Kind', testCase.kind],
            ['Priority', testCase.priority],
            ['Regression', testCase.regression ? 'yes' : 'no'],
            ...(testCase.jira.length ? [['Jira', testCase.jira.join(', ')]] : []),
            ...(testCase.tags.length ? [['Tags', testCase.tags.join(', ')]] : []),
            ...library.definition.fields
              .filter(({ key }) => testCase.fields?.[key]?.length)
              .map(({ key, label }) => [label, [testCase.fields![key]!].flat().join(', ')]),
            ...(testCase.local
              ? [
                  [
                    'Last local run',
                    `${testCase.local.status} on ${testCase.local.stage}, ${ago(testCase.local.finished)}`,
                  ],
                ]
              : []),
          ] as Array<[string, string]>
        ).map(([label, value]) => (
          <div key={label} className="fact">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {library.definition.sections.map(({ key, heading, numbered, own }) =>
        key === 'gherkin' ? null : (
          <Lines
            key={key}
            title={heading}
            values={
              (own
                ? testCase.sections?.[key]
                : testCase[key as 'preconditions' | 'steps' | 'expectedResults']) ?? []
            }
            numbered={numbered}
          />
        ),
      )}
      {testCase.gherkin ? (
        <section>
          <h3>Gherkin</h3>
          <pre className="log">{testCase.gherkin}</pre>
        </section>
      ) : null}
      {testCase.specs.length ? (
        <section>
          <h3>Automated by</h3>
          <ul className="case-lines">
            {testCase.specs.map((spec) => (
              <li key={`${spec.file}#${spec.test}`}>
                <a className="link" href={editorLink(root, `projects/${library.project}/${spec.file}`)}>
                  {spec.file}
                </a>
                {spec.test ? <span className="muted"> – {spec.test}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {library.usesOctane && testCase.drift ? (
        <p className="notice">
          The case changed since it was published – publish it again so Octane says the same.
        </p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      {library.usesOctane && publishable && !library.octaneLink ? (
        <p className="notice">
          Octane is not connected yet, so the case cannot be published.{' '}
          <ConnectButton service="octane" className="link" /> <StartPractice className="link" />
        </p>
      ) : null}
      <div className="actions start">
        <button type="button" className="primary" onClick={onEdit}>
          Edit
        </button>
        {library.usesOctane ? (
          <button
            type="button"
            className="ghost"
            disabled={!publishable || !library.octaneLink || busy}
            title={
              !publishable
                ? 'Only a reviewed case goes to Octane'
                : !library.octaneLink
                  ? 'Connect Octane first (Connections)'
                  : undefined
            }
            onClick={() => setAsking(true)}
          >
            {busy ? 'Publishing…' : 'Publish to Octane'}
          </button>
        ) : null}
        {testCase.octane && library.octaneLink ? (
          <a
            className="ghost"
            href={library.octaneLink.replace('{id}', testCase.octane)}
            target="_blank"
            rel="noreferrer"
          >
            Open in Octane
          </a>
        ) : null}
        <a className="ghost" href={editorLink(root, file)}>
          Open file
        </a>
      </div>
      {asking ? (
        <PublishDialog testCase={testCase} onCancel={() => setAsking(false)} onConfirm={publish} />
      ) : null}
    </article>
  );
}
