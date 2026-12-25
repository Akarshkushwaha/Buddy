import { type ReactNode, useId } from 'react'

/** What a setting does on the left and its control on the right, in the same shape as Switch. */
export function SettingRow({
  label,
  hint,
  children,
}: {
  label: string
  hint?: ReactNode
  children: (id: string) => ReactNode
}) {
  const id = useId()
  return (
    <div className="py-2.5">
      <div className="flex items-center justify-between gap-5">
        <label htmlFor={id} className="font-semibold">
          {label}
        </label>
        <div className="w-44 shrink-0">{children(id)}</div>
      </div>
      {hint && <p className="mt-0.5 text-sm text-ink-2">{hint}</p>}
    </div>
  )
}
