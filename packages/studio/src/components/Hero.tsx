import { useId } from 'react';

import { ago, type RunInfo, type StageInfo, total } from '../api';
import { OutcomeCounts } from './Outcome';

/** Fixed star positions (a small seeded generator, so every render and every test sees the same sky). */
const stars = (() => {
  let seed = 7;
  const next = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  return Array.from({ length: 48 }, (_, index) => ({
    x: Math.round(next() * 1200),
    y: Math.round(next() * 240),
    r: next() < 0.15 ? 1.4 : 0.8,
    twinkle: index % 5 === 0,
    delay: Math.round(next() * 40) / 10,
  }));
})();

/** Tick marks around the outer ring, every 6°; every fifth is long. */
const ticks = Array.from({ length: 60 }, (_, index) => {
  const angle = (index * 6 * Math.PI) / 180;
  const inner = index % 5 === 0 ? 92 : 97;
  return {
    x1: Math.cos(angle) * inner,
    y1: Math.sin(angle) * inner,
    x2: Math.cos(angle) * 102,
    y2: Math.sin(angle) * 102,
  };
});

type HeroState = 'idle' | 'passed' | 'flaky' | 'failed';

function stateOf(last: RunInfo | undefined): HeroState {
  if (!last) {
    return 'idle';
  }
  if (last.summary.failed > 0) {
    return 'failed';
  }
  return last.summary.flaky > 0 ? 'flaky' : 'passed';
}

const coreLabel: Record<HeroState, string> = {
  idle: 'CORE STANDBY',
  passed: 'ALL SYSTEMS GO',
  flaky: 'CHECK ADVISED',
  failed: 'SYSTEM FAULT',
};

/** The banner on Home: COVA as the onboard computer, with the project, the stage and the state of the last run. */
export function Hero({
  project,
  description,
  stage,
  last,
}: {
  project: string | undefined;
  description: string | undefined;
  stage: StageInfo | undefined;
  last: RunInfo | undefined;
}) {
  const id = useId().replace(/:/g, '');
  const state = stateOf(last);
  const production = stage?.production ?? false;

  return (
    <section className={`hero hero-${state}${production ? ' hero-production' : ''}`} aria-label="Overview">
      <svg
        className="hero-art"
        viewBox="0 0 1200 240"
        preserveAspectRatio="xMaxYMid slice"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <radialGradient id={`${id}-core`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="30%" className="hero-stop-strong" />
            <stop offset="100%" className="hero-stop-fade" />
          </radialGradient>
          <radialGradient id={`${id}-halo`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" className="hero-stop-halo" />
            <stop offset="100%" className="hero-stop-fade" />
          </radialGradient>
          <linearGradient id={`${id}-grid`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="hero-grid-stop" stopOpacity="0" />
            <stop offset="100%" className="hero-grid-stop" stopOpacity="0.22" />
          </linearGradient>
          <filter id={`${id}-glow`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <g className="hero-stars">
          {stars.map((star, index) => (
            <circle
              key={index}
              cx={star.x}
              cy={star.y}
              r={star.r}
              className={star.twinkle ? 'twinkle' : undefined}
              style={star.twinkle ? { animationDelay: `${star.delay}s` } : undefined}
            />
          ))}
        </g>

        <g className="hero-grid" stroke={`url(#${id}-grid)`} strokeWidth="1">
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <line key={`h${row}`} x1="0" x2="1200" y1={180 + row * row * 2.4} y2={180 + row * row * 2.4} />
          ))}
          {Array.from({ length: 25 }, (_, col) => (
            <line key={`v${col}`} x1={600 + (col - 12) * 30} y1="180" x2={600 + (col - 12) * 140} y2="240" />
          ))}
        </g>

        <g transform="translate(1010 120)">
          <circle r="118" fill={`url(#${id}-halo)`} className="hero-halo" />
          <g className="hero-ring hero-ring-ticks">
            {ticks.map((tick, index) => (
              <line key={index} {...tick} />
            ))}
          </g>
          <circle r="80" className="hero-ring hero-ring-dash" />
          <circle r="62" className="hero-ring hero-ring-dash-rev" />
          <path className="hero-sweep" d="M0 0 L0 -80 A80 80 0 0 1 56.6 -56.6 Z" />
          <circle r="44" className="hero-ring hero-ring-thin" />
          <g className="hero-orbit">
            <circle r="44" fill="none" stroke="none" />
            <circle cx="44" cy="0" r="3.5" className="hero-satellite" filter={`url(#${id}-glow)`} />
          </g>
          <circle r="30" fill={`url(#${id}-core)`} className="hero-core" filter={`url(#${id}-glow)`} />
          <circle r="6" fill="#ffffff" />
        </g>

        <g className="hero-labels" transform="translate(1010 120)">
          <text x="-196" y="-62">
            SYS CHECK
          </text>
          <line x1="-196" y1="-56" x2="-92" y2="-56" />
          <line x1="-92" y1="-56" x2="-58" y2="-30" />
          <text x="-196" y="78">
            STAGE {stage?.name?.toUpperCase() ?? '—'}
          </text>
          <line x1="-196" y1="84" x2="-96" y2="84" />
          <line x1="-96" y1="84" x2="-62" y2="56" />
          <text x="0" y="-108" textAnchor="middle" className="hero-label-state">
            {coreLabel[state]}
          </text>
        </g>
      </svg>

      <div className="hero-text">
        <div className="hero-eyebrow">COVA · onboard validation</div>
        <h1>{project ?? 'No project'}</h1>
        {description ? <p className="hero-lead">{description}</p> : null}
        <p className="hero-status" role="status">
          <span className="hero-dot" aria-hidden="true" />
          {last ? (
            <>
              Last run: <OutcomeCounts counts={last.summary} />{' '}
              <span className="hero-meta">
                · {total(last.summary)} tests · stage {last.stage} · {ago(last.finished)}
              </span>
            </>
          ) : (
            <>No run yet – ready for the first launch.</>
          )}
        </p>
      </div>
    </section>
  );
}
