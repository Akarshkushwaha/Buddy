/** The sky of the hour, for the moments when no town stands in front of it. */
export const Sky = () => (
  <div aria-hidden className="absolute inset-0" style={{ background: 'linear-gradient(var(--sky-top), var(--sky-low) 82%, var(--haze))' }} />
)
