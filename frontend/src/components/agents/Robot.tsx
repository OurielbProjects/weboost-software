// Portrait du robot (même style que dans le bureau 3D) : tête blanche, écran noir, yeux lumineux
export default function Robot({ color, size = 56, className = '', off = false }: { color: string; size?: number; className?: string; off?: boolean }) {
  const id = `rb-${color.replace('#', '')}-${off ? 'off' : 'on'}`;
  const eye = off ? '#1b1f2a' : '#9bd8ff';
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={off ? '#e8796f' : '#ffffff'} />
          <stop offset="100%" stopColor={off ? '#b13d35' : '#d9e0ea'} />
        </linearGradient>
      </defs>
      <ellipse cx="32" cy="61" rx="15" ry="2.5" fill="#000" opacity="0.18" />
      <ellipse cx="32" cy="51" rx="14" ry="9.5" fill={`url(#${id})`} />
      <circle cx="32" cy="50" r="2" fill={color} />
      {[9, 55].map((x) => (
        <g key={x}>
          <circle cx={x} cy="26" r="6.5" fill={`url(#${id})`} />
          <circle cx={x} cy="26" r="3.4" fill="none" stroke={color} strokeWidth="1.8" />
        </g>
      ))}
      <rect x="10" y="9" width="44" height="34" rx="14" fill={`url(#${id})`} />
      <rect x="16" y="16" width="32" height="20" rx="8" fill="#0c1322" />
      <ellipse cx="26" cy="25" rx="2.6" ry="3.8" fill={eye} />
      <ellipse cx="38" cy="25" rx="2.6" ry="3.8" fill={eye} />
      <path d="M28 30.5 Q32 34 36 30.5" fill="none" stroke={eye} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
