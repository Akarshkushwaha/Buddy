import { type ChangeEvent, type KeyboardEvent, useEffect, useState } from 'react'
import { cx } from '../ui'

/**
 * Props for a text field that saves when you leave it or press Enter; Escape puts the old text back.
 * `save` returns nothing when it failed, and the old text comes back then too.
 */
export function useDraft(saved: string, save: (text: string) => Promise<unknown>) {
  const [draft, setDraft] = useState(saved)
  useEffect(() => setDraft(saved), [saved])
  return {
    value: draft,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(event.target.value),
    onBlur: async () => {
      const text = draft.trim()
      if (text === saved || !(await save(text))) setDraft(saved)
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        event.currentTarget.blur()
      }
      if (event.key === 'Escape') setDraft(saved)
    },
  }
}

/** Text that is edited where it stands. */
export function InlineText({
  label,
  value,
  placeholder,
  onSave,
  className,
}: {
  label: string
  value: string
  placeholder?: string
  onSave: (text: string) => Promise<unknown>
  className?: string
}) {
  return (
    <textarea
      aria-label={label}
      title={`Edit the ${label.toLowerCase()}`}
      placeholder={placeholder}
      rows={1}
      className={cx(
        'field-sizing-content max-w-full resize-none rounded-md bg-transparent px-2 py-0.5 wrap-anywhere outline-none hover:bg-wash focus:bg-paper focus:ring-[3px] focus:ring-accent/40',
        className,
      )}
      {...useDraft(value, onSave)}
    />
  )
}
