import { type ReactNode, useId } from 'react';

/** What the core shows by its colour: the outcome of the last run. */
export type CoreState = 'idle' | 'passed' | 'flaky' | 'failed';

/** Fixed star positions (a small seeded generator, so every render and every test sees the same sky). */
const stars = (() => {
  let seed = 7;
  const next = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  return Array.from({ length: 40 }, (_, index) => ({
    x: Math.round(next() * 560 - 280),
    y: Math.round(next() * 250 - 125),
    r: next() < 0.15 ? 1.4 : 0.8,
    twinkle: index % 5 === 0,
    delay: Math.round(next() * 40) / 10,
  }));
})();

/** The four conductors from the core to the tiles on its left and right: [side, up or down]. */
const wires = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
] as const;

/** Length of the progress ring (radius 98). */
const RING = 2 * Math.PI * 98;

/**
 * The core of COVA, the onboard computer: rings around a glowing centre that holds `children`, usually a number and
 * a word. The colour comes from the `core-<state>` class of a parent; everything drawn is decoration.
 */
export function Core({
  wired = false,
  progress,
  children,
}: {
  /** Draws the conductors to the tiles beside the core. */
  wired?: boolean;
  /** 0 to 1: how far the outer ring is charged. */
  progress?: number;
  children: ReactNode;
}) {
  const id = useId().replace(/:/g, '');
  return (
    <div className="core">
      <svg
        className="core-art"
        viewBox="-280 -125 560 250"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <radialGradient id={`${id}-core`}>
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="45%" className="core-stop" />
            <stop offset="78%" className="core-stop" />
            <stop offset="100%" className="core-stop" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${id}-halo`}>
            <stop offset="0%" className="core-stop" stopOpacity="0.5" />
            <stop offset="100%" className="core-stop" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g className="core-stars">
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

        {wired
          ? wires.map(([x, y]) => (
              <g key={`${x}${y}`} className="core-wire" transform={`scale(${x} ${y})`}>
                <path d="M700 52H168L132 26H112" />
                <circle cx="168" cy="52" r="3" />
              </g>
            ))
          : null}

        <circle r="124" fill={`url(#${id}-halo)`} className="core-pulse" />
        <circle r="108" className="core-ring core-ticks" />
        {progress === undefined ? null : (
          <circle
            r="98"
            className="core-progress"
            strokeDasharray={`${progress * RING} ${RING}`}
            transform="rotate(-90)"
          />
        )}
        <circle r="90" className="core-ring core-dash" />
        <g className="core-spin core-sweep">
          <circle r="90" fill="none" />
          <path d="M0 0L0 -90A90 90 0 0 1 63.6 -63.6Z" />
        </g>
        <circle r="76" className="core-ring core-dots" />
        <g className="core-spin core-orbit">
          <circle r="66" className="core-ring" />
          <circle cx="66" r="4" className="core-satellite" />
        </g>
        <circle r="60" fill={`url(#${id}-core)`} className="core-pulse" />
      </svg>
      <div className="core-value">{children}</div>
    </div>
  );
}
