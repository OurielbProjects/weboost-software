// Petit robot en SVG, coloré selon l'agent
export default function Robot({ color, size = 56, className = '' }: { color: string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={className}>
      <line x1="32" y1="5" x2="32" y2="14" stroke={color} strokeWidth="3" />
      <circle cx="32" cy="5" r="3.5" fill={color} />
      <rect x="9" y="14" width="46" height="36" rx="13" fill={color} />
      <rect x="15" y="21" width="34" height="20" rx="9" fill="#0b1220" />
      <circle cx="25" cy="31" r="3.6" fill="#fff" />
      <circle cx="39" cy="31" r="3.6" fill="#fff" />
      <ellipse cx="32" cy="59" rx="18" ry="3.5" fill={color} opacity="0.35" />
    </svg>
  );
}
