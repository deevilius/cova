import { useId } from 'react';

/**
 * The COVA mark: a glowing core inside a "C"-shaped orbit in comdirect yellow on petrol with a satellite, framed like an instrument bezel.
 * Same shapes as public/favicon.svg; here the orbit turns slowly and the core pulses (off with reduced motion).
 */
export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      className={`logo${className ? ` ${className}` : ''}`}
      viewBox="0 0 32 32"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={`${id}-core`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="45%" stopColor="#fff500" />
          <stop offset="100%" stopColor="#b4dc19" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#133039" />
          <stop offset="100%" stopColor="#0b1e25" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#${id}-bg)`} />
      <g className="logo-bezel" stroke="#fff500" strokeOpacity="0.35" strokeWidth="1">
        <path d="M16 3.2v2M16 26.8v2M3.2 16h2M26.8 16h2" />
      </g>
      <g className="logo-orbit">
        <path
          d="M22.6 10.4A8.6 8.6 0 1 0 22.6 21.6"
          fill="none"
          stroke="#fff500"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <circle cx="24.4" cy="16" r="1.9" fill="#b4dc19" />
      </g>
      <circle className="logo-core" cx="16" cy="16" r="5.2" fill={`url(#${id}-core)`} />
      <circle cx="16" cy="16" r="1.7" fill="#ffffff" />
    </svg>
  );
}
