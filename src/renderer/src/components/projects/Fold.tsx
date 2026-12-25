import type { ReactNode } from 'react'

/** A part of the page that starts closed. */
export const Fold = ({ title, children }: { title: string; children: ReactNode }) => (
  <details className="group/fold mt-7">
    <summary className="voice flex cursor-pointer list-none items-center gap-2 rounded-sm py-1 text-lg text-ink-2 hover:text-ink">
      <svg width="12" height="14" viewBox="0 0 12 14" aria-hidden className="transition-transform duration-200 ease-toy group-open/fold:rotate-90">
        <path d="M2.2 1.6C5.2 3 8.2 4.9 10.4 7 8.2 9.2 5.3 11 2.2 12.4 1.5 8.8 1.5 5.2 2.2 1.6Z" fill="currentColor" />
      </svg>
      {title}
    </summary>
    <div className="pt-1">{children}</div>
  </details>
)
