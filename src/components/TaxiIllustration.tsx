import React from 'react';

/** Berline Rovia vue de profil. `riders` affiche 1 ou 2 passagers à l'arrière. */
export function TaxiIllustration({ riders = 1, className }: { riders?: 1 | 2; className?: string }) {
  const body = 'var(--rova-accent)';
  const ink = 'var(--rova-ink)';
  return (
    <svg viewBox="0 0 200 92" fill="none" className={className} aria-hidden="true">
      <ellipse cx="100" cy="82" rx="88" ry="4" fill={ink} opacity="0.12" />
      <rect x="92" y="6" width="22" height="8" rx="3" fill={ink} />
      <path
        d="M10 66V53c0-6 4-10 10-11l25-4 21-17c5-4 10-6 17-6h34c8 0 14 2 20 7l19 16 22 4c8 2 13 7 13 14v10c0 4-3 6-6 6H16c-4 0-6-2-6-6Z"
        fill={body}
      />
      <path d="M58 38l14-12c4-3 7-4 12-4h13v16H58Z" fill={ink} />
      <path d="M103 22h14c5 0 9 1 13 5l13 11h-40V22Z" fill={ink} />
      {/* conducteur, puis passager(s) à l'arrière */}
      <circle cx="116" cy="31" r="4.6" fill="#fff" />
      <path d="M109 38c0-3 3-5 7-5s7 2 7 5Z" fill="#fff" />
      <circle cx={riders === 2 ? 89 : 84} cy="31" r="4.6" fill={body} />
      <path d={riders === 2 ? 'M82 38c0-3 3-5 7-5s7 2 7 5Z' : 'M77 38c0-3 3-5 7-5s7 2 7 5Z'} fill={body} />
      {riders === 2 && (
        <>
          <circle cx="75" cy="32" r="4.4" fill={body} />
          <path d="M68 38c0-2 3-4 7-4s7 2 7 4Z" fill={body} />
        </>
      )}
      <path d="M100 42v24M10 55h180" stroke={ink} strokeWidth="1.6" opacity="0.28" />
      <rect x="86" y="46" width="9" height="2.6" rx="1.3" fill={ink} />
      <rect x="134" y="46" width="9" height="2.6" rx="1.3" fill={ink} />
      <path d="M180 47l8 3c1 1 2 3 2 5h-7c-3 0-5-5-3-8Z" fill="#fff" />
      <path d="M10 50h7v6h-7Z" fill={ink} />
      {[48, 152].map((x) => (
        <g key={x}>
          <circle cx={x} cy="69" r="14" fill={ink} />
          <circle cx={x} cy="69" r="6" fill="#fff" />
        </g>
      ))}
    </svg>
  );
}
