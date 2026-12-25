import { X } from 'lucide-react'
import { type ReactNode, useEffect, useRef } from 'react'
import { navigate } from '../../lib/nav'
import { cx, IconButton } from '../ui'
import { ArrowBack } from './drawings'

/**
 * The paper itself: slides in over the town, and out again when `leaving`.
 * What is written on it is a <Page>.
 */
export function Sheet({
  label,
  width,
  leaving,
  onGone,
  children,
}: {
  label: string
  width: number
  leaving?: boolean
  onGone?: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  // Content that puts the cursor in a field of its own goes first.
  useEffect(() => {
    if (!leaving && !ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true })
  }, [leaving])
  return (
    <section
      ref={ref}
      aria-label={label}
      tabIndex={-1}
      inert={leaving}
      style={{ width }}
      onAnimationEnd={(event) => event.target === ref.current && leaving && onGone?.()}
      className={cx(
        'absolute inset-y-0 right-0 origin-bottom-right outline-none',
        leaving ? 'animate-[sheet-out_190ms_ease-in_forwards]' : 'animate-[sheet-in_340ms_ease-out]',
      )}
    >
      {/* Wider than the sheet, so that the wobble on arrival shows no gap at the edge of the window. */}
      <div aria-hidden className="torn absolute inset-y-0 -right-6 left-0">
        <span />
      </div>
      <div className="absolute inset-0">{children}</div>
    </section>
  )
}

export const CloseSheet = () => <IconButton icon={X} label="Close (Esc)" onClick={() => navigate(null)} />

/** One written page: a heading in his hand, what belongs to it, and content that scrolls. */
export function Page({
  title,
  quiet,
  back,
  aside,
  children,
}: {
  title: ReactNode
  /** The heading only says where you are; the first thing on the page is what matters. */
  quiet?: boolean
  /** Where the arrow beside the heading leads. */
  back?: { label: string; go: () => void }
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex h-full flex-col">
      {/* Room for the window buttons, which Windows draws over the page. */}
      <div className="drag h-9 shrink-0" />
      <header className="flex items-start gap-1 pr-5 pb-3 pl-11">
        {back && (
          <button
            type="button"
            aria-label={back.label}
            title={back.label}
            onClick={back.go}
            className="mt-1 -ml-1.5 shrink-0 rounded-md p-1 text-ink-2 hover:text-ink"
          >
            <ArrowBack />
          </button>
        )}
        <h2 className={cx('voice min-w-0 flex-1 wrap-anywhere', quiet ? 'pt-1.5 text-lg text-ink-2' : 'pt-0.5 text-2xl')}>{title}</h2>
        <CloseSheet />
      </header>
      {aside && <div className="pr-9.5 pb-3 pl-11">{aside}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto pr-7 pb-12 pl-11 [scrollbar-gutter:stable]">{children}</div>
    </div>
  )
}
