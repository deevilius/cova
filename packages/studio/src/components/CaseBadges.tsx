import { ago, type LibraryCase } from '../api';

/** The badges of a case: status, Octane state and the last local result. */
export function CaseBadges({ testCase }: { testCase: LibraryCase }) {
  return (
    <>
      <span className={`badge status-${testCase.status}`}>{testCase.status}</span>
      {testCase.octane ? (
        <span
          className={`badge ${testCase.drift ? 'warn' : 'subtle'}`}
          title={testCase.drift ? 'changed since the publish' : undefined}
        >
          Octane {testCase.octane}
          {testCase.drift ? ' · changed' : ''}
        </span>
      ) : null}
      {testCase.local ? (
        <span
          className={`badge result ${testCase.local.status}`}
          title={`${testCase.local.stage}, ${ago(testCase.local.finished)}`}
        >
          {testCase.local.status}
        </span>
      ) : null}
    </>
  );
}
