/** A Santa hat, drawn here (no image to download). Hidden all year; shown in December by the same switch as the snow
 *  (html[data-festive], set in app/layout.tsx). Place it with `className` on a positioned parent. */
export function FestiveHat({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 100 90" className={`festive-only pointer-events-none absolute ${className}`}>
      <path d="M14 62C16 36 34 10 58 10c16 0 28 12 30 30-8-8-18-8-22 0l12 22z" fill="#C8283C" />
      <path d="M58 10c16 0 28 12 30 30-8-8-18-8-22 0 0-12-2-22-8-30z" fill="#A31D2F" />
      <path d="M8 60q38-13 76 0c5 3 5 11-2 14q-36-12-72 0c-7-3-7-11-2-14z" fill="#fff" stroke="#DDD6F3" strokeWidth="1.5" />
      <circle cx="89" cy="45" r="8.5" fill="#fff" stroke="#DDD6F3" strokeWidth="1.5" />
    </svg>
  );
}
