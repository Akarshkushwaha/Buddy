import { ChevronDown, LoaderCircle, type LucideIcon, X } from 'lucide-react'
import {
  type ButtonHTMLAttributes,
  type ComponentPropsWithRef,
  type ReactNode,
  useEffect,
  useId,
  useRef,
} from 'react'
import type { Project } from '@shared/types'
import { dismissToast, toasts } from '../lib/toast'

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

// ── Buttons ──────────────────────────────────────────────────────────────

const buttonLooks = {
  /** The one thing to press: a painted wooden button that gives way. At most one in view. */
  solid:
    'voice handcut bg-marigold px-4 text-base text-on-marigold shadow-[inset_0_-3px_0_var(--marigold-deep)] hover:brightness-105 active:translate-y-px active:shadow-[inset_0_-1px_0_var(--marigold-deep)]',
  /** Cut out of paper. */
  soft: 'voice handcut border-[1.5px] border-ink-3/55 bg-paper px-3 text-ink hover:border-ink',
  ghost: 'rounded-md px-2 text-ink-2 underline decoration-line decoration-2 underline-offset-4 hover:text-ink hover:decoration-marigold',
  danger: 'rounded-md px-2 text-late underline decoration-late/35 decoration-2 underline-offset-4 hover:decoration-late',
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: keyof typeof buttonLooks
  icon?: LucideIcon
  /** Shows a spinner and ignores clicks. */
  busy?: boolean
}

export function Button({ look = 'soft', icon: Icon, busy, className, children, disabled, ...rest }: ButtonProps) {
  const Leading = busy ? LoaderCircle : Icon
  return (
    <button
      type="button"
      disabled={disabled || busy}
      className={cx(
        'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 text-sm whitespace-nowrap transition disabled:opacity-55',
        buttonLooks[look],
        className,
      )}
      {...rest}
    >
      {Leading && <Leading size={16} strokeWidth={2.4} aria-hidden className={cx(busy && 'animate-spin')} />}
      {children}
    </button>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon
  /** Read by screen readers and shown as a tooltip. */
  label: string
}

export function IconButton({ icon: Icon, label, className, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-wash hover:text-ink disabled:opacity-50',
        className,
      )}
      {...rest}
    >
      <Icon size={17} strokeWidth={2.3} aria-hidden />
    </button>
  )
}

/** Words inside a sentence that lead somewhere. */
export const TextButton = ({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button
    type="button"
    className={cx('rounded-sm font-medium text-accent underline decoration-accent/40 decoration-2 underline-offset-3 hover:decoration-accent', className)}
    {...rest}
  />
)

// ── Form controls ────────────────────────────────────────────────────────

const control =
  'handcut w-full border-[1.5px] border-ink-3/50 bg-paper px-3 text-base text-ink outline-none transition-colors hover:border-ink-3 focus:border-accent focus:ring-[3px] focus:ring-accent/25 disabled:opacity-55'

export const TextInput = ({ className, ...rest }: ComponentPropsWithRef<'input'>) => (
  <input className={cx(control, 'h-9', className)} {...rest} />
)

export const TextArea = ({ className, ...rest }: ComponentPropsWithRef<'textarea'>) => (
  <textarea className={cx(control, 'min-h-20 resize-y py-2', className)} {...rest} />
)

export const Select = ({ className, children, ...rest }: ComponentPropsWithRef<'select'>) => (
  <span className={cx('relative block', className)}>
    <select className={cx(control, 'h-9 appearance-none truncate pr-8')} {...rest}>
      {children}
    </select>
    <ChevronDown size={16} strokeWidth={2.4} aria-hidden className="pointer-events-none absolute top-2.5 right-2.5 text-ink-3" />
  </span>
)

/** A label tied to its control. Pass the control as a function so it receives the id. */
export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string
  hint?: ReactNode
  children: (id: string) => ReactNode
  className?: string
}) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink-2">
        {label}
      </label>
      {children(id)}
      {hint && <p className="mt-1 text-sm text-ink-3">{hint}</p>}
    </div>
  )
}

export function Switch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint?: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <div className="flex items-start justify-between gap-5 py-2.5">
      <div>
        <label htmlFor={id} className="font-semibold">
          {label}
        </label>
        {hint && <p className="mt-0.5 text-sm text-ink-2">{hint}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx(
          'mt-0.5 h-7 w-12 shrink-0 rounded-full border-2 transition-colors',
          checked ? 'border-accent bg-accent' : 'border-ink-3 bg-transparent',
        )}
      >
        <span
          className={cx(
            'block size-5 rounded-full transition duration-250 ease-toy',
            checked ? 'translate-x-5.5 bg-sheet' : 'translate-x-0.5 bg-ink-3',
          )}
        />
      </button>
    </div>
  )
}

