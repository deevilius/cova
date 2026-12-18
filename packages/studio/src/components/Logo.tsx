import { useId } from 'react';

/**
 * The COVA mark: a glowing core inside a "C"-shaped orbit with a satellite, framed like an instrument bezel.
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
          <stop offset="0%" stopColor="#f0fdfa" />
          <stop offset="45%" stopColor="#5eead4" />
          <stop offset="100%" stopColor="#0d9488" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0b1f2e" />
          <stop offset="100%" stopColor="#05101a" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill={`url(#${id}-bg)`} />
      <g className="logo-bezel" stroke="#2dd4bf" strokeOpacity="0.35" strokeWidth="1">
        <path d="M16 3.2v2M16 26.8v2M3.2 16h2M26.8 16h2" />
      </g>
      <g className="logo-orbit">
        <path
          d="M22.6 10.4A8.6 8.6 0 1 0 22.6 21.6"
          fill="none"
          stroke="#2dd4bf"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <circle cx="24.4" cy="16" r="1.9" fill="#a5f3fc" />
      </g>
      <circle className="logo-core" cx="16" cy="16" r="5.2" fill={`url(#${id}-core)`} />
      <circle cx="16" cy="16" r="1.7" fill="#f0fdfa" />
    </svg>
  );
}
