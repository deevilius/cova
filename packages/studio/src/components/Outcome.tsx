import { type Counts, total } from '../api';

/** A bar of the outcomes of a run: passed, flaky, failed, skipped – of `of` tests, the rest stays empty. */
export function OutcomeBar({ counts, of }: { counts: Counts; of?: number }) {
  const all = Math.max(of ?? 0, total(counts)) || 1;
  const parts: Array<[keyof Counts, number]> = [
    ['passed', counts.passed],
    ['flaky', counts.flaky],
    ['failed', counts.failed],
    ['skipped', counts.skipped],
  ];
  return (
    <div
      className="outcome-bar"
      role="img"
      aria-label={`${counts.passed} passed, ${counts.flaky} flaky, ${counts.failed} failed, ${counts.skipped} skipped`}
    >
      {parts
        .filter(([, value]) => value > 0)
        .map(([name, value]) => (
          <span key={name} className={`seg ${name}`} style={{ width: `${(value / all) * 100}%` }} />
        ))}
    </div>
  );
}

/** Coloured counts, e.g. ✔ 8 ✘ 1 ◐ 1. */
export function OutcomeCounts({ counts }: { counts: Counts }) {
  return (
    <span className="counts">
      <span className="passed">✔ {counts.passed}</span>
      {counts.failed > 0 ? <span className="failed">✘ {counts.failed}</span> : null}
      {counts.flaky > 0 ? <span className="flaky">◐ {counts.flaky}</span> : null}
      {counts.skipped > 0 ? <span className="skipped">○ {counts.skipped}</span> : null}
    </span>
  );
}
