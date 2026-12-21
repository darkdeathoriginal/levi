const BLADE = 'M13.8 3.6 18.2 -0.4V21H13.8Z';
const CUTS = 'M13.2 8.9 18.8 3.8M13.2 14.2 18.8 9.1';
const GRIP = 'M12 21H20V23.4H17.8V30.6H14.2V23.4H12Z';

/** Levi's mark: two crossed swords on the green of a cape. Our own drawing, the same as in app/icon.svg. */
export function Mark({ className = 'size-5' }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 32 32" className={`mark shrink-0 ${className}`}>
      <rect width="32" height="32" rx="7" className="fill-cape" />
      {['mark-left', 'mark-right'].map((side) => (
        <g key={side} className={`${side} stroke-cape`} strokeWidth="1.3">
          <path d={BLADE} fill="#fff" />
          <path d={CUTS} fill="none" />
          <path d={GRIP} fill="#c9d6cd" />
        </g>
      ))}
    </svg>
  );
}
