/** The brand tile from brand/logo.svg, inlined so it renders inside the shadow root and the popup without a network request. */
export function HoverMark({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} fill="none" aria-hidden="true" focusable="false">
      <rect x="2" y="2" width="28" height="28" rx="6" fill="#0E8865" />
      <path d="M10 8H8V24H10M22 8H24V24H22" stroke="#FFFFFF" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="16" r="4" fill="#FFE48E" />
    </svg>
  );
}
