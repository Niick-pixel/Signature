/*
  RICH over RISK: one RI, and the two ways it can end. CH goes up and dissolves at its top, SK goes down and
  dissolves at its foot. Drawn as strokes (no font to load), in the theme's own ink, behind the daily welcome.
*/
const INK = { fill: 'none', strokeWidth: 14, strokeLinejoin: 'miter' as const };

/** `parting`: the word comes apart — CH lifts away, SK drops, RI goes with the ground (globals.css, rr-*). */
export type Ending = 'rich' | 'risk';

/** `ending`: the one the welcome's lens is on; the other steps back. `strong`: drawn to be read, not a ground for figures. */
export function RichRisk({ className, style, parting = false, strong = false, ending }: { className?: string; style?: React.CSSProperties; parting?: boolean; strong?: boolean; ending?: Ending }) {
  const faint = strong ? 0.55 : 0.04, full = strong ? 1 : 0.85;
  return (
    <svg viewBox="0 0 440 200" className={className} style={style} aria-hidden data-rich-risk data-parting={parting || undefined} data-ending={ending}>
      <defs>
        {/* Laid out once per row, not per letter, so both letters of a row fade along the same line. */}
        <linearGradient id="rr-up" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="86">
          <stop offset="0" stopColor="var(--text)" stopOpacity={faint} /><stop offset="1" stopColor="var(--text)" stopOpacity={full} />
        </linearGradient>
        <linearGradient id="rr-down" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="86">
          <stop offset="0" stopColor="var(--text)" stopOpacity={full} /><stop offset="1" stopColor="var(--text)" stopOpacity={faint} />
        </linearGradient>
      </defs>
      <g {...INK} stroke="var(--text)" data-rr="ri">
        <path transform="translate(0 57)" d="M7 86V7H50C80 7 80 50 50 50H7M46 50L80 86" />
        <path transform="translate(128 57)" d="M6 7H66M36 7V79M6 79H66" />
      </g>
      <g {...INK} stroke="url(#rr-up)" data-rr="ch">
        <path transform="translate(230 0)" d="M80 25C73 13 60 7 45 7C21 7 7 22 7 43C7 64 21 79 45 79C60 79 73 73 80 61" />
        <path transform="translate(350 0)" d="M7 0V86M75 0V86M7 43H75" />
      </g>
      <g transform="translate(0 114)">
        <g {...INK} stroke="url(#rr-down)" data-rr="sk">
          <path transform="translate(230 0)" d="M74 23C68 12 56 7 42 7C25 7 13 13 13 24C13 36 25 40 42 43C62 46 75 50 75 62C75 74 60 79 43 79C27 79 14 74 8 62" />
          <path transform="translate(350 0)" d="M7 0V86M78 1L10 58M34 38L80 86" />
        </g>
      </g>
    </svg>
  );
}