// ── Layout ───────────────────────────────────────────────────────────────

export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: ReactNode
  aside?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cx('mt-9 first:mt-0', className)}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <h3 className="voice text-xl">{title}</h3>
        {aside && <div className="text-sm text-ink-3">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

/** Shown where a list would be when there is nothing yet: say what to do next. */
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="py-6">
      <p className="voice text-xl text-balance">{title}</p>
      {children && <p className="mt-1.5 text-ink-2">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

/** A slip of paper laid over the open sheet. */
export function Dialog({
  title,
  open,
  onClose,
  children,
  footer,
}: {
  title: string
  open: boolean
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (open && !dialog?.open) {
      dialog?.showModal()
      // The browser would focus the Close button, which comes first.
      dialog?.querySelector<HTMLElement>('[data-body] :is(input, textarea, select, button)')?.focus()
    }
    if (!open && dialog?.open) dialog.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      // The dialog element itself is only hit when the click lands on the backdrop.
      onMouseDown={(event) => event.target === ref.current && onClose()}
      className="my-auto mr-7 ml-auto w-[min(31rem,calc(100vw-3rem))] rounded-[20px_14px_22px_16px] bg-sheet p-0 text-ink shadow-float backdrop:bg-(--shade)/45 open:animate-[land_260ms_ease-out]"
    >
      {open && (
        <div className="flex max-h-[88vh] flex-col">
          <div className="flex items-center justify-between pt-5 pr-4 pb-1 pl-6">
            <h2 className="voice text-xl wrap-anywhere">{title}</h2>
            <IconButton icon={X} label="Close" onClick={onClose} />
          </div>
          <div data-body className="overflow-y-auto px-6 py-2">{children}</div>
          {footer && <div className="flex items-center justify-end gap-2 px-6 pt-3 pb-5">{footer}</div>}
        </div>
      )}
    </dialog>
  )
}

export function Toasts() {
  const shown = toasts.use()
  const ref = useRef<HTMLDivElement>(null)
  const newest = shown.at(-1)?.id
  // An open dialog covers everything but popovers that were shown after it.
  useEffect(() => {
    ref.current?.hidePopover()
    if (newest !== undefined) ref.current?.showPopover()
  }, [newest])
  return (
    <div
      ref={ref}
      popover="manual"
      role="status"
      className="fixed inset-auto bottom-5 left-60 m-0 flex-col items-start gap-2 overflow-visible border-0 bg-transparent p-0 open:flex"
    >
      {shown.map((toast) => (
        <div
          key={toast.id}
          className="handcut flex max-w-[min(26rem,calc(100vw-17rem))] animate-[land_260ms_ease-out] items-center gap-2 bg-ink py-2 pr-2 pl-4 text-sheet shadow-float"
        >
          <span className="line-clamp-3 py-0.5 wrap-anywhere">{toast.text}</span>
          {toast.action && (
            <button
              type="button"
              className="voice ml-1 rounded-md px-2 py-0.5 underline decoration-2 underline-offset-3"
              onClick={() => {
                toast.action?.run()
                dismissToast(toast.id)
              }}
            >
              {toast.action.label}
            </button>
          )}
          <button type="button" aria-label="Dismiss" onClick={() => dismissToast(toast.id)} className="p-1 opacity-75 hover:opacity-100">
            <X size={15} strokeWidth={2.4} aria-hidden />
          </button>
        </div>
      ))}
    </div>
  )
}

// ── Small pieces ─────────────────────────────────────────────────────────

/** 'Ctrl+Alt+D' drawn as separate keys. */
export const Keys = ({ keys }: { keys: string }) => (
  <span className="inline-flex gap-1">
    {keys.split('+').map((key) => (
      <kbd
        key={key}
        className="rounded-sm border border-b-[3px] border-ink-3/50 bg-paper px-1.5 font-sans text-xs leading-4.5 font-semibold text-ink-2"
      >
        {/* Electron's word for the Windows key. */}
        {key === 'Super' ? 'Win' : key}
      </kbd>
    ))}
  </span>
)

export const projectColor = (color: number) => `var(--project-${color})`

/** A project's name with its house beside it, in its own colour. */
export const ProjectTag = ({ project }: { project: Pick<Project, 'name' | 'color'> }) => (
  <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
    <svg aria-hidden width="11" height="12" viewBox="0 0 11 12" className="shrink-0">
      <path d="M1 5.4 5.6.8l4.5 4.4-.3 6-8.4.2Z" fill={projectColor(project.color)} />
    </svg>
    <span className="truncate">{project.name}</span>
  </span>
)
