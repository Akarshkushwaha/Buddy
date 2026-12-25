/** Small things drawn by hand, in one line weight. */

export const ArrowBack = () => (
  <svg width="26" height="20" viewBox="0 0 26 20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M24 9.4C17 11 10.4 10.7 2.6 10.2M10 2.8C7.8 5.8 5.4 8.2 2.6 10.2c3.2 1.7 5.7 3.9 7.7 7" />
  </svg>
)

/** A box ticked with a pen. The stroke is drawn when `done` turns true. */
export const Tick = ({ done, size }: { done: boolean; size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="overflow-visible">
    <path
      d="M4.3 5.2c4.9-1 10-1.2 15.2-.6.7 4.7.9 9.6.2 14.6-5 .7-10 .8-15.3.2-.9-4.7-.8-9.5-.1-14.2Z"
      strokeWidth="2"
      className={done ? 'stroke-done' : 'stroke-ink-3 group-hover/check:stroke-done'}
    />
    <path
      d="M7.5 12.2c1.7 1.5 2.9 3 3.9 4.7C14 11 17.4 6 22.5 1.8"
      strokeWidth="3.2"
      pathLength="1"
      strokeDasharray="1"
      strokeDashoffset={done ? 0 : 1}
      className={done ? 'stroke-done transition-[stroke-dashoffset] duration-200' : 'stroke-done opacity-0'}
    />
  </svg>
)

/** Something that happens at a set time: a pin, not a box, because it cannot be ticked. */
export const EventPin = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Event" className="text-ink-2">
    <path d="M11.8 13.5c.4 3 .3 5.6-.1 8.6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" fill="none" />
    <circle cx="11.9" cy="7.8" r="5.9" fill="var(--accent)" />
    <path d="M9 6.2c.6-1.2 1.6-1.8 2.8-1.9" stroke="var(--sheet)" strokeWidth="1.7" strokeLinecap="round" fill="none" />
  </svg>
)
